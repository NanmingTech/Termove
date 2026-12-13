// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bufio"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/pkg/sftp"
	"github.com/spf13/cobra"
)

type sftpRequest struct {
	ID                              int64
	Op, Path, Destination, Expected string
	Offset                          int64
	Size                            int
	Data                            []byte
	Mode                            uint32
}
type sftpEntry struct {
	Name     string `json:"name"`
	Path     string `json:"path"`
	Dir      string `json:"dir"`
	Size     int64  `json:"size"`
	Mode     uint32 `json:"mode"`
	ModTime  int64  `json:"modtime"`
	IsDir    bool   `json:"isdir,omitempty"`
	Symlink  bool   `json:"symlink,omitempty"`
	NotFound bool   `json:"notfound,omitempty"`
}

func (s *sftpWorkspace) sftpInfo(file string, f os.FileInfo) sftpEntry {
	dir := f.IsDir()
	if f.Mode()&os.ModeSymlink != 0 {
		if target, e := s.client.Stat(file); e == nil {
			dir = target.IsDir()
		}
	}
	return sftpEntry{Name: path.Base(file), Path: file, Dir: path.Dir(file), Size: f.Size(), Mode: uint32(f.Mode()), ModTime: f.ModTime().UnixMilli(), IsDir: dir, Symlink: f.Mode()&os.ModeSymlink != 0}
}

type sftpWorkspace struct {
	client  *sftp.Client
	home    string
	staging map[string]bool
	modes   map[string]os.FileMode
}

func (s *sftpWorkspace) resolve(name string) (string, error) {
	if name == "" || strings.IndexByte(name, 0) >= 0 {
		return "", fmt.Errorf("invalid SFTP path")
	}
	if name == "~" {
		return s.home, nil
	}
	if strings.HasPrefix(name, "~/") {
		name = path.Clean(strings.TrimLeft(name[2:], "/"))
		if name == ".." || strings.HasPrefix(name, "../") {
			return "", fmt.Errorf("path outside home")
		}
	}
	if !path.IsAbs(name) {
		name = path.Join(s.home, name)
	}
	return path.Clean(name), nil
}

