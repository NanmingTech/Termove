// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wshfs

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/relayconn"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/protocols/sessionhost/filework"
	"github.com/google/uuid"
	"github.com/pkg/sftp"
	"golang.org/x/crypto/ssh"
)

func startInProcessSftpServer(t *testing.T, rootDir string) *ssh.Client {
	t.Helper()
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generating ssh host key: %v", err)
	}
	signer, err := ssh.NewSignerFromKey(priv)
	if err != nil {
		t.Fatalf("creating ssh signer: %v", err)
	}
	serverCfg := &ssh.ServerConfig{NoClientAuth: true}
	serverCfg.AddHostKey(signer)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listening for ssh test server: %v", err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	go func() {
		for {
			rawConn, acceptErr := ln.Accept()
			if acceptErr != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				sshConn, chans, reqs, hsErr := ssh.NewServerConn(c, serverCfg)
				if hsErr != nil {
					return
				}
				defer sshConn.Close()
				go ssh.DiscardRequests(reqs)
				for newChan := range chans {
					if newChan.ChannelType() != "session" {
						_ = newChan.Reject(ssh.UnknownChannelType, "unsupported")
						continue
					}
					ch, requests, cErr := newChan.Accept()
					if cErr != nil {
						continue
					}
					go func(in <-chan *ssh.Request) {
						for req := range in {
							ok := req.Type == "subsystem" && len(req.Payload) >= 4 && string(req.Payload[4:]) == "sftp"
							_ = req.Reply(ok, nil)
							if ok {
								srv, sErr := sftp.NewServer(ch, sftp.WithServerWorkingDirectory(rootDir))
								if sErr == nil {
									_ = srv.Serve()
								}
								_ = ch.Close()
								return
							}
						}
					}(requests)
				}
			}(rawConn)
		}
	}()

	clientCfg := &ssh.ClientConfig{
		User:            "testuser",
		HostKeyCallback: ssh.InsecureIgnoreHostKey(),
	}
	client, err := ssh.Dial("tcp", ln.Addr().String(), clientCfg)
	if err != nil {
		t.Fatalf("dialing in-process ssh server: %v", err)
	}
	t.Cleanup(func() { _ = client.Close() })
	return client
}

func TestSftpWindowsPathResolution(t *testing.T) {
	sess := &sftpSession{
		host:         "winhost",
		isWindows:    true,
		leadingSlash: true,
		homeWire:     "/C:/Users/Alienware",
		homeDisplay:  "C:/Users/Alienware",
	}

	wire, disp, vroot, err := sess.resolvePath("~")
	if err != nil || vroot || disp != "C:/Users/Alienware" || wire != "/C:/Users/Alienware" {
		t.Fatalf("unexpected ~ resolution: wire=%q disp=%q vroot=%v err=%v", wire, disp, vroot, err)
	}

	wire, disp, vroot, err = sess.resolvePath(`D:\Projects\Termove`)
	if err != nil || vroot || disp != "D:/Projects/Termove" || wire != "/D:/Projects/Termove" {
		t.Fatalf("unexpected drive path resolution: wire=%q disp=%q vroot=%v err=%v", wire, disp, vroot, err)
	}

	_, disp, vroot, err = sess.resolvePath("/")
	if err != nil || !vroot || disp != "/" {
		t.Fatalf("expected virtual drive root for '/', got disp=%q vroot=%v err=%v", disp, vroot, err)
	}

	if parent := sess.parentDisplayPath("C:/Users/Alienware"); parent != "C:/Users" {
		t.Fatalf("expected parent C:/Users, got %q", parent)
	}
	if parent := sess.parentDisplayPath("C:/"); parent != "/" {
		t.Fatalf("expected parent of C:/ to be /, got %q", parent)
	}
}

