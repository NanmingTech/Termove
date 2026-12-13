package gitwork

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/cgi"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func fixture(t *testing.T) string {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("GIT_CONFIG_GLOBAL", os.DevNull)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_AUTHOR_DATE", "2025-01-10T14:00:00Z")
	t.Setenv("GIT_COMMITTER_DATE", "2025-01-10T14:00:00Z")
	return t.TempDir()
}
func gitFixture(t *testing.T, dir string, args ...string) string {
	t.Helper()
	b, e := exec.Command("git", append([]string{"-C", dir}, args...)...).Output()
	if e != nil {
		t.Fatalf("fixture git %s: %v", args[0], e)
	}
	return strings.TrimSpace(string(b))
}
func put(t *testing.T, dir, path, value string) {
	t.Helper()
	if e := os.WriteFile(filepath.Join(dir, path), []byte(value), 0600); e != nil {
		t.Fatal(e)
	}
}

func TestGraphicalWorkflow(t *testing.T) {
	dir := fixture(t)
	ctx := context.Background()
	hub := githubClient{token: func(context.Context) string { return "" }}
	run := func(q Request) any {
		t.Helper()
		q.Cwd = dir
		r := execute(ctx, q, hub)
		if r.Error != "" {
			t.Fatalf("%s: %s", q.Op, r.Error)
		}
		return r.Data
	}
	run(Request{Op: "status"})
	run(Request{Op: "init"})
	put(t, dir, "[a] b", "first\n")
	paths := []string{"[a] b"}
	if diff := run(Request{Op: "diff", Paths: paths}).(string); !strings.Contains(diff, "+first") {
		t.Fatal("missing added text")
	}
	run(Request{Op: "stage", Paths: paths})
	run(Request{Op: "unstage", Paths: paths})
	run(Request{Op: "stage", Paths: paths})
	if r := execute(ctx, Request{Cwd: dir, Op: "commit", Message: "First"}, hub); r.Error != "identity" {
		t.Fatal(r.Error)
	}
	run(Request{Op: "identity", Name: "Test", Value: "test@example.invalid"})
	run(Request{Op: "commit", Message: "First"})
	run(Request{Op: "branch", Name: "topic", Value: "main"})
	put(t, dir, paths[0], "second\n")
	put(t, dir, "new", "extra")
	run(Request{Op: "stash", Flag: true, Message: "work"})
	if !strings.Contains(run(Request{Op: "stashes"}).(string), "work") {
		t.Fatal("missing stash")
	}
	run(Request{Op: "pop", Name: "stash@{0}"})
	run(Request{Op: "stage", Paths: paths})
	run(Request{Op: "commit", Message: "Second"})
	hash := run(Request{Op: "history"}).([]string)[0]
	if files := run(Request{Op: "files", Name: hash}).([]string); len(files) != 1 || files[0] != paths[0] {
		t.Fatal(files)
	}
	if s := run(Request{Op: "show", Name: hash, Paths: paths}).(string); !strings.Contains(s, "+second") {
		t.Fatal("missing commit diff")
	}
	put(t, dir, paths[0], "third")
	for _, test := range []struct{ rev, before, after string }{
		{hash, "first\n", "second\n"},
		{gitFixture(t, dir, "rev-parse", "HEAD^"), "", "first\n"},
	} {
		q := Request{Op: "show", Name: test.rev, Paths: paths, Flag: true}
		pair := run(q).(*FileDiffData)
		if !q.ReadOnly() || pair.Original != test.before || pair.Modified != test.after {
			t.Fatalf("wrong comparison: %#v", pair)
		}
	}
	if r := execute(ctx, Request{Cwd: dir, Op: "show", Name: "HEAD", Paths: paths, Flag: true}, hub); r.Error != "invalid" {
		t.Fatal("expected full object ID")
	}
	q := Request{Op: "discard", Cwd: dir, Paths: []string{"new", paths[0]}}
	if r := execute(ctx, q, hub); r.Error != "confirm" {
		t.Fatal("discard without confirmation")
	}
	if data, _ := os.ReadFile(filepath.Join(dir, paths[0])); string(data) != "third" {
		t.Fatal("discard changed file before confirmation")
	}
	q.Confirmed = true
	run(q)
	if _, e := os.Stat(filepath.Join(dir, "new")); !os.IsNotExist(e) {
		t.Fatal("untracked file retained")
	}
	if data, _ := os.ReadFile(filepath.Join(dir, paths[0])); string(data) != "second\n" {
		t.Fatal("tracked file not restored")
	}
	run(Request{Op: "switch", Name: "main"})
	run(Request{Op: "merge", Name: "topic"})
	run(Request{Op: "deletebranch", Name: "topic"})
}

