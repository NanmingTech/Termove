// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0
package gitwork

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

const maxOutput = 2 << 20

type boundedBuffer struct {
	buf      bytes.Buffer
	overflow bool
}

func (b *boundedBuffer) Write(p []byte) (int, error) {
	n := len(p)
	if remaining := maxOutput - b.buf.Len(); n > remaining {
		p = p[:remaining]
		b.overflow = true
	}
	b.buf.Write(p)
	return n, nil
}
func limitedOutput(cmd *exec.Cmd) ([]byte, error) {
	var out, diagnostic boundedBuffer
	cmd.Stdout = &out
	cmd.Stderr = &diagnostic
	err := cmd.Run()
	if out.overflow {
		return nil, errors.New("size")
	}
	if err != nil {
		return append(diagnostic.buf.Bytes(), out.buf.Bytes()...), err
	}
	return out.buf.Bytes(), nil
}

type gitAuthKey struct{}
type gitAuth struct{ origin, token string }

func authEnvironment(auth gitAuth) []string {
	return []string{"GIT_TRACE_REDACT=1", "GIT_CONFIG_COUNT=2", "GIT_CONFIG_KEY_0=http." + auth.origin + ".extraHeader", "GIT_CONFIG_VALUE_0=Authorization: Basic " + base64.StdEncoding.EncodeToString([]byte("x-access-token:"+auth.token)), "GIT_CONFIG_KEY_1=http.followRedirects", "GIT_CONFIG_VALUE_1=false"}
}

type Request struct {
	Op        string   `json:"op"`
	Cwd       string   `json:"cwd,omitempty"`
	Name      string   `json:"name,omitempty"`
	Value     string   `json:"value,omitempty"`
	Message   string   `json:"message,omitempty"`
	Paths     []string `json:"paths,omitempty"`
	Flag      bool     `json:"flag,omitempty"`
	Confirmed bool     `json:"confirmed,omitempty"`
	Token     string   `json:"token,omitempty"`
}
type Response struct {
	Data  any    `json:"data,omitempty"`
	Error string `json:"error,omitempty"`
}

var hashPattern = regexp.MustCompile("^[a-f0-9]{40}([a-f0-9]{24})?$")
var stashPattern = regexp.MustCompile("^stash@\\{[0-9]+\\}$")

