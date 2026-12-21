// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package filework

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

const (
	MaxTextPreviewBytes  = 512 * 1024
	MaxImagePreviewBytes = 12 * 1024 * 1024
	MaxChunkBytes        = 1024 * 1024
	DefaultChunkBytes    = 256 * 1024
	MaxListEntries       = 5000
	StaleUploadPartAge   = 2 * time.Hour

	UploadPartPrefix = ".termove-upload-"
	UploadPartSuffix = ".part"
	EditTempPrefix   = ".termove-edit-"
	ReplaceBakPrefix = ".termove-replace-"
)

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
var recoverySuffixPattern = regexp.MustCompile(`(\.termove-recovery-[0-9a-zA-Z-]+)+`)

// AbandonedUploadLeaseAge bounds how long an unrenewed staged upload .part file
// survives if the client disconnects or crashes before upload_commit / upload_cancel.
var AbandonedUploadLeaseAge = 60 * time.Second

type uploadLease struct {
	partPath string
	seq      uint64
	timer    *time.Timer
}

var (
	uploadLeaseMu sync.Mutex
	uploadLeases  = make(map[string]*uploadLease)

	uploadOpMu    sync.Mutex
	uploadOpLocks = make(map[string]*sync.Mutex)
)

func lockUploadID(uploadID string) func() {
	key := strings.ToLower(uploadID)
	uploadOpMu.Lock()
	mu, ok := uploadOpLocks[key]
	if !ok {
		mu = &sync.Mutex{}
		uploadOpLocks[key] = mu
	}
	uploadOpMu.Unlock()
	mu.Lock()
	return mu.Unlock
}

func deleteUploadLock(uploadID string) {
	key := strings.ToLower(uploadID)
	uploadOpMu.Lock()
	delete(uploadOpLocks, key)
	uploadOpMu.Unlock()
}

func touchUploadLease(uploadID, partPath string) {
	age := AbandonedUploadLeaseAge
	if age <= 0 {
		return
	}
	key := strings.ToLower(uploadID)
	uploadLeaseMu.Lock()
	defer uploadLeaseMu.Unlock()
	lease, ok := uploadLeases[key]
	if !ok {
		lease = &uploadLease{}
		uploadLeases[key] = lease
	} else if lease.timer != nil {
		lease.timer.Stop()
	}
	lease.partPath = partPath
	lease.seq++
	seq := lease.seq
	lease.timer = time.AfterFunc(age, func() {
		unlock := lockUploadID(key)
		defer unlock()
		var reapPath string
		uploadLeaseMu.Lock()
		if cur, exists := uploadLeases[key]; exists && cur.seq == seq {
			reapPath = cur.partPath
			delete(uploadLeases, key)
		}
		uploadLeaseMu.Unlock()
		if reapPath != "" {
			_ = os.Remove(reapPath)
			deleteUploadLock(key)
		}
	})
}

func clearUploadLease(uploadID string) {
	key := strings.ToLower(uploadID)
	uploadLeaseMu.Lock()
	defer uploadLeaseMu.Unlock()
	if lease, ok := uploadLeases[key]; ok {
		if lease.timer != nil {
			lease.timer.Stop()
		}
		delete(uploadLeases, key)
	}
}

type Request struct {
	Op             string `json:"op"`
	Path           string `json:"path,omitempty"`
	Dir            string `json:"dir,omitempty"`
	Name           string `json:"name,omitempty"`
	NewName        string `json:"newName,omitempty"`
	Text           string `json:"text,omitempty"`
	Data64         string `json:"data64,omitempty"`
	ExpectedSHA256 string `json:"expectedSha256,omitempty"`
	ConflictPolicy string `json:"conflictPolicy,omitempty"`
	UploadID       string `json:"uploadId,omitempty"`
	Offset         int64  `json:"offset,omitempty"`
	Length         int    `json:"length,omitempty"`
	Size           int64  `json:"size,omitempty"`
	ShowHidden     bool   `json:"showHidden,omitempty"`
	Recursive      bool   `json:"recursive,omitempty"`
	Preview        bool   `json:"preview,omitempty"`
	Confirmed      bool   `json:"confirmed,omitempty"`
}

type Response struct {
	Data  any    `json:"data,omitempty"`
	Error string `json:"error,omitempty"`
}

type Entry struct {
	Name     string `json:"name"`
	Path     string `json:"path"`
	Dir      string `json:"dir"`
	IsDir    bool   `json:"isDir"`
	Symlink  bool   `json:"symlink,omitempty"`
	Hidden   bool   `json:"hidden,omitempty"`
	ReadOnly bool   `json:"readOnly,omitempty"`
	NotFound bool   `json:"notFound,omitempty"`
	Size     int64  `json:"size"`
	ModTime  int64  `json:"modTime"`
	Mode     string `json:"mode,omitempty"`
	Kind     string `json:"kind"`
	MimeType string `json:"mimeType"`
}

type ListResult struct {
	Platform    string   `json:"platform"`
	Home        string   `json:"home"`
	Drives      []string `json:"drives,omitempty"`
	Path        string   `json:"path"`
	Parent      string   `json:"parent"`
	Name        string   `json:"name"`
	Entries     []Entry  `json:"entries"`
	Total       int      `json:"total"`
	HiddenCount int      `json:"hiddenCount"`
	Truncated   bool     `json:"truncated,omitempty"`
}