func TestConnectPublishCloneSyncAndOfflineClear(t *testing.T) {
	dir := fixture(t)
	ctx := context.Background()
	bareRoot := t.TempDir()
	gitFixture(t, bareRoot, "init", "--bare", "-b", "main", "project.git")
	gitFixture(t, filepath.Join(bareRoot, "project.git"), "config", "http.receivepack", "true")
	execPath := gitFixture(t, dir, "--exec-path")
	var secret [32]byte
	rand.Read(secret[:])
	token := hex.EncodeToString(secret[:])
	backend := &cgi.Handler{Path: filepath.Join(execPath, "git-http-backend"), Dir: bareRoot, Env: []string{"GIT_PROJECT_ROOT=" + bareRoot, "GIT_HTTP_EXPORT_ALL=1"}}
	gitHTTP := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, pass, ok := r.BasicAuth()
		if !ok || user != "x-access-token" || pass != token {
			w.Header().Set("WWW-Authenticate", `Basic realm="fixture"`)
			w.WriteHeader(401)
			return
		}
		backend.ServeHTTP(w, r)
	}))
	defer gitHTTP.Close()
	var creates int
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+token {
			w.WriteHeader(401)
			return
		}
		switch r.URL.Path {
		case "/user":
			json.NewEncoder(w).Encode(account{"owner"})
		case "/user/orgs":
			json.NewEncoder(w).Encode([]account{{"org"}})
		case "/user/repos":
			json.NewEncoder(w).Encode([]repository{{"org/project", gitHTTP.URL + "/project.git", "https://example.invalid/project"}})
		case "/orgs/org/repos":
			var body struct {
				Name    string
				Private bool
			}
			json.NewDecoder(r.Body).Decode(&body)
			if body.Name != "project" || !body.Private || r.Method != "POST" {
				t.Error("unexpected publication")
			}
			creates++
			if creates > 1 {
				w.WriteHeader(422)
				return
			}
			json.NewEncoder(w).Encode(repository{"org/project", gitHTTP.URL + "/project.git", "https://example.invalid/project"})
		default:
			w.WriteHeader(404)
		}
	}))
	defer api.Close()
	saved := ""
	hub := githubClient{gitHTTP.URL + "/", api.URL, api.Client(), func(_ context.Context, op, val string) error {
		if op == "store" {
			saved = val
		} else {
			saved = ""
		}
		return nil
	}, func(context.Context) string { return saved }}
	run := func(at string, q Request) any {
		t.Helper()
		q.Cwd = at
		r := execute(ctx, q, hub)
		if r.Error != "" {
			t.Fatalf("%s: %s", q.Op, r.Error)
		}
		b, _ := json.Marshal(r)
		if strings.Contains(string(b), token) {
			t.Fatal("credential returned")
		}
		return r.Data
	}
	run(dir, Request{Op: "connect", Token: token})
	run(dir, Request{Op: "account"})
	run(dir, Request{Op: "repos"})
	run(dir, Request{Op: "owners"})
	run(dir, Request{Op: "init"})
	run(dir, Request{Op: "identity", Name: "Local", Value: "local@example.invalid"})
	put(t, dir, "a", "initial")
	run(dir, Request{Op: "stage", Paths: []string{"a"}})
	run(dir, Request{Op: "commit", Message: "Initial"})
	run(dir, Request{Op: "publish", Name: "project", Value: "org"})
	if s := gitFixture(t, dir, "remote", "get-url", "origin"); s != gitHTTP.URL+"/project.git" {
		t.Fatal("unexpected remote")
	}
	if s := gitFixture(t, dir, "rev-parse", "--abbrev-ref", "@{u}"); s != "origin/main" {
		t.Fatal(s)
	}
	if _, err := hub.create(ctx, Request{Name: "project", Value: "org", Token: token}); err == nil || classify(err) != "exists" {
		t.Fatal("duplicate repository name was not reported")
	}
	other := run(t.TempDir(), Request{Op: "clone", Value: gitHTTP.URL + "/project.git", Name: "other"}).(string)
	run(other, Request{Op: "identity", Name: "Other", Value: "other@example.invalid"})
	for _, at := range []string{dir, other} {
		name := "local"
		if at == other {
			name = "remote"
		}
		put(t, at, name, name)
		run(at, Request{Op: "stage", Paths: []string{name}})
		run(at, Request{Op: "commit", Message: name})
	}
	run(other, Request{Op: "push"})
	if r := execute(ctx, Request{Op: "push", Cwd: dir}, hub); r.Error != "behind" {
		t.Fatalf("push rejection = %s", r.Error)
	}
	run(dir, Request{Op: "fetch"})
	run(dir, Request{Op: "sync"})
	if gitFixture(t, dir, "rev-parse", "HEAD") != gitFixture(t, filepath.Join(bareRoot, "project.git"), "rev-parse", "main") {
		t.Fatal("divergent histories did not sync")
	}
	run(dir, Request{Op: "branch", Name: "feature"})
	run(dir, Request{Op: "publishbranch", Name: "origin"})
	api.Close()
	run(dir, Request{Op: "forget"})
	if saved != "" {
		t.Fatal("offline deletion failed")
	}
}

