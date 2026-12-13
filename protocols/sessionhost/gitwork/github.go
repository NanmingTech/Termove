// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0
package gitwork

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

type repository struct {
	Name  string `json:"full_name"`
	Clone string `json:"clone_url"`
	HTML  string `json:"html_url"`
}
type account struct {
	Login string `json:"login"`
}
type githubClient struct {
	gitOrigin string
	endpoint  string
	client    *http.Client
	vault     func(context.Context, string, string) error
	token     func(context.Context) string
}

func credential(ctx context.Context, action, token string) (string, error) {
	if strings.ContainsAny(token, "\r\n\x00") {
		return "", errors.New("invalid")
	}
	if runtime.GOOS == "linux" {
		if tool, e := exec.LookPath("secret-tool"); e == nil {
			verb := map[string]string{"store": "store", "get": "lookup", "erase": "clear"}[action]
			args := []string{verb}
			if action == "store" {
				args = append(args, "--label=Termove GitHub")
			}
			args = append(args, "application", "termove", "service", "github")
			cmd := exec.CommandContext(ctx, tool, args...)
			cmd.Dir = os.TempDir()
			if action == "store" {
				cmd.Stdin = strings.NewReader(token)
			}
			out, e := cmd.Output()
			if e != nil {
				return "", errors.New("credential")
			}
			return strings.TrimSuffix(string(out), "\n"), nil
		}
	}
	helper := map[string]string{"darwin": "osxkeychain", "windows": "manager", "linux": "libsecret"}[runtime.GOOS]
	if helper == "" {
		return "", errors.New("credential")
	}
	// Use a distinct service entry so forgetting this app never erases the user's CLI login.
	cmd := exec.CommandContext(ctx, "git", "credential-"+helper, action)
	cmd.Dir = os.TempDir()
	if runtime.GOOS == "windows" {
		cmd.Env = append(cmd.Environ(), "GCM_CREDENTIAL_STORE=wincredman", "GCM_INTERACTIVE=never")
	}
	fields := "protocol=https\nhost=termove-github.invalid\nusername=termove\n"
	if action == "store" {
		fields += "password=" + token + "\n"
	}
	cmd.Stdin = strings.NewReader(fields + "\n")
	out, e := cmd.Output()
	if e != nil {
		return "", errors.New("credential")
	}
	for _, line := range strings.Split(string(out), "\n") {
		if v, ok := strings.CutPrefix(line, "password="); ok {
			return v, nil
		}
	}
	return "", nil
}
func systemToken(ctx context.Context) string {
	if t, _ := credential(ctx, "get", ""); t != "" {
		return t
	}
	cmd := exec.CommandContext(ctx, "gh", "auth", "token", "--hostname", "github.com")
	cmd.Dir = os.TempDir()
	if out, e := cmd.Output(); e == nil {
		return strings.TrimSpace(string(out))
	}
	// Respect an existing Git credential helper without asking for terminal input.
	cmd = exec.CommandContext(ctx, "git", "credential", "fill")
	cmd.Dir = os.TempDir()
	cmd.Env = append(cmd.Environ(), "GIT_TERMINAL_PROMPT=0", "GCM_INTERACTIVE=never", "GIT_ASKPASS=")
	cmd.Stdin = strings.NewReader("protocol=https\nhost=github.com\n\n")
	if out, e := cmd.Output(); e == nil {
		for _, line := range strings.Split(string(out), "\n") {
			if s, ok := strings.CutPrefix(line, "password="); ok {
				return s
			}
		}
	}
	return ""
}
func githubService() githubClient {
	return githubClient{"https://github.com/", "https://api.github.com", &http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}, func(ctx context.Context, op, t string) error { _, e := credential(ctx, op, t); return e }, systemToken}
}
func (g githubClient) request(ctx context.Context, token, path string, body, output any) error {
	if token == "" {
		return errors.New("auth")
	}
	var data []byte
	method := "GET"
	if body != nil {
		data, _ = json.Marshal(body)
		method = "POST"
	}
	req, e := http.NewRequestWithContext(ctx, method, g.endpoint+path, bytes.NewReader(data))
	if e != nil {
		return errors.New("invalid")
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/vnd.github+json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, e := g.client.Do(req)
	if e != nil {
		if strings.Contains(e.Error(), "certificate") {
			return errors.New("tls")
		}
		return errors.New("network")
	}
	defer res.Body.Close()
	if res.StatusCode == 401 || res.StatusCode == 403 {
		return errors.New("auth")
	}
	if res.StatusCode == 422 {
		return errors.New("exists")
	}
	if res.StatusCode/100 != 2 {
		return errors.New("unavailable")
	}
	return json.NewDecoder(io.LimitReader(res.Body, maxOutput)).Decode(output)
}
func (g githubClient) account(ctx context.Context, q Request) (any, error) {
	token := q.Token
	if token == "" && q.Op != "connect" {
		token = g.token(ctx)
	}
	if q.Op == "account" || q.Op == "connect" {
		var user account
		if e := g.request(ctx, token, "/user", nil, &user); e != nil {
			return nil, e
		}
		if q.Op == "connect" {
			return user.Login, g.vault(ctx, "store", token)
		}
		return user.Login, nil
	}
	var items []map[string]string
	for page := 1; ; page++ {
		path := fmt.Sprintf("?per_page=100&page=%d", page)
		var count int
		if q.Op == "owners" {
			var a []account
			if e := g.request(ctx, token, "/user/orgs"+path, nil, &a); e != nil {
				return nil, e
			}
			count = len(a)
			for _, v := range a {
				items = append(items, map[string]string{"name": v.Login})
			}
		} else {
			var a []repository
			if e := g.request(ctx, token, "/user/repos"+path, nil, &a); e != nil {
				return nil, e
			}
			count = len(a)
			for _, v := range a {
				items = append(items, map[string]string{"name": v.Name, "url": v.Clone})
			}
		}
		if count < 100 {
			return items, nil
		}
	}
}
func (g githubClient) create(ctx context.Context, q Request) (repository, error) {
	var repo repository
	if !cleanName(q.Name) || filepath.Base(q.Name) != q.Name || strings.ContainsAny(q.Name, "/\\") || q.Name == "." || q.Name == ".." {
		return repo, errors.New("invalid")
	}
	path := "/user/repos"
	if q.Value != "" {
		if !cleanName(q.Value) || strings.ContainsAny(q.Value, "/.") {
			return repo, errors.New("invalid")
		}
		path = "/orgs/" + url.PathEscape(q.Value) + "/repos"
	}
	token := q.Token
	if token == "" {
		token = g.token(ctx)
	}
	e := g.request(ctx, token, path, map[string]any{"name": q.Name, "description": q.Message, "private": !q.Flag}, &repo)
	if e == nil && (!validURL(repo.Clone) || repo.HTML == "") {
		e = errors.New("invalid")
	}
	return repo, e
}