type InfoResult struct {
	Platform string   `json:"platform"`
	Home     string   `json:"home"`
	Drives   []string `json:"drives,omitempty"`
	Entry    Entry    `json:"entry"`
}

type ReadResult struct {
	Entry              Entry  `json:"entry"`
	Kind               string `json:"kind"`
	MimeType           string `json:"mimeType"`
	Text               string `json:"text,omitempty"`
	Data64             string `json:"data64,omitempty"`
	SHA256             string `json:"sha256,omitempty"`
	Editable           bool   `json:"editable,omitempty"`
	TooLarge           bool   `json:"tooLarge,omitempty"`
	PreviewUnsupported bool   `json:"previewUnsupported,omitempty"`
	LimitBytes         int64  `json:"limitBytes,omitempty"`
	Offset             int64  `json:"offset,omitempty"`
	Length             int    `json:"length,omitempty"`
	EOF                bool   `json:"eof,omitempty"`
}

type SaveResult struct {
	Entry          *Entry `json:"entry,omitempty"`
	SHA256         string `json:"sha256,omitempty"`
	Conflict       bool   `json:"conflict,omitempty"`
	SavedCopy      bool   `json:"savedCopy,omitempty"`
	CurrentSHA256  string `json:"currentSha256,omitempty"`
	CurrentSize    int64  `json:"currentSize,omitempty"`
	CurrentModTime int64  `json:"currentModTime,omitempty"`
}

type UploadResult struct {
	UploadID        string `json:"uploadId,omitempty"`
	Name            string `json:"name,omitempty"`
	Written         int64  `json:"written,omitempty"`
	Exists          bool   `json:"exists,omitempty"`
	Skipped         bool   `json:"skipped,omitempty"`
	Cancelled       bool   `json:"cancelled,omitempty"`
	ExistingSize    int64  `json:"existingSize,omitempty"`
	ExistingModTime int64  `json:"existingModTime,omitempty"`
	SuggestedName   string `json:"suggestedName,omitempty"`
	Entry           *Entry `json:"entry,omitempty"`
}

func (q Request) ReadOnly() bool {
	switch q.Op {
	case "list", "info", "stat", "read":
		return true
	}
	return false
}

func JSON(ctx context.Context, raw string) string {
	var q Request
	if err := json.Unmarshal([]byte(raw), &q); err != nil {
		out, _ := json.Marshal(Response{Error: "invalid"})
		return string(out)
	}
	out, _ := json.Marshal(Execute(ctx, q))
	return string(out)
}

func Execute(ctx context.Context, q Request) Response {
	if err := ctx.Err(); err != nil {
		return Response{Error: classifyError(err)}
	}
	var data any
	var err error
	switch q.Op {
	case "list":
		data, err = listDir(ctx, q)
	case "info", "stat":
		data, err = statEntry(q)
	case "read":
		data, err = readEntry(q)
	case "save":
		data, err = saveText(q)
	case "upload_begin":
		data, err = uploadBegin(q)
	case "upload_chunk":
		data, err = uploadChunk(q)
	case "upload_commit":
		data, err = uploadCommit(q)
	case "upload_cancel":
		data, err = uploadCancel(q)
	case "mkdir":
		data, err = createDir(q)
	case "newfile":
		data, err = createFile(q)
	case "rename":
		data, err = renameEntry(q)
	case "delete":
		data, err = deleteEntry(q)
	default:
		err = errors.New("invalid")
	}
	if err != nil {
		return Response{Error: classifyError(err)}
	}
	return Response{Data: data}
}

func classifyError(err error) string {
	if err == nil {
		return ""
	}
	code := err.Error()
	switch code {
	case "invalid", "notfound", "exists", "directory", "notdir", "denied", "size", "binary", "stale", "conflict", "confirm", "unavailable", "notempty":
		return code
	}
	if errors.Is(err, fs.ErrNotExist) {
		return "notfound"
	}
	if errors.Is(err, fs.ErrPermission) {
		return "denied"
	}
	if errors.Is(err, fs.ErrExist) {
		return "exists"
	}
	lower := strings.ToLower(code)
	if strings.Contains(lower, "permission denied") || strings.Contains(lower, "access is denied") {
		return "denied"
	}
	if strings.Contains(lower, "no such file") || strings.Contains(lower, "cannot find the file") || strings.Contains(lower, "cannot find the path") {
		return "notfound"
	}
	if strings.Contains(lower, "already exists") || strings.Contains(lower, "file exists") {
		return "exists"
	}
	if strings.Contains(lower, "directory not empty") || strings.Contains(lower, "not empty") {
		return "notempty"
	}
	return "unavailable"
}

func isInternalTempName(name string) bool {
	if strings.HasPrefix(name, UploadPartPrefix) && strings.HasSuffix(name, UploadPartSuffix) {
		return true
	}
	if strings.HasPrefix(name, EditTempPrefix) {
		return true
	}
	if strings.HasPrefix(name, ReplaceBakPrefix) && strings.HasSuffix(name, ".bak") {
		return true
	}
	return false
}

func sweepStaleUploads(dir string, now time.Time) {
	items, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, item := range items {
		name := item.Name()
		if !strings.HasPrefix(name, UploadPartPrefix) || !strings.HasSuffix(name, UploadPartSuffix) {
			continue
		}
		info, infoErr := item.Info()
		if infoErr != nil || !info.Mode().IsRegular() {
			continue
		}
		if now.Sub(info.ModTime()) > StaleUploadPartAge {
			_ = os.Remove(filepath.Join(dir, name))
		}
	}
}

