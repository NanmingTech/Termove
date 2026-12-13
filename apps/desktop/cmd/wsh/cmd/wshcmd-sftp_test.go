// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"crypto/sha256"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/pkg/sftp"
)

type pipeReadWriteCloser struct {
	io.ReadCloser
	io.WriteCloser
}

func (p pipeReadWriteCloser) Close() error {
	_ = p.ReadCloser.Close()
	return p.WriteCloser.Close()
}

func newPipeSftpClient(t *testing.T, workDir string) *sftp.Client {
	t.Helper()
	clientReader, serverWriter := io.Pipe()
	serverReader, clientWriter := io.Pipe()

	server, err := sftp.NewServer(
		pipeReadWriteCloser{ReadCloser: serverReader, WriteCloser: serverWriter},
		sftp.WithServerWorkingDirectory(workDir),
	)
	if err != nil {
		t.Fatalf("new sftp server: %v", err)
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = server.Serve()
	}()

	client, err := sftp.NewClientPipe(clientReader, clientWriter)
	if err != nil {
		_ = clientReader.Close()
		_ = clientWriter.Close()
		_ = serverReader.Close()
		_ = serverWriter.Close()
		t.Fatalf("new sftp client: %v", err)
	}
	t.Cleanup(func() {
		_ = clientReader.Close()
		_ = clientWriter.Close()
		_ = serverReader.Close()
		_ = serverWriter.Close()
		_ = client.Close()
		_ = server.Close()
		<-done
	})
	return client
}

func TestConcurrentEditorSavePreservesBothEdits(t *testing.T) {
	dir := t.TempDir()
	seedPath := filepath.Join(dir, "shared.conf")
	initial := []byte("initial=true\n")
	if err := os.WriteFile(seedPath, initial, 0600); err != nil {
		t.Fatalf("write seed: %v", err)
	}
	expected := fmt.Sprintf("%x", sha256.Sum256(initial))

	clientA := newPipeSftpClient(t, dir)
	clientB := newPipeSftpClient(t, dir)

	homeA, err := clientA.Getwd()
	if err != nil {
		t.Fatalf("getwd A: %v", err)
	}
	homeB, err := clientB.Getwd()
	if err != nil {
		t.Fatalf("getwd B: %v", err)
	}

	wsA := &sftpWorkspace{client: clientA, home: homeA, staging: map[string]bool{}, modes: map[string]os.FileMode{}}
	wsB := &sftpWorkspace{client: clientB, home: homeB, staging: map[string]bool{}, modes: map[string]os.FileMode{}}

	type saveOutcome struct {
		savedPath string
		content   string
		err       error
	}

	start := make(chan struct{})
	var wg sync.WaitGroup
	outcomes := make([]saveOutcome, 2)

	runSave := func(idx int, ws *sftpWorkspace, body string) {
		defer wg.Done()
		<-start
		val, saveErr := ws.handle(sftpRequest{
			Op:       "save-editor",
			Path:     "shared.conf",
			Expected: expected,
			Data:     []byte(body),
		})
		if saveErr != nil {
			outcomes[idx] = saveOutcome{err: saveErr}
			return
		}
		outcomes[idx] = saveOutcome{savedPath: val.(string), content: body}
	}

	wg.Add(2)
	go runSave(0, wsA, "editor=one\n")
	go runSave(1, wsB, "editor=two\n")
	close(start)
	wg.Wait()

	for i, out := range outcomes {
		if out.err != nil {
			t.Fatalf("editor %d failed: %v", i, out.err)
		}
	}

	var primaryOutcome, recoveryOutcome *saveOutcome
	for i := range outcomes {
		if strings.Contains(outcomes[i].savedPath, ".termove-recovery-") {
			recoveryOutcome = &outcomes[i]
		} else {
			primaryOutcome = &outcomes[i]
		}
	}

	if primaryOutcome == nil || recoveryOutcome == nil {
		t.Fatalf("expected exactly one primary save and one recovery save, got %+v", outcomes)
	}

	diskPrimary, err := os.ReadFile(seedPath)
	if err != nil {
		t.Fatalf("read primary: %v", err)
	}
	if string(diskPrimary) != primaryOutcome.content {
		t.Fatalf("primary content mismatch: got %q, want %q", string(diskPrimary), primaryOutcome.content)
	}

	recoveryLocal := filepath.Join(dir, filepath.Base(recoveryOutcome.savedPath))
	diskRecovery, err := os.ReadFile(recoveryLocal)
	if err != nil {
		t.Fatalf("read recovery %s: %v", recoveryLocal, err)
	}
	if string(diskRecovery) != recoveryOutcome.content {
		t.Fatalf("recovery content mismatch: got %q, want %q", string(diskRecovery), recoveryOutcome.content)
	}
}

