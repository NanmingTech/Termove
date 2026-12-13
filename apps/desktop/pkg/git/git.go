// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package git

import (
	"context"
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

func ParseStatusPorcelainV2(output []byte) (*StatusData, error) {
	return core.ParseStatusPorcelainV2(output)
}
func Status(ctx context.Context, cwd string) (*StatusData, error) { return core.Status(ctx, cwd) }
func Diff(ctx context.Context, cwd string, path string, staged bool) (string, error) {
	return core.Diff(ctx, cwd, path, staged)
}
func FileDiff(ctx context.Context, cwd string, path string, origPath string, staged bool) (*FileDiffData, error) {
	return core.FileDiff(ctx, cwd, path, origPath, staged)
}
func ReviewDiff(ctx context.Context, cwd string, base string) (*ReviewDiffData, error) {
	return core.ReviewDiff(ctx, cwd, base)
}
func UntrackedDiff(ctx context.Context, cwd string) (string, error) {
	return core.UntrackedDiff(ctx, cwd)
}
func Stage(ctx context.Context, cwd string, paths []string) error { return core.Stage(ctx, cwd, paths) }
func Unstage(ctx context.Context, cwd string, paths []string) error {
	return core.Unstage(ctx, cwd, paths)
}
func Commit(ctx context.Context, cwd string, message string) (*CommitResult, error) {
	return core.Commit(ctx, cwd, message)
}