func detectKindAndMime(name string, isDir bool, sample []byte, hasSample bool) (string, string) {
	if isDir {
		return "directory", "inode/directory"
	}
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".md", ".markdown", ".mdx":
		if hasSample && !isLikelyText(sample) {
			return "binary", "application/octet-stream"
		}
		return "markdown", "text/markdown"
	case ".png":
		return "image", "image/png"
	case ".jpg", ".jpeg":
		return "image", "image/jpeg"
	case ".webp":
		return "image", "image/webp"
	case ".gif":
		return "image", "image/gif"
	case ".svg":
		return "image", "image/svg+xml"
	case ".bmp":
		return "image", "image/bmp"
	case ".ico":
		return "image", "image/x-icon"
	case ".avif":
		return "image", "image/avif"
	case ".pdf":
		return "pdf", "application/pdf"
	case ".zip", ".tar", ".gz", ".tgz", ".bz2", ".xz", ".7z", ".rar", ".jar", ".apk", ".dmg", ".exe", ".dll", ".so", ".dylib", ".bin", ".wasm", ".sqlite", ".db", ".mp4", ".mov", ".webm", ".mkv", ".mp3", ".wav", ".flac", ".ogg", ".m4a", ".woff", ".woff2", ".ttf", ".otf":
		return "binary", mimeForBinaryExt(ext)
	}

	if textMime := mimeForTextExt(name, ext); textMime != "" {
		if hasSample && !isLikelyText(sample) {
			return "binary", "application/octet-stream"
		}
		return "text", textMime
	}

	if hasSample {
		if isLikelyText(sample) {
			return "text", "text/plain"
		}
		return "binary", "application/octet-stream"
	}
	return "binary", "application/octet-stream"
}

func mimeForBinaryExt(ext string) string {
	switch ext {
	case ".zip", ".jar", ".apk":
		return "application/zip"
	case ".gz", ".tgz":
		return "application/gzip"
	case ".mp4":
		return "video/mp4"
	case ".webm":
		return "video/webm"
	case ".mp3":
		return "audio/mpeg"
	case ".wav":
		return "audio/wav"
	default:
		return "application/octet-stream"
	}
}

func mimeForTextExt(name, ext string) string {
	switch ext {
	case ".txt", ".log", ".out", ".err", ".env", ".gitignore", ".gitattributes", ".editorconfig", ".npmrc", ".dockerignore":
		return "text/plain"
	case ".json", ".jsonc", ".jsonl":
		return "application/json"
	case ".yaml", ".yml":
		return "application/yaml"
	case ".toml":
		return "application/toml"
	case ".xml", ".plist", ".csproj", ".vcxproj", ".xcstrings":
		return "application/xml"
	case ".html", ".htm":
		return "text/html"
	case ".css", ".scss", ".less":
		return "text/css"
	case ".csv", ".tsv":
		return "text/csv"
	case ".js", ".mjs", ".cjs", ".jsx":
		return "text/javascript"
	case ".ts", ".mts", ".cts", ".tsx":
		return "text/typescript"
	case ".go", ".mod", ".sum":
		return "text/x-go"
	case ".py", ".pyi":
		return "text/x-python"
	case ".rs":
		return "text/x-rust"
	case ".kt", ".kts", ".java", ".gradle":
		return "text/x-kotlin"
	case ".swift":
		return "text/x-swift"
	case ".c", ".h", ".cc", ".cpp", ".hpp", ".m", ".mm":
		return "text/x-c"
	case ".sh", ".bash", ".zsh", ".fish", ".ps1", ".bat", ".cmd":
		return "text/x-shellscript"
	case ".sql":
		return "application/sql"
	case ".ini", ".cfg", ".conf", ".properties":
		return "text/plain"
	case ".rb", ".php", ".lua", ".pl", ".r", ".dart", ".vue", ".svelte", ".graphql", ".proto":
		return "text/plain"
	}
	lowerName := strings.ToLower(name)
	switch lowerName {
	case "makefile", "dockerfile", "containerfile", "procfile", "justfile", "taskfile", "rakefile", "gemfile", "license", "notice", "readme", "authors", "changelog", "hosts", "config":
		return "text/plain"
	}
	if strings.HasPrefix(lowerName, ".env.") || strings.HasPrefix(lowerName, "dockerfile.") || strings.HasSuffix(lowerName, "rc") {
		return "text/plain"
	}
	return ""
}

func isLikelyText(data []byte) bool {
	if len(data) == 0 {
		return true
	}
	if bytes.IndexByte(data, 0) >= 0 {
		return false
	}
	if utf8.Valid(data) {
		return true
	}
	// If sample was cut mid-rune at the end of a preview buffer, trim up to 3 trailing continuation bytes.
	for trim := 1; trim <= 3 && len(data) > trim; trim++ {
		if utf8.Valid(data[:len(data)-trim]) {
			return true
		}
	}
	return false
}