func (q Request) ReadOnly() bool {
	switch q.Op {
	case "status", "diff", "history", "pending", "files", "show", "branches", "stashes", "remotes", "account", "repos", "owners", "draftdiff", "open":
		return true
	}
	return false
}
func classify(err error) string {
	s := strings.ToLower(err.Error())
	for _, item := range []struct {
		parts []string
		code  string
	}{
		{[]string{"failed: size:"}, "size"},
		{[]string{"not fully merged"}, "unmerged"},
		{[]string{"would be overwritten", "please commit your changes"}, "dirty"},
		{[]string{"conflict", "unmerged files", "needs merge"}, "conflict"},
		{[]string{"non-fast-forward", "fetch first", "[rejected]"}, "behind"},
		{[]string{"authentication", "permission denied", "could not read username", "403", "401"}, "auth"},
		{[]string{"certificate", "ssl", "tls"}, "tls"},
		{[]string{"could not resolve", "failed to connect", "network", "timed out", "context deadline"}, "network"},
		{[]string{"identity unknown", "auto-detect email", "empty ident name"}, "identity"},
		{[]string{"no upstream", "no tracking", "no configured push destination"}, "upstream"},
		{[]string{"already exists"}, "exists"},
		{[]string{"nothing to commit"}, "clean"},
	} {
		for _, part := range item.parts {
			if strings.Contains(s, part) {
				return item.code
			}
		}
	}
	switch s {
	case "invalid", "size", "confirm", "stale", "auth", "exists", "credential", "empty", "network", "directory", "unavailable", "tls", "nopush", "identity", "denied", "binary":
		return s
	}
	return "failed"
}
func Execute(ctx context.Context, q Request) Response { return execute(ctx, q, githubService()) }
func execute(ctx context.Context, q Request, hub githubClient) Response {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	data, err := perform(ctx, q, hub)
	if err != nil {
		return Response{Error: classify(err)}
	}
	return Response{Data: data}
}
func JSON(ctx context.Context, body string) string {
	var q Request
	if len(body) > 1<<20 || json.Unmarshal([]byte(body), &q) != nil {
		return `{"error":"invalid"}`
	}
	data, _ := json.Marshal(Execute(ctx, q))
	return string(data)
}
func validURL(s string) bool {
	if s == "" || strings.HasPrefix(s, "-") || strings.ContainsAny(s, "\r\n\x00") || strings.Contains(s, "::") {
		return false
	}
	if !strings.Contains(s, "://") {
		return true
	}
	u, e := url.Parse(s)
	if e != nil || u.RawQuery != "" || u.Fragment != "" {
		return false
	}
	switch u.Scheme {
	case "ssh":
		if u.User != nil {
			_, pass := u.User.Password()
			return !pass
		}
		return true
	case "file", "git", "http", "https":
		return u.User == nil
	}
	return false
}
func splitRecords(s, sep string) []string {
	return strings.FieldsFunc(s, func(r rune) bool { return string(r) == sep })
}
func cleanName(s string) bool {
	return s != "" && !strings.HasPrefix(s, "-") && !strings.ContainsAny(s, "\r\n\x00")
}
func perform(ctx context.Context, q Request, hub githubClient) (any, error) {
	bad := errors.New("invalid")
	if q.Op == "forget" {
		return nil, hub.vault(ctx, "erase", "")
	}
	if q.Op == "connect" || q.Op == "account" || q.Op == "repos" || q.Op == "owners" {
		return hub.account(ctx, q)
	}
	dir, e := normalizeCwd(q.Cwd)
	if e != nil {
		return nil, bad
	}
	dir, e = filepath.Abs(dir)
	if e != nil {
		return nil, bad
	}
	run := func(args ...string) (string, error) { return runGit(ctx, dir, args...) }
	mutate := func(args ...string) (any, error) { _, e := run(args...); return nil, e }
	if info, err := os.Stat(dir); err != nil || !info.IsDir() {
		return nil, errors.New("directory")
	}
	if q.Op == "init" {
		return mutate("init", "-b", "main")
	}
	network := func(args ...string) (string, error) {
		origin := hub.gitOrigin
		if origin == "" {
			origin = "https://github.com/"
		}
		useToken := q.Op == "publish" || q.Op == "clone" && strings.HasPrefix(q.Value, origin)
		if !useToken && q.Op != "clone" {
			remotes, err := run("remote")
			if err != nil {
				return "", err
			}
			for _, name := range strings.Fields(remotes) {
				addr, _ := run("remote", "get-url", name)
				pushAddr, _ := run("remote", "get-url", "--push", name)
				if strings.HasPrefix(addr, origin) || strings.HasPrefix(pushAddr, origin) {
					useToken = true
					break
				}
			}
		}
		authCtx := ctx
		if useToken {
			token := q.Token
			if token == "" {
				token = hub.token(ctx)
			}
			if token != "" {
				authCtx = context.WithValue(ctx, gitAuthKey{}, gitAuth{origin, token})
			}
		}
		return runGit(authCtx, dir, args...)
	}
	if q.Op == "clone" {
		if !validURL(q.Value) || !cleanName(q.Name) || filepath.Base(q.Name) != q.Name || q.Name == "." || q.Name == ".." {
			return nil, bad
		}
		_, e := network("clone", "--", q.Value, q.Name)
		return filepath.Join(dir, q.Name), e
	}
	root, e := run("rev-parse", "--show-toplevel")
	if e != nil {
		if q.Op == "status" && strings.Contains(e.Error(), "not a git repository") {
			return map[string]any{"cwd": dir, "files": []FileStatus{}}, nil
		}
		return nil, e
	}
	dir = strings.TrimRight(root, "\r\n")
	if q.Op == "status" {
		st, e := Status(ctx, dir)
		if e != nil {
			return nil, e
		}
		remotes, e := run("remote")
		return struct {
			*StatusData
			Remotes []string `json:"remotes"`
		}{st, strings.Fields(remotes)}, e
	}
	for _, p := range q.Paths {
		if !filepath.IsLocal(p) || p == "." || filepath.Clean(p) != filepath.FromSlash(p) {
			return nil, bad
		}
	}
	switch q.Op {
	case "stage":
		return nil, Stage(ctx, dir, q.Paths)
	case "unstage":
		return nil, Unstage(ctx, dir, q.Paths)
	case "discard":
		return discard(ctx, dir, q)
	case "save":
		if len(q.Paths) != 1 {
			return nil, bad
		}
		return nil, saveDocument(dir, q.Paths[0], q.Value, q.Message)
	case "diff", "open":
		if len(q.Paths) != 1 {
			return nil, bad
		}
		if q.Op == "open" {
			return openDocument(dir, q.Paths[0])
		}
		st, e := Status(ctx, dir)
		if e != nil {
			return nil, e
		}
		for _, f := range st.Files {
			if f.Path == q.Paths[0] && f.Status == "untracked" {
				s, _, e := readWorktreeFile(dir, f.Path)
				return makeAddedFilePatch(f.Path, s), e
			}
		}
		return Diff(ctx, dir, q.Paths[0], q.Flag)
	case "draftdiff":
		s, e := Diff(ctx, dir, "", true)
		if e != nil || s != "" {
			return s, e
		}
		s, e = Diff(ctx, dir, "", false)
		if e != nil {
			return nil, e
		}
		u, e := UntrackedDiff(ctx, dir)
		return s + u, e
	case "identity":
		if strings.TrimSpace(q.Name) == "" || !strings.Contains(q.Value, "@") {
			return nil, bad
		}
		if _, e := run("config", "--local", "user.name", q.Name); e != nil {
			return nil, e
		}
		return mutate("config", "--local", "user.email", q.Value)
	case "commit", "amend":
		if strings.TrimSpace(q.Message) == "" {
			return nil, bad
		}
		for _, key := range []string{"user.name", "user.email"} {
			if s, _ := run("config", "--get", key); strings.TrimSpace(s) == "" {
				return nil, errors.New("identity")
			}
		}
		args := []string{"commit", "-m", q.Message}
		if q.Op == "amend" {
			args = append(args, "--amend")
		}
		return mutate(args...)
	case "branches":
		refs, e := run("for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes")
		if e != nil {
			return nil, e
		}
		groups := map[string][]string{"local": {}, "remote": {}}
		for _, ref := range strings.Fields(refs) {
			if name, ok := strings.CutPrefix(ref, "refs/heads/"); ok {
				groups["local"] = append(groups["local"], name)
			}
			if name, ok := strings.CutPrefix(ref, "refs/remotes/"); ok && !strings.HasSuffix(name, "/HEAD") {
				groups["remote"] = append(groups["remote"], name)
			}
		}
		return groups, nil
	case "switch", "branch", "merge", "deletebranch":
		if !cleanName(q.Name) {
			return nil, bad
		}
		switch q.Op {
		case "switch":
			if _, e := run("show-ref", "--verify", "--quiet", "refs/remotes/"+q.Name); e == nil {
				local, e := run("for-each-ref", "--format=%(refname:short)%09%(upstream:short)", "refs/heads")
				if e != nil {
					return nil, e
				}
				for _, line := range strings.Split(local, "\n") {
					name, upstream, _ := strings.Cut(line, "\t")
					if upstream == q.Name {
						return mutate("switch", name)
					}
				}
				return mutate("switch", "--track", q.Name)
			}
			return mutate("switch", q.Name)
		case "branch":
			args := []string{"switch", "-c", q.Name}
			if q.Value != "" {
				if !cleanName(q.Value) {
					return nil, bad
				}
				args = append(args, q.Value)
			}
			return mutate(args...)
		case "merge":
			return mutate("merge", "--no-edit", q.Name)
		default:
			flag := "-d"
			if q.Flag && q.Confirmed {
				flag = "-D"
			}
			return mutate("branch", flag, "--", q.Name)
		}
	case "abort":
		return mutate("merge", "--abort")
	case "stash":
		args := []string{"stash", "push"}
		if q.Flag {
			args = append(args, "-u")
		}
		if q.Message != "" {
			args = append(args, "-m", q.Message)
		}
		return mutate(args...)
	case "stashes":
		return run("stash", "list", "--format=%gd%x09%gs")
	case "apply", "pop", "drop":
		if !stashPattern.MatchString(q.Name) {
			return nil, bad
		}
		if q.Op == "drop" && !q.Confirmed {
			return nil, errors.New("confirm")
		}
		return mutate("stash", q.Op, q.Name)
	case "history", "pending":
		args := []string{"log", "-50", "--format=%H%x00%an%x00%aI%x00%ar%x00%D%x00%s", "-z"}
		if _, e := run("rev-parse", "--verify", "HEAD"); e != nil {
			return []string{}, nil
		}
		if q.Op == "pending" {
			args = append(args, "@{upstream}..HEAD")
		}
		s, e := run(args...)
		return strings.Split(strings.TrimSuffix(s, "\x00"), "\x00"), e
	case "files", "show":
		if !hashPattern.MatchString(q.Name) {
			return nil, bad
		}
		if q.Op == "files" {
			s, e := run("diff-tree", "--root", "-m", "--no-commit-id", "--name-only", "-r", "-z", q.Name)
			return splitRecords(s, "\x00"), e
		}
		if len(q.Paths) != 1 {
			return nil, bad
		}
		if q.Flag {
			return commitComparison(ctx, dir, q.Name, q.Paths[0])
		}
		return run("show", "--format=", "--first-parent", q.Name, "--", q.Paths[0])
	case "remotes":
		names, e := run("remote")
		if e != nil {
			return nil, e
		}
		result := map[string]string{}
		for _, n := range strings.Fields(names) {
			s, e := run("remote", "get-url", n)
			if e != nil {
				return nil, e
			}
			s = strings.TrimSpace(s)
			if !validURL(s) {
				s = "•••"
			}
			result[n] = s
		}
		return result, nil
	case "addremote", "setremote", "rmremote":
		if !cleanName(q.Name) {
			return nil, bad
		}
		if q.Op == "rmremote" {
			return mutate("remote", "remove", q.Name)
		}
		if !validURL(q.Value) {
			return nil, bad
		}
		op := "add"
		if q.Op == "setremote" {
			op = "set-url"
		}
		return mutate("remote", op, q.Name, q.Value)
	case "pull", "sync":
		if _, e := network("pull", "--no-rebase", "--no-edit"); e != nil {
			return nil, e
		}
		if q.Op == "pull" {
			return nil, nil
		}
		_, e := network("push")
		return nil, e
	case "push", "fetch":
		_, e := network(q.Op)
		return nil, e
	case "publishbranch", "publish":
		branch, e := run("symbolic-ref", "--short", "HEAD")
		if e != nil {
			return nil, e
		}
		branch = strings.TrimSpace(branch)
		if _, e := run("rev-parse", "--verify", "HEAD"); e != nil {
			return nil, errors.New("empty")
		}
		if q.Op == "publishbranch" {
			if !cleanName(q.Name) {
				return nil, bad
			}
			_, e := network("push", "-u", q.Name, branch)
			return nil, e
		}
		if remotes, e := run("remote"); e != nil || strings.TrimSpace(remotes) != "" {
			return nil, errors.New("exists")
		}
		repo, e := hub.create(ctx, q)
		if e != nil {
			return nil, e
		}
		if _, e = run("remote", "add", "origin", repo.Clone); e != nil {
			return repo.HTML, e
		}
		if _, e = network("push", "-u", "origin", branch); e != nil {
			return repo.HTML, errors.New("nopush")
		}
		return repo.HTML, nil
	}
	return nil, bad
}
