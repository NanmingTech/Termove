// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0
package gitwork

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

type document struct {
	Text     string `json:"text"`
	Revision string `json:"revision"`
	Editable bool   `json:"editable"`
}

func openDocument(dir, path string) (document, error) {
	text, exists, e := readWorktreeFile(dir, path)
	if e != nil {
		return document{}, e
	}
	if !exists {
		return document{}, errors.New("stale")
	}
	if !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
		return document{}, errors.New("binary")
	}
	sum := sha256.Sum256([]byte(text))
	info, e := os.Lstat(filepath.Join(dir, path))
	return document{text, hex.EncodeToString(sum[:]), e == nil && info.Mode().IsRegular() && len(text) < 512*1024}, e
}

// Replace only a text file that still matches the user's open revision. Create
// the temporary file beside it so the final rename stays on the same volume.
func saveDocument(dir, path, revision, content string) error {
	if len(content) > 512*1024 || strings.ContainsRune(content, 0) {
		return errors.New("size")
	}
	root, e := os.OpenRoot(dir)
	if e != nil {
		return e
	}
	defer root.Close()
	info, e := root.Lstat(path)
	if e != nil || !info.Mode().IsRegular() {
		return errors.New("stale")
	}
	temp := filepath.Join(filepath.Dir(path), ".termove-edit-"+rand.Text())
	f, e := root.OpenFile(temp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		return e
	}
	defer root.Remove(temp)
	if _, e = f.WriteString(content); e == nil {
		e = f.Chmod(info.Mode().Perm())
	}
	closed := f.Close()
	if e != nil {
		return e
	}
	if closed != nil {
		return closed
	}
	previous, e := openDocument(dir, path)
	if e != nil || !previous.Editable || previous.Revision != revision {
		return errors.New("stale")
	}
	return root.Rename(temp, path)
}

func discard(ctx context.Context, dir string, q Request) (any, error) {
	if !q.Confirmed || len(q.Paths) == 0 {
		return nil, errors.New("confirm")
	}
	st, e := Status(ctx, dir)
	if e != nil {
		return nil, e
	}
	entries := map[string]FileStatus{}
	for _, f := range st.Files {
		entries[f.Path] = f
	}
	for _, p := range q.Paths {
		f, ok := entries[p]
		if !ok || f.Status == "conflicted" || (!q.Flag && f.WorktreeStatus == ".") || (q.Flag && (f.IndexStatus == "." || f.IndexStatus == "?")) {
			return nil, errors.New("stale")
		}
		if info, e := os.Lstat(filepath.Join(dir, p)); e == nil && info.IsDir() {
			return nil, errors.New("invalid")
		}
	}
	for _, p := range q.Paths {
		f := entries[p]
		var args []string
		if q.Flag {
			if f.IndexStatus == "A" || f.IndexStatus == "C" {
				args = []string{"rm", "-f", "--", p}
			} else {
				args = []string{"restore", "--source=HEAD", "--staged", "--worktree", "--", p}
				if f.OrigPath != "" {
					args = append(args, f.OrigPath)
				}
			}
		} else if f.Status == "untracked" {
			args = []string{"clean", "-f", "--", p}
		} else {
			args = []string{"restore", "--worktree", "--", p}
		}
		if _, e = runGit(ctx, dir, args...); e != nil {
			return nil, e
		}
	}
	return nil, nil
}