func buildEntry(fullPath string, linfo fs.FileInfo, probeReadOnly bool) Entry {
	target := linfo
	isSymlink := linfo.Mode()&os.ModeSymlink != 0
	if isSymlink || (runtime.GOOS == "windows" && linfo.Mode()&os.ModeIrregular != 0) {
		if resolved, err := os.Stat(fullPath); err == nil {
			target = resolved
			isSymlink = true
		}
	}
	isDir := target.IsDir()
	name := BaseNameForOS(fullPath, runtime.GOOS)
	kind, mimeType := detectKindAndMime(name, isDir, nil, false)
	size := target.Size()
	if isDir {
		size = 0
	}
	readOnly := !target.Mode().IsRegular() && !isDir
	if !readOnly {
		readOnly = target.Mode().Perm()&0200 == 0
	}
	if probeReadOnly && !isDir && !readOnly {
		readOnly = !isWritablePath(fullPath, target)
	}
	return Entry{
		Name:     name,
		Path:     fullPath,
		Dir:      ParentPathForOS(fullPath, runtime.GOOS),
		IsDir:    isDir,
		Symlink:  isSymlink,
		Hidden:   strings.HasPrefix(name, "."),
		ReadOnly: readOnly,
		Size:     size,
		ModTime:  target.ModTime().UnixMilli(),
		Mode:     target.Mode().String(),
		Kind:     kind,
		MimeType: mimeType,
	}
}

func listDir(ctx context.Context, q Request) (*ListResult, error) {
	resolved, home, err := ResolvePath(q.Path)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(resolved)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, errors.New("notdir")
	}
	sweepStaleUploads(resolved, time.Now())

	dirEntries, err := os.ReadDir(resolved)
	if err != nil {
		return nil, err
	}

	entries := make([]Entry, 0, min(len(dirEntries), MaxListEntries))
	hiddenCount := 0
	for _, de := range dirEntries {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		name := de.Name()
		if isInternalTempName(name) {
			continue
		}
		hidden := strings.HasPrefix(name, ".")
		if hidden {
			hiddenCount++
			if !q.ShowHidden {
				continue
			}
		}
		linfo, infoErr := de.Info()
		if infoErr != nil {
			continue
		}
		fullPath := JoinPathForOS(resolved, name, runtime.GOOS)
		entries = append(entries, buildEntry(fullPath, linfo, false))
	}

	sort.Slice(entries, func(i, j int) bool {
		if entries[i].IsDir != entries[j].IsDir {
			return entries[i].IsDir
		}
		li := strings.ToLower(entries[i].Name)
		lj := strings.ToLower(entries[j].Name)
		if li != lj {
			return li < lj
		}
		return entries[i].Name < entries[j].Name
	})

	total := len(entries)
	truncated := false
	if len(entries) > MaxListEntries {
		entries = entries[:MaxListEntries]
		truncated = true
	}

	return &ListResult{
		Platform:    Platform(),
		Home:        home,
		Drives:      AvailableDrives(),
		Path:        resolved,
		Parent:      ParentPathForOS(resolved, runtime.GOOS),
		Name:        BaseNameForOS(resolved, runtime.GOOS),
		Entries:     entries,
		Total:       total,
		HiddenCount: hiddenCount,
		Truncated:   truncated,
	}, nil
}

func statEntry(q Request) (*InfoResult, error) {
	resolved, home, err := ResolvePath(q.Path)
	if err != nil {
		return nil, err
	}
	linfo, err := os.Lstat(resolved)
	if errors.Is(err, fs.ErrNotExist) {
		name := BaseNameForOS(resolved, runtime.GOOS)
		kind, mimeType := detectKindAndMime(name, false, nil, false)
		return &InfoResult{
			Platform: Platform(),
			Home:     home,
			Drives:   AvailableDrives(),
			Entry: Entry{
				Name:     name,
				Path:     resolved,
				Dir:      ParentPathForOS(resolved, runtime.GOOS),
				NotFound: true,
				Kind:     kind,
				MimeType: mimeType,
			},
		}, nil
	}
	if err != nil {
		return nil, err
	}
	return &InfoResult{
		Platform: Platform(),
		Home:     home,
		Drives:   AvailableDrives(),
		Entry:    buildEntry(resolved, linfo, true),
	}, nil
}