func TestRejectInvalidPathsSecretsAndErrors(t *testing.T) {
	dir := fixture(t)
	ctx := context.Background()
	if !validURL("git@github.com:org/repo.git") || validURL("https://user:private@example.invalid/repo") || validURL("ext::bad") {
		t.Fatal("unsafe remote validation")
	}
	for _, v := range []struct{ msg, code string }{{"SSL certificate problem", "tls"}, {"Could not resolve host", "network"}, {"CONFLICT file", "conflict"}, {"Authentication failed", "auth"}, {"not fully merged", "unmerged"}} {
		if classify(assertError(v.msg)) != v.code {
			t.Error(v.code)
		}
	}
	execute(ctx, Request{Op: "init", Cwd: dir}, githubClient{})
	for _, p := range []string{"../other", ".", filepath.Join(dir, "file")} {
		if Execute(ctx, Request{Op: "discard", Cwd: dir, Paths: []string{p}, Confirmed: true}).Error != "invalid" {
			t.Error("unsafe discard path")
		}
	}
}

type assertError string

func (e assertError) Error() string { return string(e) }

func TestEditOriginalAndDiscardStagedAddition(t *testing.T) {
	dir := fixture(t)
	ctx := context.Background()
	do := func(q Request) Response { q.Cwd = dir; return Execute(ctx, q) }
	if r := do(Request{Op: "init"}); r.Error != "" {
		t.Fatal(r.Error)
	}
	paths := []string{"original"}
	put(t, dir, paths[0], "before")
	doc := do(Request{Op: "open", Paths: paths}).Data.(document)
	if !doc.Editable || doc.Text != "before" {
		t.Fatal("invalid document")
	}
	edit := Request{Op: "save", Paths: paths, Value: doc.Revision, Message: "after"}
	if r := do(edit); r.Error != "" {
		t.Fatal(r.Error)
	}
	if r := do(edit); r.Error != "stale" {
		t.Fatal("superseded revision accepted")
	}
	if r := do(Request{Op: "stage", Paths: paths}); r.Error != "" {
		t.Fatal(r.Error)
	}
	if r := do(Request{Op: "discard", Paths: paths, Flag: true, Confirmed: true}); r.Error != "" {
		t.Fatal(r.Error)
	}
	if _, err := os.Stat(filepath.Join(dir, paths[0])); !os.IsNotExist(err) {
		t.Fatal("staged addition still exists")
	}
}