func TestSftpSessionOperationsAndConflictSave(t *testing.T) {
	root := t.TempDir()
	initial := "line 1\nline 2\n"
	notePath := filepath.Join(root, "notes.md")
	if err := os.WriteFile(notePath, []byte(initial), 0644); err != nil {
		t.Fatalf("seeding notes.md: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, ".termove-upload-1234.part"), []byte("partial"), 0600); err != nil {
		t.Fatalf("seeding temp part: %v", err)
	}

	sshClient := startInProcessSftpServer(t, root)
	sess, err := makeSftpSession("testhost", sshClient)
	if err != nil {
		t.Fatalf("makeSftpSession failed: %v", err)
	}
	defer sess.client.Close()

	info, err := sess.stat("~")
	if err != nil || !info.IsDir {
		t.Fatalf("stat(~) failed: info=%+v err=%v", info, err)
	}

	var listed []*wshrpc.FileInfo
	for item := range sess.listEntriesStream(context.Background(), "~", nil) {
		if item.Error != nil {
			t.Fatalf("listEntriesStream error: %v", item.Error)
		}
		listed = append(listed, item.Response.FileInfo...)
	}
	if len(listed) != 1 || listed[0].Name != "notes.md" {
		t.Fatalf("expected internal .part file to be hidden and notes.md listed, got %+v", listed)
	}

	readRes, err := sess.readData("~/notes.md", nil)
	if err != nil {
		t.Fatalf("readData failed: %v", err)
	}
	raw, _ := base64.StdEncoding.DecodeString(readRes.Data64)
	if string(raw) != initial {
		t.Fatalf("expected %q, got %q", initial, string(raw))
	}

	// Range read
	rangeRes, err := sess.readData("~/notes.md", &wshrpc.FileDataAt{Offset: 7, Size: 6})
	if err != nil {
		t.Fatalf("range readData failed: %v", err)
	}
	rangeRaw, _ := base64.StdEncoding.DecodeString(rangeRes.Data64)
	if string(rangeRaw) != "line 2" {
		t.Fatalf("expected range 'line 2', got %q", string(rangeRaw))
	}

	// Conditional save with matching SHA-256
	sum := sha256.Sum256([]byte(initial))
	expectedHex := hex.EncodeToString(sum[:])
	updated := "line 1\nline 2 updated\n"
	err = sess.writeFile(wshrpc.FileData{
		Info: &wshrpc.FileInfo{
			Path: "~/notes.md",
			Opts: &wshrpc.FileOpts{
				Truncate:       true,
				ExpectedSHA256: expectedHex,
			},
		},
		Data64: base64.StdEncoding.EncodeToString([]byte(updated)),
	})
	if err != nil {
		t.Fatalf("conditional writeFile failed: %v", err)
	}

	// Simulate external concurrent edit and verify conflict detection
	if err := os.WriteFile(notePath, []byte("external concurrent change\n"), 0644); err != nil {
		t.Fatalf("external write: %v", err)
	}
	newSum := sha256.Sum256([]byte(updated))
	staleHex := hex.EncodeToString(newSum[:])
	conflictErr := sess.writeFile(wshrpc.FileData{
		Info: &wshrpc.FileInfo{
			Path: "~/notes.md",
			Opts: &wshrpc.FileOpts{
				Truncate:       true,
				ExpectedSHA256: staleHex,
			},
		},
		Data64: base64.StdEncoding.EncodeToString([]byte("my draft\n")),
	})
	if conflictErr == nil || !strings.Contains(conflictErr.Error(), "file changed since editing began") {
		t.Fatalf("expected conflict error, got %v", conflictErr)
	}

	// Mkdir, move with overwrite protection, and recursive delete
	if err := sess.mkdir("~/sub"); err != nil {
		t.Fatalf("mkdir failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "sub", "a.txt"), []byte("a"), 0644); err != nil {
		t.Fatalf("seed a.txt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "sub", "b.txt"), []byte("b"), 0644); err != nil {
		t.Fatalf("seed b.txt: %v", err)
	}
	if moveErr := sess.moveSameHost("~/sub/a.txt", "~/sub/b.txt", false, &wshrpc.FileCopyOpts{Overwrite: false}); moveErr == nil {
		t.Fatalf("expected move without overwrite to fail on existing target")
	}
	if moveErr := sess.moveSameHost("~/sub/a.txt", "~/sub/b.txt", false, &wshrpc.FileCopyOpts{Overwrite: true}); moveErr != nil {
		t.Fatalf("expected move with overwrite to succeed: %v", moveErr)
	}
	if delErr := sess.deletePath("~/sub", false); delErr == nil {
		t.Fatalf("expected non-recursive delete of non-empty dir to fail")
	}
	if delErr := sess.deletePath("~/sub", true); delErr != nil {
		t.Fatalf("recursive delete failed: %v", delErr)
	}
}

func TestRelayFsEndToEndAndRevocation(t *testing.T) {
	root := t.TempDir()
	seedFile := filepath.Join(root, "hello.txt")
	if err := os.WriteFile(seedFile, []byte("hello relay\n"), 0644); err != nil {
		t.Fatalf("seeding hello.txt: %v", err)
	}

	var activeToken atomic.Value
	activeToken.Store("valid-device-token-123")

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth := r.Header.Get("Authorization")
		expected := "Bearer " + activeToken.Load().(string)
		if auth != expected {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		if r.URL.Path != "/v1/files" {
			http.NotFound(w, r)
			return
		}
		body, _ := io.ReadAll(r.Body)
		var q filework.Request
		if err := json.Unmarshal(body, &q); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if !q.ReadOnly() && !q.Confirmed {
			http.Error(w, "write confirmation required", http.StatusConflict)
			return
		}
		resp := filework.Execute(r.Context(), q)
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(resp)
	}))
	defer srv.Close()

	const connName = "test-personal-relay"
	relayconn.SetTestRelayOverride(connName, srv.URL, "valid-device-token-123")
	defer relayconn.ClearTestRelayOverrides()

	ctx := context.Background()
	rootSlash := filepath.ToSlash(root)
	uriPrefix := "wsh://" + connName + "/"

	// Stat & list directory
	dirInfo, err := Stat(ctx, uriPrefix+rootSlash)
	if err != nil || !dirInfo.IsDir {
		t.Fatalf("relay Stat failed: info=%+v err=%v", dirInfo, err)
	}
	entries, err := ListEntries(ctx, uriPrefix+rootSlash, nil)
	if err != nil || len(entries) != 1 || entries[0].Name != "hello.txt" {
		t.Fatalf("relay ListEntries failed: entries=%+v err=%v", entries, err)
	}

	// Read & conditional save + conflict detection
	fileUri := uriPrefix + filepath.ToSlash(seedFile)
	readData, err := Read(ctx, wshrpc.FileData{Info: &wshrpc.FileInfo{Path: fileUri}})
	if err != nil {
		t.Fatalf("relay Read failed: %v", err)
	}
	raw, _ := base64.StdEncoding.DecodeString(readData.Data64)
	if string(raw) != "hello relay\n" {
		t.Fatalf("unexpected content %q", string(raw))
	}
	sum := sha256.Sum256(raw)
	err = PutFile(ctx, wshrpc.FileData{
		Info: &wshrpc.FileInfo{
			Path: fileUri,
			Opts: &wshrpc.FileOpts{ExpectedSHA256: hex.EncodeToString(sum[:])},
		},
		Data64: base64.StdEncoding.EncodeToString([]byte("edited over relay\n")),
	})
	if err != nil {
		t.Fatalf("relay conditional PutFile failed: %v", err)
	}
	// External modification triggers conflict
	if err := os.WriteFile(seedFile, []byte("host concurrent write\n"), 0644); err != nil {
		t.Fatalf("host write: %v", err)
	}
	staleSum := sha256.Sum256([]byte("edited over relay\n"))
	conflictErr := PutFile(ctx, wshrpc.FileData{
		Info: &wshrpc.FileInfo{
			Path: fileUri,
			Opts: &wshrpc.FileOpts{ExpectedSHA256: hex.EncodeToString(staleSum[:])},
		},
		Data64: base64.StdEncoding.EncodeToString([]byte("second edit\n")),
	})
	if conflictErr == nil || !strings.Contains(conflictErr.Error(), "file changed since editing began") {
		t.Fatalf("expected conflict on relay save, got %v", conflictErr)
	}

	// Staged multi-chunk upload (.part -> Append -> Move commit)
	partName := filework.UploadPartPrefix + strings.ToLower(uuid.NewString()) + filework.UploadPartSuffix
	partUri := uriPrefix + rootSlash + "/" + partName
	finalUri := uriPrefix + rootSlash + "/uploaded.bin"
	if err := PutFile(ctx, wshrpc.FileData{
		Info:   &wshrpc.FileInfo{Path: partUri},
		Data64: base64.StdEncoding.EncodeToString([]byte("chunk1-")),
	}); err != nil {
		t.Fatalf("staged PutFile chunk 1 failed: %v", err)
	}
	if err := Append(ctx, wshrpc.FileData{
		Info:   &wshrpc.FileInfo{Path: partUri},
		Data64: base64.StdEncoding.EncodeToString([]byte("chunk2")),
	}); err != nil {
		t.Fatalf("staged Append chunk 2 failed: %v", err)
	}
	if err := Move(ctx, wshrpc.CommandFileCopyData{
		SrcUri:  partUri,
		DestUri: finalUri,
		Opts:    &wshrpc.FileCopyOpts{Overwrite: false},
	}); err != nil {
		t.Fatalf("staged Move commit failed: %v", err)
	}
	uploadedBytes, err := os.ReadFile(filepath.Join(root, "uploaded.bin"))
	if err != nil || string(uploadedBytes) != "chunk1-chunk2" {
		t.Fatalf("expected committed upload 'chunk1-chunk2', got %q err=%v", string(uploadedBytes), err)
	}

	// Staged upload cancel removes server .part file immediately
	cancelPartName := filework.UploadPartPrefix + strings.ToLower(uuid.NewString()) + filework.UploadPartSuffix
	cancelPartUri := uriPrefix + rootSlash + "/" + cancelPartName
	if err := PutFile(ctx, wshrpc.FileData{
		Info:   &wshrpc.FileInfo{Path: cancelPartUri},
		Data64: base64.StdEncoding.EncodeToString([]byte("partial-cancelled")),
	}); err != nil {
		t.Fatalf("cancel staged PutFile failed: %v", err)
	}
	if err := Delete(ctx, wshrpc.CommandDeleteFileData{Path: cancelPartUri}); err != nil {
		t.Fatalf("cancel staged Delete failed: %v", err)
	}
	dirEntries, _ := os.ReadDir(root)
	for _, de := range dirEntries {
		if strings.HasSuffix(de.Name(), ".part") {
			t.Fatalf("unexpected leftover .part file after cancel: %s", de.Name())
		}
	}

	// Revoke device credential -> immediate 401 rejection and error status
	activeToken.Store("rotated-after-revoke")
	if _, err := ListEntries(ctx, uriPrefix+rootSlash, nil); err == nil || !strings.Contains(err.Error(), "401") {
		t.Fatalf("expected 401 rejection after credential revocation, got %v", err)
	}
	st, ok := relayconn.GetConnStatus(connName)
	if !ok || st.Status != relayconn.StatusError {
		t.Fatalf("expected relay connection status=error after 401, got %+v", st)
	}
}