func TestEditorSavePreservesPreexistingLockNamedFiles(t *testing.T) {
	dir := t.TempDir()
	reportPath := filepath.Join(dir, "report.txt")
	initial := []byte("report=v1\n")
	if err := os.WriteFile(reportPath, initial, 0600); err != nil {
		t.Fatalf("write report: %v", err)
	}

	preexistingOldLock := filepath.Join(dir, ".report.txt.termove-save.lock")
	oldUserContent := []byte("user-owned-dotfile-older-than-two-minutes\n")
	if err := os.WriteFile(preexistingOldLock, oldUserContent, 0600); err != nil {
		t.Fatalf("write preexisting lock-named file: %v", err)
	}
	oldTime := time.Now().Add(-10 * time.Minute)
	if err := os.Chtimes(preexistingOldLock, oldTime, oldTime); err != nil {
		t.Fatalf("chtimes preexisting file: %v", err)
	}

	preexistingFreshLock := filepath.Join(dir, ".report.txt.termove-save-1.lock")
	freshUserContent := []byte("fresh-user-file\n")
	if err := os.WriteFile(preexistingFreshLock, freshUserContent, 0600); err != nil {
		t.Fatalf("write fresh preexisting file: %v", err)
	}

	client := newPipeSftpClient(t, dir)
	home, err := client.Getwd()
	if err != nil {
		t.Fatalf("getwd: %v", err)
	}
	ws := &sftpWorkspace{client: client, home: home, staging: map[string]bool{}, modes: map[string]os.FileMode{}}

	expected := fmt.Sprintf("%x", sha256.Sum256(initial))
	updated := []byte("report=v2\n")
	saved, err := ws.handle(sftpRequest{
		Op:       "save-editor",
		Path:     "report.txt",
		Expected: expected,
		Data:     updated,
	})
	if err != nil {
		t.Fatalf("save-editor failed: %v", err)
	}
	if strings.Contains(saved.(string), ".termove-recovery-") {
		t.Fatalf("expected in-place save, got recovery path %s", saved)
	}

	gotReport, err := os.ReadFile(reportPath)
	if err != nil || string(gotReport) != string(updated) {
		t.Fatalf("report content mismatch: got %q err=%v", gotReport, err)
	}
	gotOld, err := os.ReadFile(preexistingOldLock)
	if err != nil || string(gotOld) != string(oldUserContent) {
		t.Fatalf("preexisting old lock-named file was modified or deleted: got %q err=%v", gotOld, err)
	}
	gotFresh, err := os.ReadFile(preexistingFreshLock)
	if err != nil || string(gotFresh) != string(freshUserContent) {
		t.Fatalf("preexisting fresh lock-named file was modified or deleted: got %q err=%v", gotFresh, err)
	}
}

func TestStandardRenameAndHomePaths(t *testing.T) {
	dir := t.TempDir()
	w := &sftpWorkspace{client: newPipeSftpClient(t, dir), home: "/home/test"}
	if got, _ := w.resolve("~//file"); got != "/home/test/file" {
		t.Fatal(got)
	}
	if _, err := w.resolve("~//../file"); err == nil {
		t.Fatal("escaped")
	}
	if got := recoveryPath(recoveryPath("file")); strings.Count(got, ".termove-recovery-") != 1 {
		t.Fatal(got)
	}
	for j := 0; j < 6; j++ {
		for k, n := range []string{"file", "tmp"} {
			if err := os.WriteFile(filepath.Join(dir, n), []byte{byte(j + k)}, 0600); err != nil {
				t.Fatal(err)
			}
		}
		ok, err := w.replaceStandard("file", "tmp", fmt.Sprintf("%x", sha256.Sum256([]byte{byte(j)})))
		if !ok || err != nil {
			t.Fatal(ok, err)
		}
		if b, err := os.ReadFile(filepath.Join(dir, "file")); err != nil || len(b) != 1 || b[0] != byte(j+1) {
			t.Fatal(b, err)
		}
	}
}
