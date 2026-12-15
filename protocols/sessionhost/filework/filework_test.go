// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package filework

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWindowsPathsAndDrives(t *testing.T) {
	drives := DetectWindowsDrives(func(root string) bool {
		return root == `C:\` || root == `D:\`
	})
	if len(drives) != 2 || drives[0] != "C:" || drives[1] != "D:" {
		t.Fatalf("unexpected drives: %v", drives)
	}

	home := `C:\Users\Alienware`
	cases := []struct {
		raw  string
		want string
	}{
		{"", `C:\Users\Alienware`},
		{"~", `C:\Users\Alienware`},
		{"~/Desktop", `C:\Users\Alienware\Desktop`},
		{`~\Documents\proj`, `C:\Users\Alienware\Documents\proj`},
		{"c:", `C:\`},
		{"D:", `D:\`},
		{"/C:/Users/Alienware/Termove", `C:\Users\Alienware\Termove`},
		{"/d:/work/demo/../app", `D:\work\app`},
		{"sub/file.txt", `C:\Users\Alienware\sub\file.txt`},
	}
	for _, tc := range cases {
		got, err := ResolvePathForOS(tc.raw, home, "windows")
		if err != nil || got != tc.want {
			t.Errorf("ResolvePathForOS(%q) = (%q, %v), want %q", tc.raw, got, err, tc.want)
		}
	}

	if _, err := ResolvePathForOS("~/../../Windows", home, "windows"); err == nil {
		t.Error("expected traversal outside ~ to fail")
	}
	if p := ParentPathForOS(`C:\`, "windows"); p != "" {
		t.Errorf("expected empty parent at drive root, got %q", p)
	}
	if p := ParentPathForOS(`C:\Users`, "windows"); p != `C:\` {
		t.Errorf("expected C:\\ parent, got %q", p)
	}
	if p := ParentPathForOS(`C:\Users\Alienware`, "windows"); p != `C:\Users` {
		t.Errorf("expected C:\\Users parent, got %q", p)
	}
}

func TestListPreviewChunkedDownloadAndHiddenToggle(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	if err := os.Mkdir(filepath.Join(root, "src"), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, ".env"), []byte("SECRET=1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "README.md"), []byte("# Hello Termove\n\nCross-device files.\n"), 0644); err != nil {
		t.Fatal(err)
	}
	pngBytes := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0x00, 0x00, 0x00, 0x0d}
	if err := os.WriteFile(filepath.Join(root, "shot.png"), pngBytes, 0644); err != nil {
		t.Fatal(err)
	}
	pdfBytes := []byte("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
	if err := os.WriteFile(filepath.Join(root, "report.pdf"), pdfBytes, 0644); err != nil {
		t.Fatal(err)
	}
	// Internal staging temp files must not leak into user directory listings.
	if err := os.WriteFile(filepath.Join(root, UploadPartPrefix+"00000000-0000-0000-0000-000000000001"+UploadPartSuffix), []byte("partial"), 0600); err != nil {
		t.Fatal(err)
	}

	resp := Execute(ctx, Request{Op: "list", Path: root, ShowHidden: false})
	if resp.Error != "" {
		t.Fatalf("list failed: %s", resp.Error)
	}
	list := resp.Data.(*ListResult)
	if list.HiddenCount != 1 || len(list.Entries) != 4 {
		t.Fatalf("expected 4 visible entries and 1 hidden, got %d visible / %d hidden", len(list.Entries), list.HiddenCount)
	}
	if !list.Entries[0].IsDir || list.Entries[0].Name != "src" {
		t.Fatalf("expected directory sorted first, got %+v", list.Entries[0])
	}

	respHidden := Execute(ctx, Request{Op: "list", Path: root, ShowHidden: true})
	listHidden := respHidden.Data.(*ListResult)
	if len(listHidden.Entries) != 5 {
		t.Fatalf("expected 5 entries with hidden enabled, got %d", len(listHidden.Entries))
	}

	// Markdown preview
	mdResp := Execute(ctx, Request{Op: "read", Path: filepath.Join(root, "README.md"), Preview: true})
	if mdResp.Error != "" {
		t.Fatalf("read markdown failed: %s", mdResp.Error)
	}
	mdRead := mdResp.Data.(*ReadResult)
	if mdRead.Kind != "markdown" || !mdRead.Editable || !strings.Contains(mdRead.Text, "Hello Termove") || len(mdRead.SHA256) != 64 {
		t.Fatalf("unexpected markdown preview: %+v", mdRead)
	}

	// Image preview
	imgResp := Execute(ctx, Request{Op: "read", Path: filepath.Join(root, "shot.png"), Preview: true})
	imgRead := imgResp.Data.(*ReadResult)
	decodedImg, _ := base64.StdEncoding.DecodeString(imgRead.Data64)
	if imgRead.Kind != "image" || !bytes.Equal(decodedImg, pngBytes) {
		t.Fatalf("unexpected image preview: %+v", imgRead)
	}

	// PDF / binary metadata without forcing inline text decode
	pdfResp := Execute(ctx, Request{Op: "read", Path: filepath.Join(root, "report.pdf"), Preview: true})
	pdfRead := pdfResp.Data.(*ReadResult)
	if pdfRead.Kind != "pdf" || !pdfRead.PreviewUnsupported || pdfRead.Entry.Size != int64(len(pdfBytes)) {
		t.Fatalf("unexpected pdf preview metadata: %+v", pdfRead)
	}

	// Oversized text file must not load entire payload into preview Text
	largePath := filepath.Join(root, "huge.log")
	largePayload := bytes.Repeat([]byte("0123456789abcdef"), (MaxTextPreviewBytes/16)+64)
	if err := os.WriteFile(largePath, largePayload, 0644); err != nil {
		t.Fatal(err)
	}
	largeResp := Execute(ctx, Request{Op: "read", Path: largePath, Preview: true})
	largeRead := largeResp.Data.(*ReadResult)
	if !largeRead.TooLarge || largeRead.Text != "" {
		t.Fatalf("expected TooLarge guard for oversized preview, got %+v", largeRead)
	}

	// Chunked download reconstructs exact bytes
	var downloaded bytes.Buffer
	for offset := int64(0); ; {
		chunkResp := Execute(ctx, Request{Op: "read", Path: largePath, Offset: offset, Length: 128 * 1024})
		if chunkResp.Error != "" {
			t.Fatalf("chunk read failed: %s", chunkResp.Error)
		}
		cr := chunkResp.Data.(*ReadResult)
		chunkBytes, err := base64.StdEncoding.DecodeString(cr.Data64)
		if err != nil {
			t.Fatal(err)
		}
		downloaded.Write(chunkBytes)
		offset += int64(len(chunkBytes))
		if cr.EOF {
			break
		}
	}
	if !bytes.Equal(downloaded.Bytes(), largePayload) {
		t.Fatalf("chunked download mismatch: got %d bytes, want %d", downloaded.Len(), len(largePayload))
	}
}

func TestSaveConflictProtectionRecoveryCopyAndOverwrite(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	file := filepath.Join(root, "notes.txt")
	initial := "line 1\n"
	if err := os.WriteFile(file, []byte(initial), 0644); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256([]byte(initial))
	initialSHA := hex.EncodeToString(sum[:])

	// Normal save succeeds when baseline matches
	updated := "line 1\nline 2\n"
	res1 := Execute(ctx, Request{Op: "save", Path: file, Text: updated, ExpectedSHA256: initialSHA})
	if res1.Error != "" {
		t.Fatalf("clean save failed: %s", res1.Error)
	}
	sr1 := res1.Data.(*SaveResult)
	if sr1.Conflict || sr1.SHA256 == "" {
		t.Fatalf("unexpected clean save result: %+v", sr1)
	}

	// Simulate external concurrent edit by terminal AI on host
	external := "external AI edit\n"
	if err := os.WriteFile(file, []byte(external), 0644); err != nil {
		t.Fatal(err)
	}

	// Saving with stale SHA256 must detect conflict and NEVER overwrite external edit
	resConflict := Execute(ctx, Request{Op: "save", Path: file, Text: "my mobile draft\n", ExpectedSHA256: sr1.SHA256})
	if resConflict.Error != "" {
		t.Fatalf("conflict check returned error instead of structured conflict: %s", resConflict.Error)
	}
	srConflict := resConflict.Data.(*SaveResult)
	if !srConflict.Conflict {
		t.Fatalf("expected conflict=true, got %+v", srConflict)
	}
	diskAfterConflict, _ := os.ReadFile(file)
	if string(diskAfterConflict) != external {
		t.Fatalf("external file was silently overwritten: %q", string(diskAfterConflict))
	}

	// User chooses "Save recovery copy"
	resCopy := Execute(ctx, Request{Op: "save", Path: file, Text: "my mobile draft\n", ExpectedSHA256: sr1.SHA256, ConflictPolicy: "copy"})
	if resCopy.Error != "" {
		t.Fatalf("recovery copy save failed: %s", resCopy.Error)
	}
	srCopy := resCopy.Data.(*SaveResult)
	if !srCopy.SavedCopy || srCopy.Entry == nil || !strings.Contains(srCopy.Entry.Name, ".termove-recovery-") {
		t.Fatalf("unexpected recovery copy result: %+v", srCopy)
	}
	copyBytes, _ := os.ReadFile(srCopy.Entry.Path)
	if string(copyBytes) != "my mobile draft\n" {
		t.Fatalf("unexpected recovery copy content: %q", string(copyBytes))
	}
	diskStillExternal, _ := os.ReadFile(file)
	if string(diskStillExternal) != external {
		t.Fatalf("original file should still hold external content: %q", string(diskStillExternal))
	}

	// User explicitly confirms overwrite
	resOverwrite := Execute(ctx, Request{Op: "save", Path: file, Text: "confirmed override\n", ExpectedSHA256: sr1.SHA256, ConflictPolicy: "overwrite"})
	if resOverwrite.Error != "" {
		t.Fatalf("confirmed overwrite failed: %s", resOverwrite.Error)
	}
	diskFinal, _ := os.ReadFile(file)
	if string(diskFinal) != "confirmed override\n" {
		t.Fatalf("overwrite did not update original file: %q", string(diskFinal))
	}
}

func TestChunkedUploadDuplicateProtectionAndCancelCleanup(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	existingPath := filepath.Join(root, "error.png")
	if err := os.WriteFile(existingPath, []byte("original-image"), 0644); err != nil {
		t.Fatal(err)
	}

	// Default upload_begin on duplicate filename must NOT overwrite; returns Exists + SuggestedName
	askResp := Execute(ctx, Request{Op: "upload_begin", Dir: root, Name: "error.png", Size: 10})
	if askResp.Error != "" {
		t.Fatalf("upload_begin ask failed: %s", askResp.Error)
	}
	askRes := askResp.Data.(*UploadResult)
	if !askRes.Exists || askRes.SuggestedName != "error (1).png" {
		t.Fatalf("expected duplicate prompt with error (1).png, got %+v", askRes)
	}

	// Skip keeps original intact
	skipResp := Execute(ctx, Request{Op: "upload_begin", Dir: root, Name: "error.png", ConflictPolicy: "skip"})
	if !skipResp.Data.(*UploadResult).Skipped {
		t.Fatalf("expected skipped=true")
	}

	// Rename uploads cleanly under new name while keeping original untouched
	chunk1 := []byte("hello-chunk-1-")
	chunk2 := []byte("hello-chunk-2")
	beginResp := Execute(ctx, Request{
		Op:             "upload_begin",
		Dir:            root,
		Name:           "error.png",
		ConflictPolicy: "rename",
		Data64:         base64.StdEncoding.EncodeToString(chunk1),
	})
	if beginResp.Error != "" {
		t.Fatalf("upload_begin rename failed: %s", beginResp.Error)
	}
	beginRes := beginResp.Data.(*UploadResult)
	if beginRes.Name != "error (1).png" || beginRes.UploadID == "" {
		t.Fatalf("unexpected upload_begin rename result: %+v", beginRes)
	}
	chunkResp := Execute(ctx, Request{
		Op:       "upload_chunk",
		Dir:      root,
		UploadID: beginRes.UploadID,
		Offset:   int64(len(chunk1)),
		Data64:   base64.StdEncoding.EncodeToString(chunk2),
	})
	if chunkResp.Error != "" {
		t.Fatalf("upload_chunk failed: %s", chunkResp.Error)
	}
	commitResp := Execute(ctx, Request{
		Op:       "upload_commit",
		Dir:      root,
		UploadID: beginRes.UploadID,
		Name:     beginRes.Name,
		Size:     int64(len(chunk1) + len(chunk2)),
	})
	if commitResp.Error != "" {
		t.Fatalf("upload_commit failed: %s", commitResp.Error)
	}
	renamedBytes, err := os.ReadFile(filepath.Join(root, "error (1).png"))
	if err != nil || string(renamedBytes) != "hello-chunk-1-hello-chunk-2" {
		t.Fatalf("renamed upload content mismatch: %q (%v)", string(renamedBytes), err)
	}
	origBytes, _ := os.ReadFile(existingPath)
	if string(origBytes) != "original-image" {
		t.Fatalf("original file was altered: %q", string(origBytes))
	}

	// Cancelled mid-transfer upload leaves zero .part files on disk
	cancelBegin := Execute(ctx, Request{
		Op:     "upload_begin",
		Dir:    root,
		Name:   "big.bin",
		Data64: base64.StdEncoding.EncodeToString([]byte("partial-bytes")),
	}).Data.(*UploadResult)
	cancelResp := Execute(ctx, Request{
		Op:       "upload_cancel",
		Dir:      root,
		UploadID: cancelBegin.UploadID,
	})
	if cancelResp.Error != "" || !cancelResp.Data.(*UploadResult).Cancelled {
		t.Fatalf("upload_cancel failed: %+v", cancelResp)
	}
	entries, _ := os.ReadDir(root)
	for _, entry := range entries {
		if strings.Contains(entry.Name(), UploadPartPrefix) || entry.Name() == "big.bin" {
			t.Fatalf("dirty temp file remained after cancel: %s", entry.Name())
		}
	}

	// Abandoned upload without upload_cancel is automatically reaped once its lease expires
	prevLeaseAge := AbandonedUploadLeaseAge
	AbandonedUploadLeaseAge = 120 * time.Millisecond
	defer func() { AbandonedUploadLeaseAge = prevLeaseAge }()

	abandonedBegin := Execute(ctx, Request{
		Op:     "upload_begin",
		Dir:    root,
		Name:   "abandoned.bin",
		Data64: base64.StdEncoding.EncodeToString([]byte("orphan-bytes")),
	}).Data.(*UploadResult)
	abandonedPart, err := StagedUploadPartPath(root, abandonedBegin.UploadID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(abandonedPart); err != nil {
		t.Fatalf("expected staged part file to exist initially: %v", err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if _, err := os.Stat(abandonedPart); os.IsNotExist(err) {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	if _, err := os.Stat(abandonedPart); !os.IsNotExist(err) {
		t.Fatalf("expected abandoned upload part %s to be automatically reaped", abandonedPart)
	}
}
