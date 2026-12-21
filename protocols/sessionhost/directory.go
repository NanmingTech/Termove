package sessionhost

import (
	"context"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// ShellDirectory reports the live shell's cwd when the OS exposes it, with
// the launch directory as a fallback on hosts without a process cwd service.
func ShellDirectory(pid int, fallback string) string {
	id := strconv.Itoa(pid)
	if runtime.GOOS == "linux" {
		if p, e := os.Readlink("/proc/" + id + "/cwd"); e == nil {
			return p
		}
	}
	if runtime.GOOS == "darwin" {
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		if out, e := exec.CommandContext(ctx, "/usr/sbin/lsof", "-a", "-p", id, "-d", "cwd", "-Fn").Output(); e == nil {
			for _, line := range strings.Split(string(out), "\n") {
				if path, ok := strings.CutPrefix(line, "n/"); ok {
					return "/" + path
				}
			}
		}
	}
	if dir := platformShellDirectory(pid); dir != "" {
		return dir
	}
	return fallback
}

func (s *Server) workspaceDirectory() string {
	s.lock.Lock()
	path := s.screen.cwd
	cached := s.cachedCwd
	cachedAt := s.cachedCwdAt
	s.lock.Unlock()
	if path != "" {
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			return path
		}
	}
	if s.callbacks.Directory == nil {
		return ""
	}
	now := time.Now()
	if cached != "" && now.Sub(cachedAt) < 1500*time.Millisecond {
		return cached
	}
	resolved := s.callbacks.Directory()
	if resolved != "" {
		s.lock.Lock()
		s.cachedCwd = resolved
		s.cachedCwdAt = now
		s.lock.Unlock()
	}
	return resolved
}
