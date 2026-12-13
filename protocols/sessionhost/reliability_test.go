package sessionhost

import (
	"net"
	"os/exec"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestSynchronousEchoDuringIO(t *testing.T) {
	s := &Server{info: Info{Running: true, Claimed: true}, screen: makeScreen(80, 24), finished: make(chan struct{})}
	defer s.screen.emulator.Close()
	s.callbacks.Resize = func(w, h int) error { _, e := s.Write([]byte(strings.Repeat("\x1b[32mabc", 2000))); return e }
	s.callbacks.Input = func(b []byte) error { _, e := s.Write(b); return e }
	a, b := net.Pipe()
	defer a.Close()
	defer b.Close()
	done := make(chan error, 1)
	go func() {
		v, _, e := s.attach(a, Request{Cols: 80, Rows: 24})
		if e == nil {
			e = s.input(v, Request{Version: Version, Op: "input", Lease: v.lease, Seq: 1, Data: []byte(strings.Repeat("x", MaxInput))})
		}
		s.reply([]byte("ok"))
		done <- e
	}()
	select {
	case e := <-done:
		if e != nil {
			t.Fatal(e)
		}
	case <-time.After(4 * time.Second):
		t.Fatal("echo deadlock")
	}
	s.End()
	s.paintFrame()
	s.RecordExitCode(7)
	s.paintFrame()
	if e := <-s.owner.frames; e.Info.ExitCode == nil || *e.Info.ExitCode != 7 {
		t.Fatal(e)
	}
}
func TestOSCChunksAndWideHistory(t *testing.T) {
	s := makeScreen(80, 3)
	defer s.emulator.Close()
	for _, op := range []string{"7;", "8;;https://x/", "9;", "777;"} {
		for _, end := range []string{"\a", "\x1b\\", "\x9c"} {
			for _, b := range []byte("\x1b]" + op + "果东喜夜停搜颜LEAK" + end) {
				s.write([]byte{b})
			}
		}
	}
	if strings.Contains(s.emulator.String(), "LEAK") {
		t.Fatal(s.emulator.String())
	}
	s.write([]byte(strings.Repeat("w", 60) + "TAIL\r\n\r\n\r\n"))
	s.emulator.Resize(12, 3)
	if !strings.Contains(s.scrollback(), "TAIL") {
		t.Fatal(s.scrollback())
	}
}
func TestProcessWaiter(t *testing.T) {
	cmd := exec.Command("sh", "-c", "exit 17")
	if runtime.GOOS == "windows" {
		cmd = exec.Command("cmd.exe", "/c", "exit 17")
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	wait := ProcessWaiter(cmd)
	if runtime.GOOS == "windows" {
		cmd.Process.Wait()
	}
	state, err := wait()
	if state == nil || state.ExitCode() != 17 {
		t.Fatal(state, err)
	}
}