func readEntry(q Request) (*ReadResult, error) {
	resolved, _, err := ResolvePath(q.Path)
	if err != nil {
		return nil, err
	}
	linfo, err := os.Lstat(resolved)
	if err != nil {
		return nil, err
	}
	entry := buildEntry(resolved, linfo, true)
	if entry.IsDir {
		return nil, errors.New("directory")
	}
	targetInfo := linfo
	if linfo.Mode()&os.ModeSymlink != 0 || (runtime.GOOS == "windows" && linfo.Mode()&os.ModeIrregular != 0) {
		if resolvedInfo, statErr := os.Stat(resolved); statErr == nil {
			targetInfo = resolvedInfo
		}
	}
	if !targetInfo.Mode().IsRegular() {
		entry.Kind = "binary"
		entry.MimeType = "application/octet-stream"
		entry.ReadOnly = true
		return &ReadResult{
			Entry:              entry,
			Kind:               "binary",
			MimeType:           "application/octet-stream",
			PreviewUnsupported: true,
		}, nil
	}

	// Chunked download mode: bounded range read without loading whole file into memory.
	if !q.Preview && q.Length > 0 {
		if q.Offset < 0 {
			return nil, errors.New("invalid")
		}
		chunkLen := min(q.Length, MaxChunkBytes)
		f, err := os.Open(resolved)
		if err != nil {
			return nil, err
		}
		defer f.Close()
		buf := make([]byte, chunkLen)
		n, readErr := f.ReadAt(buf, q.Offset)
		if readErr != nil && !errors.Is(readErr, io.EOF) {
			return nil, readErr
		}
		eof := errors.Is(readErr, io.EOF) || q.Offset+int64(n) >= entry.Size
		return &ReadResult{
			Entry:    entry,
			Kind:     entry.Kind,
			MimeType: entry.MimeType,
			Data64:   base64.StdEncoding.EncodeToString(buf[:n]),
			Offset:   q.Offset,
			Length:   n,
			EOF:      eof,
		}, nil
	}

	f, err := os.Open(resolved)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	sample := make([]byte, 4096)
	sampleN, sampleErr := f.ReadAt(sample, 0)
	if sampleErr != nil && !errors.Is(sampleErr, io.EOF) {
		return nil, sampleErr
	}
	kind, mimeType := detectKindAndMime(entry.Name, false, sample[:sampleN], true)
	entry.Kind = kind
	entry.MimeType = mimeType

	switch kind {
	case "image":
		if entry.Size > MaxImagePreviewBytes {
			return &ReadResult{
				Entry:      entry,
				Kind:       kind,
				MimeType:   mimeType,
				TooLarge:   true,
				LimitBytes: MaxImagePreviewBytes,
			}, nil
		}
		raw, err := io.ReadAll(io.LimitReader(f, MaxImagePreviewBytes+1))
		if err != nil {
			return nil, err
		}
		if int64(len(raw)) > MaxImagePreviewBytes {
			return &ReadResult{
				Entry:      entry,
				Kind:       kind,
				MimeType:   mimeType,
				TooLarge:   true,
				LimitBytes: MaxImagePreviewBytes,
			}, nil
		}
		return &ReadResult{
			Entry:    entry,
			Kind:     kind,
			MimeType: mimeType,
			Data64:   base64.StdEncoding.EncodeToString(raw),
		}, nil

	case "text", "markdown":
		if entry.Size > MaxTextPreviewBytes {
			return &ReadResult{
				Entry:      entry,
				Kind:       kind,
				MimeType:   mimeType,
				TooLarge:   true,
				LimitBytes: MaxTextPreviewBytes,
			}, nil
		}
		raw, err := io.ReadAll(io.LimitReader(f, MaxTextPreviewBytes+1))
		if err != nil {
			return nil, err
		}
		if int64(len(raw)) > MaxTextPreviewBytes {
			return &ReadResult{
				Entry:      entry,
				Kind:       kind,
				MimeType:   mimeType,
				TooLarge:   true,
				LimitBytes: MaxTextPreviewBytes,
			}, nil
		}
		if bytes.IndexByte(raw, 0) >= 0 || !utf8.Valid(raw) {
			entry.Kind = "binary"
			entry.MimeType = "application/octet-stream"
			return &ReadResult{
				Entry:              entry,
				Kind:               "binary",
				MimeType:           "application/octet-stream",
				PreviewUnsupported: true,
			}, nil
		}
		sum := sha256.Sum256(raw)
		return &ReadResult{
			Entry:    entry,
			Kind:     kind,
			MimeType: mimeType,
			Text:     string(raw),
			SHA256:   hex.EncodeToString(sum[:]),
			Editable: !entry.ReadOnly && linfo.Mode().IsRegular(),
		}, nil

	default:
		return &ReadResult{
			Entry:              entry,
			Kind:               kind,
			MimeType:           mimeType,
			PreviewUnsupported: true,
		}, nil
	}
}

func computeFileSHA256(fullPath string) (string, fs.FileInfo, error) {
	linfo, err := os.Lstat(fullPath)
	if errors.Is(err, fs.ErrNotExist) {
		return "absent", nil, nil
	}
	if err != nil {
		return "", nil, err
	}
	if linfo.IsDir() {
		return "", linfo, errors.New("directory")
	}
	if !linfo.Mode().IsRegular() {
		return "", linfo, errors.New("invalid")
	}
	f, err := os.Open(fullPath)
	if err != nil {
		return "", linfo, err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", linfo, err
	}
	return hex.EncodeToString(h.Sum(nil)), linfo, nil
}

func makeRecoveryPath(fullPath, requestedName string) (string, error) {
	dir := filepath.Dir(fullPath)
	if requestedName != "" {
		if err := ValidateSingleName(requestedName); err != nil {
			return "", err
		}
		candidate := filepath.Join(dir, requestedName)
		if _, err := os.Lstat(candidate); err == nil {
			return "", errors.New("exists")
		} else if !errors.Is(err, fs.ErrNotExist) {
			return "", err
		}
		return candidate, nil
	}
	base := recoverySuffixPattern.ReplaceAllString(filepath.Base(fullPath), "")
	ext := filepath.Ext(base)
	stem := strings.TrimSuffix(base, ext)
	if stem == "" {
		stem = base
		ext = ""
	}
	shortID := strings.ToLower(rand.Text())
	if len(shortID) > 8 {
		shortID = shortID[:8]
	}
	return filepath.Join(dir, fmt.Sprintf("%s.termove-recovery-%s%s", stem, shortID, ext)), nil
}

