// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wshfs

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/panichandler"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/conncontroller"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/connparse"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/relayconn"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/util/fileutil"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshrpc"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/wshutil"
	"github.com/NanmingTech/Termove/protocols/sessionhost/filework"
	"github.com/pkg/sftp"
	"golang.org/x/crypto/ssh"
)

const sftpDriveCacheTTL = 20 * time.Second

type sftpSession struct {
	mu            sync.Mutex
	host          string
	sshClient     *ssh.Client
	client        *sftp.Client
	isWindows     bool
	leadingSlash  bool
	homeWire      string
	homeDisplay   string
	cachedDrives  []string
	drivesProbed  time.Time
	writeMutex    sync.Mutex
}

var sftpPoolMu sync.Mutex
var sftpPool = make(map[string]*sftpSession)

func isWindowsSftpPath(p string) bool {
	if len(p) >= 3 && p[0] == '/' && filework.IsWindowsDriveLetter(p[1]) && p[2] == ':' {
		return len(p) == 3 || p[3] == '/' || p[3] == '\\'
	}
	if len(p) >= 2 && filework.IsWindowsDriveLetter(p[0]) && p[1] == ':' {
		return len(p) == 2 || p[2] == '/' || p[2] == '\\'
	}
	return false
}

func normalizeWindowsDisplayPath(raw string) string {
	s := strings.ReplaceAll(strings.TrimSpace(raw), `\`, "/")
	if len(s) >= 3 && s[0] == '/' && filework.IsWindowsDriveLetter(s[1]) && s[2] == ':' {
		s = s[1:]
	}
	if len(s) >= 2 && filework.IsWindowsDriveLetter(s[0]) && s[1] == ':' {
		drive := strings.ToUpper(s[:1]) + ":"
		rest := path.Clean("/" + s[2:])
		if rest == "/" {
			return drive + "/"
		}
		return drive + rest
	}
	return path.Clean(s)
}

func makeSftpSession(host string, sshClient *ssh.Client) (*sftpSession, error) {
	client, err := sftp.NewClient(sshClient)
	if err != nil {
		return nil, fmt.Errorf("opening SFTP subsystem on %s: %w", host, err)
	}
	wd, err := client.Getwd()
	if err != nil {
		_ = client.Close()
		return nil, fmt.Errorf("getting SFTP home directory on %s: %w", host, err)
	}
	win := isWindowsSftpPath(wd)
	leading := strings.HasPrefix(wd, "/")
	homeDisp := wd
	if win {
		homeDisp = normalizeWindowsDisplayPath(wd)
	} else {
		homeDisp = path.Clean(wd)
	}
	return &sftpSession{
		host:         host,
		sshClient:    sshClient,
		client:       client,
		isWindows:    win,
		leadingSlash: leading,
		homeWire:     wd,
		homeDisplay:  homeDisp,
	}, nil
}

func getDirectSftpSession(ctx context.Context, host string) (*sftpSession, bool, error) {
	if conncontroller.IsLocalConnName(host) || conncontroller.IsWslConnName(host) {
		return nil, false, nil
	}
	if _, isRelay := relayconn.IsRelayConn(host); isRelay {
		return nil, false, nil
	}
	if err := conncontroller.EnsureConnection(ctx, host); err != nil {
		return nil, true, err
	}
	opts, err := remote.ParseOpts(host)
	if err != nil {
		return nil, true, err
	}
	sshConn := conncontroller.MaybeGetConn(opts)
	if sshConn == nil {
		return nil, true, fmt.Errorf("SSH connection %q not initialized", host)
	}
	if sshConn.WshEnabled.Load() {
		return nil, false, nil
	}
	sshClient := sshConn.GetClient()
	if sshClient == nil {
		return nil, true, fmt.Errorf("SSH client %q is disconnected", host)
	}

	sftpPoolMu.Lock()
	existing := sftpPool[host]
	if existing != nil && existing.sshClient == sshClient && existing.client != nil {
		sftpPoolMu.Unlock()
		if _, statErr := existing.client.Getwd(); statErr == nil {
			return existing, true, nil
		}
		sftpPoolMu.Lock()
		if sftpPool[host] == existing {
			_ = existing.client.Close()
			delete(sftpPool, host)
		}
	}
	sftpPoolMu.Unlock()

	created, err := makeSftpSession(host, sshClient)
	if err != nil {
		return nil, true, err
	}
	sftpPoolMu.Lock()
	if prev := sftpPool[host]; prev != nil && prev != created {
		_ = prev.client.Close()
	}
	sftpPool[host] = created
	sftpPoolMu.Unlock()
	return created, true, nil
}

func (s *sftpSession) toWirePath(displayPath string) string {
	if !s.isWindows {
		return path.Clean(displayPath)
	}
	disp := normalizeWindowsDisplayPath(displayPath)
	if s.leadingSlash {
		return "/" + disp
	}
	return disp
}

func (s *sftpSession) resolvePath(raw string) (wirePath string, displayPath string, isVirtualRoot bool, err error) {
	if strings.IndexByte(raw, 0) >= 0 {
		return "", "", false, fmt.Errorf("invalid path")
	}
	trimmed := strings.TrimSpace(raw)
	if !s.isWindows {
		if trimmed == "" || trimmed == "~" {
			return s.homeDisplay, s.homeDisplay, false, nil
		}
		if strings.HasPrefix(trimmed, "~/") {
			rel := path.Clean(strings.TrimLeft(trimmed[2:], "/"))
			if rel == "." {
				return s.homeDisplay, s.homeDisplay, false, nil
			}
			if rel == ".." || strings.HasPrefix(rel, "../") {
				return "", "", false, fmt.Errorf("path outside home")
			}
			joined := path.Join(s.homeDisplay, rel)
			return joined, joined, false, nil
		}
		if !strings.HasPrefix(trimmed, "/") {
			joined := path.Clean(path.Join(s.homeDisplay, trimmed))
			return joined, joined, false, nil
		}
		cleaned := path.Clean(trimmed)
		return cleaned, cleaned, false, nil
	}

	// Windows SFTP resolution
	normalized := strings.ReplaceAll(trimmed, `\`, "/")
	if normalized == "" || normalized == "~" {
		return s.toWirePath(s.homeDisplay), s.homeDisplay, false, nil
	}
	if normalized == "/" {
		return "", "/", true, nil
	}
	if strings.HasPrefix(normalized, "~/") {
		rel := path.Clean(strings.TrimLeft(normalized[2:], "/"))
		if rel == "." {
			return s.toWirePath(s.homeDisplay), s.homeDisplay, false, nil
		}
		if rel == ".." || strings.HasPrefix(rel, "../") {
			return "", "", false, fmt.Errorf("path outside home")
		}
		disp := normalizeWindowsDisplayPath(s.homeDisplay + "/" + rel)
		return s.toWirePath(disp), disp, false, nil
	}
	if len(normalized) >= 3 && normalized[0] == '/' && filework.IsWindowsDriveLetter(normalized[1]) && normalized[2] == ':' {
		normalized = normalized[1:]
	}
	if len(normalized) >= 2 && filework.IsWindowsDriveLetter(normalized[0]) && normalized[1] == ':' {
		disp := normalizeWindowsDisplayPath(normalized)
		return s.toWirePath(disp), disp, false, nil
	}
	if strings.HasPrefix(normalized, "./") {
		normalized = strings.TrimPrefix(normalized, "./")
	}
	disp := normalizeWindowsDisplayPath(s.homeDisplay + "/" + normalized)
	return s.toWirePath(disp), disp, false, nil
}

func (s *sftpSession) parentDisplayPath(displayPath string) string {
	if !s.isWindows {
		cleaned := path.Clean(displayPath)
		if cleaned == "/" {
			return "/"
		}
		return path.Dir(cleaned)
	}
	if displayPath == "/" {
		return "/"
	}
	disp := normalizeWindowsDisplayPath(displayPath)
	if len(disp) == 3 && filework.IsWindowsDriveLetter(disp[0]) && disp[1] == ':' && disp[2] == '/' {
		return "/"
	}
	idx := strings.LastIndex(strings.TrimSuffix(disp, "/"), "/")
	if idx <= 2 {
		return disp[:3]
	}
	return disp[:idx]
}

func (s *sftpSession) baseDisplayName(displayPath string) string {
	if !s.isWindows {
		cleaned := path.Clean(displayPath)
		if cleaned == "/" {
			return "/"
		}
		return path.Base(cleaned)
	}
	if displayPath == "/" {
		return "/"
	}
	disp := normalizeWindowsDisplayPath(displayPath)
	if len(disp) == 3 && filework.IsWindowsDriveLetter(disp[0]) && disp[1] == ':' && disp[2] == '/' {
		return disp[:2]
	}
	return path.Base(disp)
}

func (s *sftpSession) joinDisplayPath(dirDisplay, name string) string {
	if dirDisplay == "/" {
		if s.isWindows && len(name) >= 2 && filework.IsWindowsDriveLetter(name[0]) && name[1] == ':' {
			return normalizeWindowsDisplayPath(name)
		}
		return "/" + strings.TrimLeft(name, "/")
	}
	if strings.HasSuffix(dirDisplay, "/") {
		return dirDisplay + name
	}
	return dirDisplay + "/" + name
}

func (s *sftpSession) availableDrives() []string {
	if !s.isWindows {
		return nil
	}
	s.mu.Lock()
	if len(s.cachedDrives) > 0 && time.Since(s.drivesProbed) < sftpDriveCacheTTL {
		copied := append([]string(nil), s.cachedDrives...)
		s.mu.Unlock()
		return copied
	}
	s.mu.Unlock()

	var drives []string
	for letter := 'A'; letter <= 'Z'; letter++ {
		drv := string(letter) + ":"
		wire := s.toWirePath(drv + "/")
		if info, err := s.client.Stat(wire); err == nil && info.IsDir() {
			drives = append(drives, drv)
		}
	}
	if len(drives) == 0 && len(s.homeDisplay) >= 2 && filework.IsWindowsDriveLetter(s.homeDisplay[0]) {
		drives = []string{strings.ToUpper(s.homeDisplay[:1]) + ":"}
	}

	s.mu.Lock()
	s.cachedDrives = drives
	s.drivesProbed = time.Now()
	s.mu.Unlock()
	return append([]string(nil), drives...)
}

func (s *sftpSession) platformString() string {
	if s.isWindows {
		return "windows"
	}
	return "posix"
}

func (s *sftpSession) makeFileInfo(wirePath, displayPath string, linfo fs.FileInfo, extended bool) *wshrpc.FileInfo {
	targetInfo := linfo
	isSymlink := linfo.Mode()&os.ModeSymlink != 0
	if isSymlink {
		if resolved, err := s.client.Stat(wirePath); err == nil {
			targetInfo = resolved
		}
	}
	isDir := targetInfo.IsDir()
	mimeType := "directory"
	if !isDir {
		mimeType = fileutil.DetectMimeType(displayPath, targetInfo, false)
		if mimeType == "" && extended && targetInfo.Size() > 0 {
			if f, err := s.client.Open(wirePath); err == nil {
				buf := make([]byte, 512)
				n, _ := io.ReadAtLeast(f, buf, 512)
				_ = f.Close()
				if n > 0 {
					detected := http.DetectContentType(buf[:n])
					if detected != "application/octet-stream" {
						mimeType = detected
					}
				}
			}
		}
	}
	size := targetInfo.Size()
	if isDir {
		size = -1
	}
	rtn := &wshrpc.FileInfo{
		Path:           displayPath,
		Dir:            s.parentDisplayPath(displayPath),
		Name:           s.baseDisplayName(displayPath),
		Size:           size,
		Mode:           targetInfo.Mode(),
		ModeStr:        targetInfo.Mode().String(),
		ModTime:        targetInfo.ModTime().UnixMilli(),
		IsDir:          isDir,
		Symlink:        isSymlink,
		MimeType:       mimeType,
		SupportsMkdir:  true,
		RemotePlatform: s.platformString(),
		HomeDir:        s.homeDisplay,
	}
	if extended && isDir {
		rtn.Drives = s.availableDrives()
	}
	return rtn
}

func (s *sftpSession) stat(rawPath string) (*wshrpc.FileInfo, error) {
	wirePath, displayPath, isVirtualRoot, err := s.resolvePath(rawPath)
	if err != nil {
		return nil, err
	}
	if isVirtualRoot {
		return &wshrpc.FileInfo{
			Path:           "/",
			Dir:            "/",
			Name:           "/",
			Size:           -1,
			Mode:           DirMode,
			ModeStr:        DirMode.String(),
			ModTime:        time.Now().UnixMilli(),
			IsDir:          true,
			MimeType:       "directory",
			SupportsMkdir:  false,
			Drives:         s.availableDrives(),
			RemotePlatform: s.platformString(),
			HomeDir:        s.homeDisplay,
		}, nil
	}
	linfo, err := s.client.Lstat(wirePath)
	if errors.Is(err, fs.ErrNotExist) || os.IsNotExist(err) {
		return &wshrpc.FileInfo{
			Path:           displayPath,
			Dir:            s.parentDisplayPath(displayPath),
			Name:           s.baseDisplayName(displayPath),
			NotFound:       true,
			SupportsMkdir:  true,
			RemotePlatform: s.platformString(),
			HomeDir:        s.homeDisplay,
		}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("cannot stat %q: %w", displayPath, err)
	}
	return s.makeFileInfo(wirePath, displayPath, linfo, true), nil
}

func (s *sftpSession) listEntriesStream(ctx context.Context, rawPath string, opts *wshrpc.FileListOpts) <-chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData] {
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData], 16)
	go func() {
		defer func() {
			panichandler.PanicHandler("sftpSession:listEntriesStream", recover())
		}()
		defer close(ch)

		wirePath, displayPath, isVirtualRoot, err := s.resolvePath(rawPath)
		if err != nil {
			ch <- wshutil.RespErr[wshrpc.CommandRemoteListEntriesRtnData](err)
			return
		}
		if isVirtualRoot {
			drives := s.availableDrives()
			entries := make([]*wshrpc.FileInfo, 0, len(drives))
			nowMs := time.Now().UnixMilli()
			for _, drv := range drives {
				drvDisp := drv + "/"
				entries = append(entries, &wshrpc.FileInfo{
					Path:           drvDisp,
					Dir:            "/",
					Name:           drv,
					Size:           -1,
					Mode:           DirMode,
					ModeStr:        DirMode.String(),
					ModTime:        nowMs,
					IsDir:          true,
					MimeType:       "directory",
					SupportsMkdir:  true,
					RemotePlatform: s.platformString(),
					HomeDir:        s.homeDisplay,
				})
			}
			ch <- wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData]{
				Response: wshrpc.CommandRemoteListEntriesRtnData{FileInfo: entries},
			}
			return
		}

		items, err := s.client.ReadDir(wirePath)
		if err != nil {
			ch <- wshutil.RespErr[wshrpc.CommandRemoteListEntriesRtnData](fmt.Errorf("cannot open dir %q: %w", displayPath, err))
			return
		}
		limit := wshrpc.MaxDirSize
		offset := 0
		if opts != nil {
			if opts.Limit > 0 {
				limit = opts.Limit
			}
			if opts.Offset > 0 {
				offset = opts.Offset
			}
		}

		var batch []*wshrpc.FileInfo
		seen := 0
		for _, item := range items {
			if ctx.Err() != nil {
				ch <- wshutil.RespErr[wshrpc.CommandRemoteListEntriesRtnData](ctx.Err())
				return
			}
			name := item.Name()
			if name == "." || name == ".." || strings.HasPrefix(name, ".termove-upload-") || strings.HasPrefix(name, ".termove-edit-") {
				continue
			}
			if seen < offset {
				seen++
				continue
			}
			if seen >= offset+limit {
				break
			}
			seen++
			childDisplay := s.joinDisplayPath(displayPath, name)
			childWire := s.toWirePath(childDisplay)
			batch = append(batch, s.makeFileInfo(childWire, childDisplay, item, false))
			if len(batch) >= wshrpc.DirChunkSize {
				ch <- wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData]{
					Response: wshrpc.CommandRemoteListEntriesRtnData{FileInfo: batch},
				}
				batch = nil
			}
		}
		if len(batch) > 0 {
			ch <- wshrpc.RespOrErrorUnion[wshrpc.CommandRemoteListEntriesRtnData]{
				Response: wshrpc.CommandRemoteListEntriesRtnData{FileInfo: batch},
			}
		}
	}()
	return ch
}

func (s *sftpSession) readData(rawPath string, at *wshrpc.FileDataAt) (*wshrpc.FileData, error) {
	wirePath, displayPath, isVirtualRoot, err := s.resolvePath(rawPath)
	if err != nil {
		return nil, err
	}
	if isVirtualRoot {
		info, _ := s.stat(rawPath)
		return &wshrpc.FileData{Info: info}, nil
	}
	info, err := s.stat(displayPath)
	if err != nil {
		return nil, err
	}
	if info.NotFound || info.IsDir {
		return &wshrpc.FileData{Info: info}, nil
	}
	f, err := s.client.Open(wirePath)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	var rawBytes []byte
	if at != nil && at.Size > 0 {
		if at.Offset < 0 {
			return nil, fmt.Errorf("invalid read offset")
		}
		buf := make([]byte, min(at.Size, int(RemoteFileTransferSizeLimit)))
		n, readErr := f.ReadAt(buf, at.Offset)
		if readErr != nil && !errors.Is(readErr, io.EOF) {
			return nil, readErr
		}
		rawBytes = buf[:n]
	} else {
		if info.Size > RemoteFileTransferSizeLimit {
			return nil, fmt.Errorf("file size %d exceeds read limit %d", info.Size, RemoteFileTransferSizeLimit)
		}
		rawBytes, err = io.ReadAll(io.LimitReader(f, RemoteFileTransferSizeLimit+1))
		if err != nil {
			return nil, err
		}
	}
	rtn := &wshrpc.FileData{Info: info}
	if len(rawBytes) > 0 {
		rtn.Data64 = base64.StdEncoding.EncodeToString(rawBytes)
	}
	return rtn, nil
}

func (s *sftpSession) fileStream(ctx context.Context, rawPath string, byteRange string, streamMeta wshrpc.StreamMeta) (*wshrpc.FileInfo, error) {
	if RpcClient == nil || RpcClient.StreamBroker == nil {
		return nil, fmt.Errorf("stream broker not available")
	}
	if RpcClientRouteId != "" {
		streamMeta.WriterRouteId = RpcClientRouteId
	}
	wirePath, displayPath, isVirtualRoot, err := s.resolvePath(rawPath)
	if err != nil {
		return nil, err
	}
	if isVirtualRoot {
		return s.stat(rawPath)
	}
	info, err := s.stat(displayPath)
	if err != nil {
		return nil, err
	}
	if info.NotFound || info.IsDir {
		writer, wErr := RpcClient.StreamBroker.CreateStreamWriter(&streamMeta)
		if wErr == nil {
			_ = writer.Close()
		}
		return info, nil
	}
	br, err := fileutil.ParseByteRange(byteRange)
	if err != nil {
		return nil, err
	}
	f, err := s.client.Open(wirePath)
	if err != nil {
		return nil, err
	}
	if !br.All {
		if _, err := f.Seek(br.Start, io.SeekStart); err != nil {
			_ = f.Close()
			return nil, err
		}
	}
	writer, err := RpcClient.StreamBroker.CreateStreamWriter(&streamMeta)
	if err != nil {
		_ = f.Close()
		return nil, err
	}
	go func() {
		defer func() {
			panichandler.PanicHandler("sftpSession:fileStream", recover())
		}()
		defer writer.Close()
		defer f.Close()

		var reader io.Reader = f
		if !br.All && !br.OpenEnd {
			limit := br.End - br.Start + 1
			if limit < 0 {
				limit = 0
			}
			reader = io.LimitReader(f, limit)
		}
		buf := make([]byte, 64*1024)
		for {
			if ctx.Err() != nil {
				return
			}
			n, readErr := reader.Read(buf)
			if n > 0 {
				if _, wErr := writer.Write(buf[:n]); wErr != nil {
					return
				}
			}
			if errors.Is(readErr, io.EOF) {
				return
			}
			if readErr != nil {
				_ = writer.CloseWithError(readErr)
				return
			}
		}
	}()
	return info, nil
}

func (s *sftpSession) computeSHA256(wirePath string) (string, fs.FileInfo, error) {
	linfo, err := s.client.Lstat(wirePath)
	if errors.Is(err, fs.ErrNotExist) || os.IsNotExist(err) {
		return "absent", nil, nil
	}
	if err != nil {
		return "", nil, err
	}
	if !linfo.Mode().IsRegular() {
		return "", linfo, fmt.Errorf("not a regular file")
	}
	f, err := s.client.Open(wirePath)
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

func (s *sftpSession) replaceTarget(tempWire, targetWire string) error {
	if _, ok := s.client.HasExtension("posix-rename@openssh.com"); ok {
		if err := s.client.PosixRename(tempWire, targetWire); err == nil {
			return nil
		}
	}
	if err := s.client.Rename(tempWire, targetWire); err == nil {
		return nil
	}
	backupWire := path.Join(path.Dir(targetWire), ".termove-replace-"+strings.ToLower(rand.Text()[:10])+".bak")
	if err := s.client.Rename(targetWire, backupWire); err != nil {
		if errors.Is(err, fs.ErrNotExist) || os.IsNotExist(err) {
			return s.client.Rename(tempWire, targetWire)
		}
		return err
	}
	if err := s.client.Rename(tempWire, targetWire); err != nil {
		_ = s.client.Rename(backupWire, targetWire)
		return err
	}
	_ = s.client.Remove(backupWire)
	return nil
}

func (s *sftpSession) writeFile(data wshrpc.FileData) error {
	if data.Info == nil {
		return fmt.Errorf("file info is required")
	}
	wirePath, _, isVirtualRoot, err := s.resolvePath(data.Info.Path)
	if err != nil {
		return err
	}
	if isVirtualRoot {
		return fmt.Errorf("cannot write to drive root")
	}
	rawBytes, err := base64.StdEncoding.DecodeString(data.Data64)
	if err != nil {
		return fmt.Errorf("invalid base64 payload: %w", err)
	}
	opts := data.Info.Opts
	if opts == nil {
		opts = &wshrpc.FileOpts{}
	}

	if opts.ExpectedSHA256 != "" {
		s.writeMutex.Lock()
		defer s.writeMutex.Unlock()

		currentSHA, currentInfo, err := s.computeSHA256(wirePath)
		if err != nil {
			return err
		}
		if currentSHA != opts.ExpectedSHA256 {
			return fmt.Errorf("file changed since editing began")
		}

		tempWire := path.Join(path.Dir(wirePath), ".termove-edit-"+strings.ToLower(rand.Text()[:12])+".tmp")
		f, err := s.client.OpenFile(tempWire, os.O_WRONLY|os.O_CREATE|os.O_EXCL)
		if err != nil {
			return err
		}
		defer func() { _ = s.client.Remove(tempWire) }()
		if _, wErr := f.Write(rawBytes); wErr != nil {
			_ = f.Close()
			return wErr
		}
		if cErr := f.Close(); cErr != nil {
			return cErr
		}
		perm := FileMode
		if currentInfo != nil {
			perm = currentInfo.Mode().Perm()
		} else if data.Info.Mode != 0 {
			perm = data.Info.Mode.Perm()
		}
		_ = s.client.Chmod(tempWire, perm)

		recheckSHA, _, err := s.computeSHA256(wirePath)
		if err != nil {
			return err
		}
		if recheckSHA != opts.ExpectedSHA256 {
			return fmt.Errorf("file changed since editing began")
		}
		return s.replaceTarget(tempWire, wirePath)
	}

	openFlags := os.O_WRONLY | os.O_CREATE
	if opts.Append {
		openFlags |= os.O_APPEND
	} else if opts.Truncate || data.At == nil {
		openFlags |= os.O_TRUNC
	}
	f, err := s.client.OpenFile(wirePath, openFlags)
	if err != nil {
		return err
	}
	if data.At != nil && !opts.Append {
		if _, err := f.Seek(data.At.Offset, io.SeekStart); err != nil {
			_ = f.Close()
			return err
		}
	}
	_, writeErr := f.Write(rawBytes)
	closeErr := f.Close()
	if writeErr != nil {
		return writeErr
	}
	if closeErr != nil {
		return closeErr
	}
	if data.Info.Mode != 0 {
		_ = s.client.Chmod(wirePath, data.Info.Mode.Perm())
	}
	return nil
}

func (s *sftpSession) mkdir(rawPath string) error {
	wirePath, _, isVirtualRoot, err := s.resolvePath(rawPath)
	if err != nil {
		return err
	}
	if isVirtualRoot {
		return fmt.Errorf("cannot create directory at drive root")
	}
	return s.client.MkdirAll(wirePath)
}

func (s *sftpSession) removeRecursive(wirePath string) error {
	linfo, err := s.client.Lstat(wirePath)
	if errors.Is(err, fs.ErrNotExist) || os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if !linfo.IsDir() || linfo.Mode()&os.ModeSymlink != 0 {
		return s.client.Remove(wirePath)
	}
	entries, err := s.client.ReadDir(wirePath)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		name := entry.Name()
		if name == "." || name == ".." {
			continue
		}
		if err := s.removeRecursive(path.Join(wirePath, name)); err != nil {
			return err
		}
	}
	return s.client.RemoveDirectory(wirePath)
}

func (s *sftpSession) deletePath(rawPath string, recursive bool) error {
	wirePath, displayPath, isVirtualRoot, err := s.resolvePath(rawPath)
	if err != nil {
		return err
	}
	if isVirtualRoot {
		return fmt.Errorf("cannot delete drive root")
	}
	linfo, err := s.client.Lstat(wirePath)
	if errors.Is(err, fs.ErrNotExist) || os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if linfo.IsDir() && linfo.Mode()&os.ModeSymlink == 0 {
		if !recursive {
			items, rErr := s.client.ReadDir(wirePath)
			if rErr == nil && len(items) > 0 {
				return fmt.Errorf(RecursiveRequiredError)
			}
			return s.client.RemoveDirectory(wirePath)
		}
		return s.removeRecursive(wirePath)
	}
	if err := s.client.Remove(wirePath); err != nil {
		return fmt.Errorf("cannot delete %q: %w", displayPath, err)
	}
	return nil
}

func (s *sftpSession) moveSameHost(srcPath, destPath string, destHasSlash bool, opts *wshrpc.FileCopyOpts) error {
	srcWire, srcDisp, srcRoot, err := s.resolvePath(srcPath)
	if err != nil || srcRoot {
		return fmt.Errorf("invalid source path %q", srcPath)
	}
	destWire, destDisp, destRoot, err := s.resolvePath(destPath)
	if err != nil || destRoot {
		return fmt.Errorf("invalid destination path %q", destPath)
	}
	if destInfo, dErr := s.client.Stat(destWire); dErr == nil && destInfo.IsDir() || destHasSlash {
		destDisp = s.joinDisplayPath(destDisp, s.baseDisplayName(srcDisp))
		destWire = s.toWirePath(destDisp)
	}
	if s.isWindows && strings.EqualFold(srcDisp, destDisp) && srcDisp == destDisp {
		return nil
	}
	if !s.isWindows && srcDisp == destDisp {
		return nil
	}
	overwrite := opts != nil && opts.Overwrite
	if existing, eErr := s.client.Lstat(destWire); eErr == nil {
		if existing.IsDir() {
			return fmt.Errorf("destination %q is a directory", destDisp)
		}
		if !overwrite && !(s.isWindows && strings.EqualFold(srcDisp, destDisp)) {
			return fmt.Errorf(OverwriteRequiredError, destDisp)
		}
	}
	return s.replaceTarget(srcWire, destWire)
}

func (s *sftpSession) joinPaths(basePath string, parts ...string) (*wshrpc.FileInfo, error) {
	_, disp, _, err := s.resolvePath(basePath)
	if err != nil {
		return nil, err
	}
	cur := disp
	for _, p := range parts {
		trimmed := strings.TrimSpace(strings.ReplaceAll(p, `\`, "/"))
		if trimmed == "" || trimmed == "." {
			continue
		}
		if s.isWindows && isWindowsSftpPath(trimmed) {
			cur = normalizeWindowsDisplayPath(trimmed)
			continue
		}
		if !s.isWindows && strings.HasPrefix(trimmed, "/") {
			cur = path.Clean(trimmed)
			continue
		}
		cur = s.joinDisplayPath(cur, trimmed)
	}
	return s.stat(cur)
}

func isDirectProviderConn(ctx context.Context, conn *connparse.Connection) (isSftp bool, isRelay bool) {
	if _, relay := relayconn.IsRelayConn(conn.Host); relay {
		return false, true
	}
	_, sftpActive, _ := getDirectSftpSession(ctx, conn.Host)
	return sftpActive, false
}