var sftpStagingName = regexp.MustCompile(`^\.termove-transfer-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func (s *sftpWorkspace) owned(file string) bool {
	for root := range s.staging {
		if file == root || strings.HasPrefix(file, root+"/") {
			return true
		}
	}
	return false
}

func (s *sftpWorkspace) removeStaging(name string) error {
	info, err := s.client.Lstat(name)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return s.client.Remove(name)
	}
	items, err := s.client.ReadDir(name)
	if err != nil {
		return err
	}
	for _, item := range items {
		if item.Name() == "." || item.Name() == ".." || path.Base(item.Name()) != item.Name() {
			return fmt.Errorf("invalid directory entry")
		}
		if err = s.removeStaging(path.Join(name, item.Name())); err != nil {
			return err
		}
	}
	return s.client.RemoveDirectory(name)
}

const (
	sftpEditorLimit     = 384 * 1024
	sftpSaveLockStale   = 2 * time.Minute
	sftpSaveLockWait    = 8 * time.Second
	sftpSaveLockBackoff = 40 * time.Millisecond
	sftpSaveLockPrefix  = "termove-sftp-save-lock-v1:"
	sftpSaveLockLen     = len(sftpSaveLockPrefix) + 36 + 1
	sftpMaxLockSlots    = 16
)

var sftpSaveLockPattern = regexp.MustCompile(`^termove-sftp-save-lock-v1:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\n$`)

type sftpLockSlotState int

const (
	sftpLockRetryNow sftpLockSlotState = iota
	sftpLockActiveWait
	sftpLockSkipSlot
	sftpLockFatal
)

func sftpEditorLockPath(file string, slot int) string {
	base := path.Base(file)
	if slot == 0 {
		return path.Join(path.Dir(file), "."+base+".termove-save.lock")
	}
	return path.Join(path.Dir(file), fmt.Sprintf(".%s.termove-save-%d.lock", base, slot))
}

func (s *sftpWorkspace) inspectSaveLockSlot(lock string, serverNow time.Time, zeroCounts map[string]int) (sftpLockSlotState, error) {
	lockInfo, statErr := s.client.Lstat(lock)
	if os.IsNotExist(statErr) {
		return sftpLockRetryNow, nil
	}
	if statErr != nil {
		return sftpLockFatal, statErr
	}
	if !lockInfo.Mode().IsRegular() {
		return sftpLockSkipSlot, nil
	}
	if !serverNow.IsZero() && serverNow.Sub(lockInfo.ModTime()) > sftpSaveLockStale {
		return sftpLockSkipSlot, nil
	}
	if lockInfo.Size() == 0 {
		zeroCounts[lock]++
		if zeroCounts[lock] <= 10 {
			return sftpLockActiveWait, nil
		}
		return sftpLockSkipSlot, nil
	}
	if lockInfo.Size() != int64(sftpSaveLockLen) {
		return sftpLockSkipSlot, nil
	}
	handle, openErr := s.client.Open(lock)
	if os.IsNotExist(openErr) {
		return sftpLockRetryNow, nil
	}
	if openErr != nil {
		return sftpLockSkipSlot, nil
	}
	buf, readErr := io.ReadAll(io.LimitReader(handle, int64(sftpSaveLockLen)+1))
	_ = handle.Close()
	if readErr != nil || len(buf) != sftpSaveLockLen || !sftpSaveLockPattern.Match(buf) {
		return sftpLockSkipSlot, nil
	}
	return sftpLockActiveWait, nil
}

// acquireEditorSaveLock never deletes or modifies any pre-existing file; it
// only removes a lock file that this call itself created via O_CREATE|O_EXCL.
func (s *sftpWorkspace) acquireEditorSaveLock(file string, serverNow time.Time) (func(), bool, error) {
	deadline := time.Now().Add(sftpSaveLockWait)
	zeroCounts := map[string]int{}
	slot := 0
	for slot < sftpMaxLockSlots {
		lock := sftpEditorLockPath(file, slot)
		lf, openErr := s.client.OpenFile(lock, os.O_WRONLY|os.O_CREATE|os.O_EXCL)
		if openErr == nil {
			token := []byte(sftpSaveLockPrefix + uuid.NewString() + "\n")
			_, writeErr := lf.Write(token)
			closeErr := lf.Close()
			if writeErr != nil || closeErr != nil {
				_ = s.client.Remove(lock)
				if writeErr != nil {
					return nil, false, writeErr
				}
				return nil, false, closeErr
			}
			return func() { _ = s.client.Remove(lock) }, true, nil
		}
		state, statErr := s.inspectSaveLockSlot(lock, serverNow, zeroCounts)
		switch state {
		case sftpLockRetryNow:
			if time.Now().After(deadline) {
				return func() {}, false, nil
			}
			continue
		case sftpLockSkipSlot:
			slot++
			continue
		case sftpLockFatal:
			_ = statErr
			return nil, false, openErr
		case sftpLockActiveWait:
			if time.Now().After(deadline) {
				return func() {}, false, nil
			}
			time.Sleep(sftpSaveLockBackoff)
		}
	}
	return func() {}, false, nil
}

var recoverySuffix = regexp.MustCompile("([.]termove-recovery-[0-9a-fA-F-]{36})+$")

func recoveryPath(file string) string {
	base := recoverySuffix.ReplaceAllString(path.Base(file), "")
	if len(base) > 175 {
		base = fmt.Sprintf("%x", sha256.Sum256([]byte(base)))
	}
	return path.Join(path.Dir(file), base+".termove-recovery-"+uuid.NewString())
}

// Recheck the displaced file, so a competing writer between the initial
// revision check and RENAME cannot silently lose its changes.
func (s *sftpWorkspace) replaceStandard(file, tmp, expected string) (bool, error) {
	backup := path.Join(path.Dir(file), ".termove-backup-"+uuid.NewString())
	if err := s.client.Rename(file, backup); err != nil {
		return false, nil
	}
	if fi, e := s.client.Lstat(backup); e == nil && fi.Mode().IsRegular() {
		if in, e := s.client.Open(backup); e == nil {
			hash := sha256.New()
			_, e = io.Copy(hash, io.LimitReader(in, sftpEditorLimit+1))
			in.Close()
			if e == nil && fmt.Sprintf("%x", hash.Sum(nil)) == expected && s.client.Rename(tmp, file) == nil {
				if e = s.client.Remove(backup); e != nil {
					return false, fmt.Errorf("saved, but backup remains at %s: %w", backup, e)
				}
				return true, nil
			}
		}
	}
	if e := s.client.Rename(backup, file); e != nil {
		dest := recoveryPath(file)
		if err := s.client.Rename(tmp, dest); err != nil {
			return false, fmt.Errorf("original at %s; cannot save draft: %w", backup, err)
		}
		return false, fmt.Errorf("original at %s; draft at %s: %w", backup, dest, e)
	}
	return false, nil
}

func (s *sftpWorkspace) editorSave(file string, req sftpRequest) (any, error) {
	if len(req.Expected) != 64 || len(req.Data) > sftpEditorLimit {
		return nil, fmt.Errorf("unsupported editor file size or revision")
	}
	dest := recoveryPath(file)
	tmp := path.Join(path.Dir(file), ".termove-transfer-"+uuid.NewString())
	out, err := s.client.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL)
	if err != nil {
		return nil, err
	}
	defer s.client.Remove(tmp)
	if err = s.client.Chmod(tmp, 0600); err == nil {
		_, err = out.Write(req.Data)
	}
	closeErr := out.Close()
	if err != nil {
		return nil, err
	}
	if closeErr != nil {
		return nil, closeErr
	}

	var serverNow time.Time
	if tmpInfo, statErr := s.client.Lstat(tmp); statErr == nil && tmpInfo != nil {
		serverNow = tmpInfo.ModTime()
	}

	release, acquired, err := s.acquireEditorSaveLock(file, serverNow)
	if err != nil {
		return nil, err
	}
	defer release()

	if !acquired {
		if err = s.client.Rename(tmp, dest); err != nil {
			return nil, err
		}
		return dest, nil
	}

	current, err := s.client.Lstat(file)
	changed := os.IsNotExist(err)
	if err != nil && !changed {
		return nil, err
	}
	if !changed {
		if !current.Mode().IsRegular() {
			return nil, fmt.Errorf("only regular files can be edited")
		}
		changed = current.Size() > sftpEditorLimit
		if !changed {
			handle, err := s.client.Open(file)
			if err != nil {
				return nil, err
			}
			hash := sha256.New()
			_, err = io.Copy(hash, io.LimitReader(handle, sftpEditorLimit+1))
			handle.Close()
			if err != nil {
				return nil, err
			}
			changed = fmt.Sprintf("%x", hash.Sum(nil)) != req.Expected
		}
	}
	if !changed {
		if err = s.client.Chmod(tmp, current.Mode().Perm()); err != nil {
			return nil, err
		}
	}
	if !changed {
		if _, ok := s.client.HasExtension("posix-rename@openssh.com"); ok {
			if err = s.client.PosixRename(tmp, file); err == nil {
				return file, nil
			}
		} else if saved, e := s.replaceStandard(file, tmp, req.Expected); e != nil || saved {
			if e != nil {
				return nil, e
			}
			return file, nil
		}
	}
	if err = s.client.Chmod(tmp, 0600); err != nil {
		return nil, err
	}
	if err = s.client.Rename(tmp, dest); err != nil {
		return nil, err
	}
	return dest, nil
}

func (s *sftpWorkspace) handle(req sftpRequest) (any, error) {
	c := s.client
	file, err := s.resolve(req.Path)
	if err != nil {
		return nil, err
	}
	switch req.Op {
	case "save-editor":
		return s.editorSave(file, req)
	case "stat":
		fi, err := c.Lstat(file)
		if os.IsNotExist(err) {
			return sftpEntry{Path: file, Dir: path.Dir(file), NotFound: true}, nil
		}
		if err != nil {
			return nil, err
		}
		return s.sftpInfo(file, fi), nil
	case "list":
		items, err := c.ReadDir(file)
		if err != nil {
			return nil, err
		}
		entries := make([]sftpEntry, 0, len(items))
		for _, item := range items {
			entries = append(entries, s.sftpInfo(path.Join(file, item.Name()), item))
		}
		return entries, nil
	case "read":
		if req.Size <= 0 || req.Size > 512*1024 || req.Offset < 0 {
			return nil, fmt.Errorf("invalid read range")
		}
		handle, err := c.Open(file)
		if err != nil {
			return nil, err
		}
		defer handle.Close()
		data := make([]byte, req.Size)
		n, err := handle.ReadAt(data, req.Offset)
		if err != nil && !errors.Is(err, io.EOF) {
			return nil, err
		}
		return data[:n], nil
	case "create", "mkdir":
		root := !s.owned(file)
		if root && !sftpStagingName.MatchString(path.Base(file)) {
			return nil, fmt.Errorf("expected a new staging path")
		}
		if req.Op == "mkdir" {
			err = c.Mkdir(file)
		} else {
			var out *sftp.File
			out, err = c.OpenFile(file, os.O_WRONLY|os.O_CREATE|os.O_EXCL)
			if err == nil {
				err = out.Close()
			}
		}
		if err != nil {
			return nil, err
		}
		if root {
			s.staging[file] = true
		}
		mode := os.FileMode(0600)
		if req.Op == "mkdir" {
			mode = 0700
			perm := os.FileMode(req.Mode).Perm()
			if perm == 0 {
				perm = 0755
			}
			s.modes[file] = perm
		} else {
			s.modes[file] = os.FileMode(req.Mode).Perm()
		}
		if err = c.Chmod(file, mode); err != nil {
			s.removeStaging(file)
			delete(s.staging, file)
			delete(s.modes, file)
			return nil, err
		}
		return nil, nil
	case "append":
		if !s.owned(file) || len(req.Data) > 512*1024 {
			return nil, fmt.Errorf("invalid transfer write")
		}
		handle, err := c.OpenFile(file, os.O_WRONLY|os.O_APPEND)
		if err != nil {
			return nil, err
		}
		_, err = handle.Write(req.Data)
		closeErr := handle.Close()
		if err != nil {
			return nil, err
		}
		return nil, closeErr
	case "move":
		if !s.staging[file] {
			return nil, fmt.Errorf("only a completed staging item can be published")
		}
		target, err := s.resolve(req.Destination)
		if err != nil {
			return nil, err
		}
		if path.Dir(file) != path.Dir(target) {
			return nil, fmt.Errorf("staged files must stay in their destination directory")
		}
		if _, err = c.Lstat(target); err == nil {
			return nil, fmt.Errorf("destination already exists")
		} else if !os.IsNotExist(err) {
			return nil, err
		}
		// SFTP v3 RENAME fails if the destination exists.
		for name, mode := range s.modes {
			if name == file || strings.HasPrefix(name, file+"/") {
				if err = c.Chmod(name, mode); err != nil {
					return nil, err
				}
				delete(s.modes, name)
			}
		}
		if err = c.Rename(file, target); err != nil {
			return nil, err
		}
		delete(s.staging, file)
		return nil, nil
	case "discard":
		if !s.staging[file] {
			return nil, fmt.Errorf("not an active staging item")
		}
		if err = s.removeStaging(file); err != nil {
			return nil, err
		}
		for name := range s.modes {
			if name == file || strings.HasPrefix(name, file+"/") {
				delete(s.modes, name)
			}
		}
		delete(s.staging, file)
		return nil, nil
	}
	return nil, fmt.Errorf("unknown SFTP file operation")
}
func init() {
	var config string
	var port int
	var identities []string
	var jump string
	cmd := &cobra.Command{Use: "sftp-bridge <host>", Hidden: true, Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, args []string) error {
		binary := "/usr/bin/ssh"
		if runtime.GOOS == "windows" {
			binary = filepath.Join(os.Getenv("SystemRoot"), "System32", "OpenSSH", "ssh.exe")
		}
		if fi, e := os.Stat(binary); e != nil || fi.IsDir() || runtime.GOOS != "windows" && fi.Mode()&0111 == 0 {
			var err error
			binary, err = exec.LookPath("ssh")
			if err != nil {
				return err
			}
		}
		argv := []string{"-T", "-o", "BatchMode=yes", "-o", "ClearAllForwardings=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=20", "-o", "ServerAliveCountMax=2"}
		if config != "" {
			argv = append(argv, "-F", config)
		}
		if port != 0 {
			if port < 1 || port > 65535 {
				return fmt.Errorf("invalid SSH port")
			}
			argv = append(argv, "-p", strconv.Itoa(port))
		}
		if jump != "" {
			argv = append(argv, "-J", jump)
		}
		for _, idFile := range identities {
			if idFile != "" {
				argv = append(argv, "-i", idFile)
			}
		}
		argv = append(argv, "-s", "--", args[0], "sftp")
		ssh := exec.CommandContext(cmd.Context(), binary, argv...)
		ssh.Stderr = os.Stderr
		writer, err := ssh.StdinPipe()
		if err != nil {
			return err
		}
		reader, err := ssh.StdoutPipe()
		if err != nil {
			return err
		}
		if err = ssh.Start(); err != nil {
			return err
		}
		defer func() { writer.Close(); ssh.Process.Kill(); ssh.Wait() }()
		client, err := sftp.NewClientPipe(reader, writer)
		if err != nil {
			return err
		}
		defer client.Close()
		home, err := client.Getwd()
		if err != nil {
			return err
		}
		workspace := sftpWorkspace{client: client, home: home, staging: map[string]bool{}, modes: map[string]os.FileMode{}}
		defer func() {
			for temp := range workspace.staging {
				workspace.removeStaging(temp)
			}
		}()
		enc := json.NewEncoder(os.Stdout)
		if err = enc.Encode(map[string]any{"id": 0, "value": home}); err != nil {
			return err
		}
		scanner := bufio.NewScanner(os.Stdin)
		scanner.Buffer(make([]byte, 65536), 1024*1024)
		for scanner.Scan() {
			var req sftpRequest
			if err = json.Unmarshal(scanner.Bytes(), &req); err != nil {
				return err
			}
			value, problem := workspace.handle(req)
			reply := map[string]any{"id": req.ID, "value": value}
			if problem != nil {
				reply["error"] = problem.Error()
			}
			if err = enc.Encode(reply); err != nil {
				return err
			}
		}
		return scanner.Err()
	}}
	cmd.Flags().StringVar(&config, "config", "", "user-selected OpenSSH configuration")
	cmd.Flags().IntVar(&port, "port", 0, "optional SSH port override")
	cmd.Flags().StringArrayVar(&identities, "identity", nil, "optional SSH identity file")
	cmd.Flags().StringVar(&jump, "jump", "", "optional ProxyJump specification")
	rootCmd.AddCommand(cmd)
}