func replaceFileAtomic(tempPath, targetPath string, perm fs.FileMode) error {
	if runtime.GOOS != "windows" {
		_ = os.Chmod(tempPath, perm)
		return os.Rename(tempPath, targetPath)
	}
	if err := os.Rename(tempPath, targetPath); err == nil {
		return nil
	}
	backupPath := filepath.Join(filepath.Dir(targetPath), fmt.Sprintf(".termove-replace-%s.bak", strings.ToLower(rand.Text()[:10])))
	if err := os.Rename(targetPath, backupPath); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return os.Rename(tempPath, targetPath)
		}
		return err
	}
	if err := os.Rename(tempPath, targetPath); err != nil {
		_ = os.Rename(backupPath, targetPath)
		return err
	}
	_ = os.Remove(backupPath)
	return nil
}

func writeAtomicToTarget(targetPath string, content []byte, perm fs.FileMode, verifyBeforeRename func() error) error {
	dir := filepath.Dir(targetPath)
	tempPath := filepath.Join(dir, EditTempPrefix+strings.ToLower(rand.Text()[:12])+".tmp")
	f, err := os.OpenFile(tempPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(tempPath) }()

	_, writeErr := f.Write(content)
	closeErr := f.Close()
	if writeErr != nil {
		return writeErr
	}
	if closeErr != nil {
		return closeErr
	}
	if verifyBeforeRename != nil {
		if err := verifyBeforeRename(); err != nil {
			return err
		}
	}
	return replaceFileAtomic(tempPath, targetPath, perm)
}

func saveText(q Request) (*SaveResult, error) {
	if len(q.Text) > MaxTextPreviewBytes {
		return nil, errors.New("size")
	}
	if !utf8.ValidString(q.Text) || strings.IndexByte(q.Text, 0) >= 0 {
		return nil, errors.New("binary")
	}
	resolved, _, err := ResolvePath(q.Path)
	if err != nil {
		return nil, err
	}

	currentSHA, currentInfo, err := computeFileSHA256(resolved)
	if err != nil {
		return nil, err
	}

	contentBytes := []byte(q.Text)
	draftSum := sha256.Sum256(contentBytes)
	draftSHA := hex.EncodeToString(draftSum[:])

	if q.ConflictPolicy == "copy" {
		copyPath, copyErr := makeRecoveryPath(resolved, q.NewName)
		if copyErr != nil {
			return nil, copyErr
		}
		if err := writeAtomicToTarget(copyPath, contentBytes, 0600, func() error {
			if _, statErr := os.Lstat(copyPath); statErr == nil {
				return errors.New("exists")
			}
			return nil
		}); err != nil {
			return nil, err
		}
		copyInfo, err := os.Lstat(copyPath)
		if err != nil {
			return nil, err
		}
		entry := buildEntry(copyPath, copyInfo, true)
		return &SaveResult{
			Entry:     &entry,
			SHA256:    draftSHA,
			SavedCopy: true,
		}, nil
	}

	hasConflict := q.ConflictPolicy != "overwrite" && q.ExpectedSHA256 != "" && currentSHA != q.ExpectedSHA256
	if hasConflict {
		res := &SaveResult{
			Conflict:      true,
			CurrentSHA256: currentSHA,
		}
		if currentInfo != nil {
			res.CurrentSize = currentInfo.Size()
			res.CurrentModTime = currentInfo.ModTime().UnixMilli()
		}
		return res, nil
	}

	perm := fs.FileMode(0644)
	if currentInfo != nil {
		if currentInfo.Mode().Perm()&0222 == 0 || !isWritablePath(resolved, currentInfo) {
			return nil, fs.ErrPermission
		}
		perm = currentInfo.Mode().Perm()
	}

	var raceConflict *SaveResult
	writeErr := writeAtomicToTarget(resolved, contentBytes, perm, func() error {
		if q.ConflictPolicy == "overwrite" || q.ExpectedSHA256 == "" {
			return nil
		}
		latestSHA, latestInfo, checkErr := computeFileSHA256(resolved)
		if checkErr != nil {
			return checkErr
		}
		if latestSHA != q.ExpectedSHA256 {
			raceConflict = &SaveResult{
				Conflict:      true,
				CurrentSHA256: latestSHA,
			}
			if latestInfo != nil {
				raceConflict.CurrentSize = latestInfo.Size()
				raceConflict.CurrentModTime = latestInfo.ModTime().UnixMilli()
			}
			return errors.New("conflict")
		}
		return nil
	})
	if raceConflict != nil {
		return raceConflict, nil
	}
	if writeErr != nil {
		return nil, writeErr
	}

	updatedInfo, err := os.Lstat(resolved)
	if err != nil {
		return nil, err
	}
	entry := buildEntry(resolved, updatedInfo, true)
	return &SaveResult{
		Entry:  &entry,
		SHA256: draftSHA,
	}, nil
}

func resolveUploadDir(rawDir string) (string, error) {
	resolved, _, err := ResolvePath(rawDir)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(resolved)
	if err != nil {
		return "", err
	}
	if !info.IsDir() {
		return "", errors.New("notdir")
	}
	return resolved, nil
}

func uploadPartPath(dir, uploadID string) (string, error) {
	if !uuidPattern.MatchString(uploadID) {
		return "", errors.New("invalid")
	}
	return filepath.Join(dir, UploadPartPrefix+strings.ToLower(uploadID)+UploadPartSuffix), nil
}

