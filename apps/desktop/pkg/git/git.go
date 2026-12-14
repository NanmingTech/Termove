// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package git

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"

	core "github.com/NanmingTech/Termove/protocols/sessionhost/gitwork"
)

const GitFileStatusAdded = core.GitFileStatusAdded
const GitFileStatusModified = core.GitFileStatusModified
const GitFileStatusDeleted = core.GitFileStatusDeleted
const GitFileStatusRenamed = core.GitFileStatusRenamed
const GitFileStatusCopied = core.GitFileStatusCopied
const GitFileStatusChanged = core.GitFileStatusChanged
const GitFileStatusUntracked = core.GitFileStatusUntracked
const GitFileStatusConflicted = core.GitFileStatusConflicted

type FileStatus = core.FileStatus
type StatusData = core.StatusData
type CommitResult = core.CommitResult
type FileDiffData = core.FileDiffData
type ReviewDiffData = core.ReviewDiffData
type ReviewDiffSection = core.ReviewDiffSection

func ResolveWorkingDir(cwd string) string {
	trimmed := strings.TrimSpace(cwd)
	if trimmed == "" {
		return cwd
	}
	expanded := trimmed
	if expanded == "~" || strings.HasPrefix(expanded, "~/") || strings.HasPrefix(expanded, "~\\") {
		if homeDir, err := os.UserHomeDir(); err == nil {
			rest := strings.TrimPrefix(strings.TrimPrefix(expanded, "~"), "/")
			rest = strings.TrimPrefix(rest, "\\")
			expanded = filepath.Join(homeDir, rest)
		}
	}
	cleaned := filepath.Clean(expanded)
	if info, err := os.Stat(cleaned); err == nil {
		if !info.IsDir() {
			return filepath.Dir(cleaned)
		}
		return cleaned
	} else if os.IsNotExist(err) && filepath.Ext(cleaned) != "" {
		parent := filepath.Dir(cleaned)
		if parent != cleaned {
			if pInfo, pErr := os.Stat(parent); pErr == nil && pInfo.IsDir() {
				return parent
			}
		}
	}
	return cwd
}

func NormalizeWorkRequestJSON(raw string) string {
	var req core.Request
	if len(raw) > 1<<20 || json.Unmarshal([]byte(raw), &req) != nil || strings.TrimSpace(req.Cwd) == "" {
		return raw
	}
	resolved := ResolveWorkingDir(req.Cwd)
	if resolved == req.Cwd {
		return raw
	}
	req.Cwd = resolved
	updated, err := json.Marshal(req)
	if err != nil {
		return raw
	}
	return string(updated)
}

func ParseStatusPorcelainV2(output []byte) (*StatusData, error) {
	return core.ParseStatusPorcelainV2(output)
}
func Status(ctx context.Context, cwd string) (*StatusData, error) {
	return core.Status(ctx, ResolveWorkingDir(cwd))
}
func Diff(ctx context.Context, cwd string, path string, staged bool) (string, error) {
	return core.Diff(ctx, ResolveWorkingDir(cwd), path, staged)
}
func FileDiff(ctx context.Context, cwd string, path string, origPath string, staged bool) (*FileDiffData, error) {
	return core.FileDiff(ctx, ResolveWorkingDir(cwd), path, origPath, staged)
}
func ReviewDiff(ctx context.Context, cwd string, base string) (*ReviewDiffData, error) {
	return core.ReviewDiff(ctx, ResolveWorkingDir(cwd), base)
}
func UntrackedDiff(ctx context.Context, cwd string) (string, error) {
	return core.UntrackedDiff(ctx, ResolveWorkingDir(cwd))
}
func Stage(ctx context.Context, cwd string, paths []string) error {
	return core.Stage(ctx, ResolveWorkingDir(cwd), paths)
}
func Unstage(ctx context.Context, cwd string, paths []string) error {
	return core.Unstage(ctx, ResolveWorkingDir(cwd), paths)
}
func Commit(ctx context.Context, cwd string, message string) (*CommitResult, error) {
	return core.Commit(ctx, ResolveWorkingDir(cwd), message)
}