func StagedUploadPartPath(rawDir, uploadID string) (string, error) {
	dir, err := resolveUploadDir(rawDir)
	if err != nil {
		return "", err
	}
	return uploadPartPath(dir, uploadID)
}

func uploadBegin(q Request) (*UploadResult, error) {
	dir, err := resolveUploadDir(q.Dir)
	if err != nil {
		return nil, err
	}
	if err := ValidateSingleName(q.Name); err != nil {
		return nil, err
	}

	finalName := q.Name
	if q.ConflictPolicy == "rename" {
		if q.NewName != "" {
			if err := ValidateSingleName(q.NewName); err != nil {
				return nil, err
			}
			finalName = q.NewName
		} else {
			finalName = SuggestNonCollidingName(q.Name, func(candidate string) bool {
				_, statErr := os.Lstat(filepath.Join(dir, candidate))
				return statErr == nil
			})
		}
	}

	targetPath := filepath.Join(dir, finalName)
	if existing, statErr := os.Lstat(targetPath); statErr == nil {
		if existing.IsDir() {
			return nil, errors.New("directory")
		}
		switch q.ConflictPolicy {
		case "skip":
			return &UploadResult{Skipped: true, Name: finalName}, nil
		case "overwrite":
			// Proceed to staging; existing file stays untouched until upload_commit.
		default:
			suggested := SuggestNonCollidingName(finalName, func(candidate string) bool {
				_, e := os.Lstat(filepath.Join(dir, candidate))
				return e == nil
			})
			return &UploadResult{
				Exists:          true,
				Name:            finalName,
				ExistingSize:    existing.Size(),
				ExistingModTime: existing.ModTime().UnixMilli(),
				SuggestedName:   suggested,
			}, nil
		}
	} else if !errors.Is(statErr, fs.ErrNotExist) {
		return nil, statErr
	}

	var initialBytes []byte
	if q.Data64 != "" {
		initialBytes, err = base64.StdEncoding.DecodeString(q.Data64)
		if err != nil || len(initialBytes) > MaxChunkBytes {
			return nil, errors.New("invalid")
		}
	}

	uploadID := uuid.NewString()
	partPath, err := uploadPartPath(dir, uploadID)
	if err != nil {
		return nil, err
	}
	f, err := os.OpenFile(partPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return nil, err
	}
	if len(initialBytes) > 0 {
		if _, writeErr := f.Write(initialBytes); writeErr != nil {
			_ = f.Close()
			_ = os.Remove(partPath)
			return nil, writeErr
		}
	}
	if closeErr := f.Close(); closeErr != nil {
		_ = os.Remove(partPath)
		return nil, closeErr
	}
	touchUploadLease(uploadID, partPath)

	return &UploadResult{
		UploadID: uploadID,
		Name:     finalName,
		Written:  int64(len(initialBytes)),
	}, nil
}

func uploadChunk(q Request) (*UploadResult, error) {
	dir, err := resolveUploadDir(q.Dir)
	if err != nil {
		return nil, err
	}
	partPath, err := uploadPartPath(dir, q.UploadID)
	if err != nil {
		return nil, err
	}
	if q.Offset < 0 {
		return nil, errors.New("invalid")
	}
	chunk, err := base64.StdEncoding.DecodeString(q.Data64)
	if err != nil || len(chunk) > MaxChunkBytes {
		return nil, errors.New("invalid")
	}

	unlock := lockUploadID(q.UploadID)
	defer unlock()
	touchUploadLease(q.UploadID, partPath)

	info, err := os.Lstat(partPath)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("invalid")
	}
	// Idempotent retry support if the exact chunk already landed before a transient network drop.
	if info.Size() == q.Offset+int64(len(chunk)) && len(chunk) > 0 {
		touchUploadLease(q.UploadID, partPath)
		return &UploadResult{
			UploadID: q.UploadID,
			Written:  info.Size(),
		}, nil
	}
	if info.Size() != q.Offset {
		return nil, errors.New("stale")
	}

	f, err := os.OpenFile(partPath, os.O_WRONLY|os.O_APPEND, 0600)
	if err != nil {
		return nil, err
	}
	_, writeErr := f.Write(chunk)
	closeErr := f.Close()
	if writeErr != nil {
		return nil, writeErr
	}
	if closeErr != nil {
		return nil, closeErr
	}
	touchUploadLease(q.UploadID, partPath)

	return &UploadResult{
		UploadID: q.UploadID,
		Written:  q.Offset + int64(len(chunk)),
	}, nil
}

func uploadCommit(q Request) (*UploadResult, error) {
	dir, err := resolveUploadDir(q.Dir)
	if err != nil {
		return nil, err
	}
	if err := ValidateSingleName(q.Name); err != nil {
		return nil, err
	}
	partPath, err := uploadPartPath(dir, q.UploadID)
	if err != nil {
		return nil, err
	}

	unlock := lockUploadID(q.UploadID)
	defer unlock()
	touchUploadLease(q.UploadID, partPath)

	partInfo, err := os.Lstat(partPath)
	if err != nil {
		return nil, err
	}
	if !partInfo.Mode().IsRegular() {
		return nil, errors.New("invalid")
	}
	if q.Size > 0 && partInfo.Size() != q.Size {
		return nil, errors.New("stale")
	}

	targetPath := filepath.Join(dir, q.Name)
	perm := fs.FileMode(0644)
	if existing, statErr := os.Lstat(targetPath); statErr == nil {
		if existing.IsDir() {
			return nil, errors.New("directory")
		}
		if q.ConflictPolicy != "overwrite" {
			suggested := SuggestNonCollidingName(q.Name, func(candidate string) bool {
				_, e := os.Lstat(filepath.Join(dir, candidate))
				return e == nil
			})
			touchUploadLease(q.UploadID, partPath)
			return &UploadResult{
				UploadID:        q.UploadID,
				Name:            q.Name,
				Exists:          true,
				ExistingSize:    existing.Size(),
				ExistingModTime: existing.ModTime().UnixMilli(),
				SuggestedName:   suggested,
			}, nil
		}
		perm = existing.Mode().Perm()
	} else if !errors.Is(statErr, fs.ErrNotExist) {
		return nil, statErr
	}

	clearUploadLease(q.UploadID)
	if err := replaceFileAtomic(partPath, targetPath, perm); err != nil {
		touchUploadLease(q.UploadID, partPath)
		return nil, err
	}
	deleteUploadLock(q.UploadID)
	finalInfo, err := os.Lstat(targetPath)
	if err != nil {
		return nil, err
	}
	entry := buildEntry(targetPath, finalInfo, true)
	return &UploadResult{
		Name:    q.Name,
		Written: finalInfo.Size(),
		Entry:   &entry,
	}, nil
}

func uploadCancel(q Request) (*UploadResult, error) {
	dir, err := resolveUploadDir(q.Dir)
	if err != nil {
		return nil, err
	}
	partPath, err := uploadPartPath(dir, q.UploadID)
	if err != nil {
		return nil, err
	}
	unlock := lockUploadID(q.UploadID)
	defer unlock()
	clearUploadLease(q.UploadID)
	deleteUploadLock(q.UploadID)
	if err := os.Remove(partPath); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	return &UploadResult{
		UploadID:  q.UploadID,
		Cancelled: true,
	}, nil
}

func createDir(q Request) (*Entry, error) {
	var targetPath string
	if q.Dir != "" && q.Name != "" {
		dir, err := resolveUploadDir(q.Dir)
		if err != nil {
			return nil, err
		}
		if err := ValidateSingleName(q.Name); err != nil {
			return nil, err
		}
		targetPath = filepath.Join(dir, q.Name)
	} else {
		resolved, _, err := ResolvePath(q.Path)
		if err != nil {
			return nil, err
		}
		targetPath = resolved
	}
	if _, err := os.Lstat(targetPath); err == nil {
		return nil, errors.New("exists")
	}
	if err := os.Mkdir(targetPath, 0755); err != nil {
		return nil, err
	}
	info, err := os.Lstat(targetPath)
	if err != nil {
		return nil, err
	}
	entry := buildEntry(targetPath, info, false)
	return &entry, nil
}

func createFile(q Request) (*Entry, error) {
	dir, err := resolveUploadDir(q.Dir)
	if err != nil {
		return nil, err
	}
	if err := ValidateSingleName(q.Name); err != nil {
		return nil, err
	}
	targetPath := filepath.Join(dir, q.Name)
	f, err := os.OpenFile(targetPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
	if err != nil {
		return nil, err
	}
	_ = f.Close()
	info, err := os.Lstat(targetPath)
	if err != nil {
		return nil, err
	}
	entry := buildEntry(targetPath, info, true)
	return &entry, nil
}

func renameEntry(q Request) (*Entry, error) {
	resolved, _, err := ResolvePath(q.Path)
	if err != nil {
		return nil, err
	}
	if err := ValidateSingleName(q.NewName); err != nil {
		return nil, err
	}
	srcInfo, err := os.Lstat(resolved)
	if err != nil {
		return nil, err
	}
	parent := ParentPathForOS(resolved, runtime.GOOS)
	if parent == "" {
		return nil, errors.New("invalid")
	}
	targetPath := filepath.Join(parent, q.NewName)
	if destInfo, statErr := os.Lstat(targetPath); statErr == nil {
		if !os.SameFile(srcInfo, destInfo) {
			return nil, errors.New("exists")
		}
	} else if !errors.Is(statErr, fs.ErrNotExist) {
		return nil, statErr
	}
	if err := os.Rename(resolved, targetPath); err != nil {
		return nil, err
	}
	info, err := os.Lstat(targetPath)
	if err != nil {
		return nil, err
	}
	entry := buildEntry(targetPath, info, true)
	return &entry, nil
}

func deleteEntry(q Request) (map[string]any, error) {
	if !q.Confirmed {
		return nil, errors.New("confirm")
	}
	resolved, _, err := ResolvePath(q.Path)
	if err != nil {
		return nil, err
	}
	if ParentPathForOS(resolved, runtime.GOOS) == "" {
		return nil, errors.New("denied")
	}
	info, err := os.Lstat(resolved)
	if err != nil {
		return nil, err
	}
	if info.IsDir() && info.Mode()&os.ModeSymlink == 0 && q.Recursive {
		if err := os.RemoveAll(resolved); err != nil {
			return nil, err
		}
	} else {
		if err := os.Remove(resolved); err != nil {
			return nil, err
		}
	}
	return map[string]any{"deleted": resolved}, nil
}
