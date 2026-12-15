// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package shellexec

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/panichandler"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/remote/relayconn"
	"github.com/NanmingTech/Termove/apps/desktop/pkg/waveobj"
	"github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/gorilla/websocket"
)

const relayAttachExitResetSeq = "\x1b[?2026l\x1b[0m\x1b[?1l\x1b[?9l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1004l\x1b[?1005l\x1b[?1006l\x1b[?1015l\x1b[?2004l\x1b[?7h\x1b[?25h\x1b[0 q\x1b[?1049l\r\n"

type relayWSFrame struct {
	Type  string `json:"type"`
	Data  string `json:"data,omitempty"`
	Error string `json:"error,omitempty"`
}

type relayWSInput struct {
	Op   string `json:"op"`
	Data string `json:"data,omitempty"`
	Cols int    `json:"cols,omitempty"`
	Rows int    `json:"rows,omitempty"`
}

type RelaySessionWrap struct {
	ws           *websocket.Conn
	writeMu      sync.Mutex
	inputMu      sync.Mutex
	escapePrefix bool
	stdoutReader *io.PipeReader
	stdoutWriter *io.PipeWriter
	closeOnce    sync.Once
	doneCh       chan struct{}
	detached     atomic.Bool
	exitCode     atomic.Int32
	waitErrMu    sync.Mutex
	waitErr      error
}

func MakeRelaySessionWrap(ws *websocket.Conn) *RelaySessionWrap {
	pr, pw := io.Pipe()
	rw := &RelaySessionWrap{
		ws:           ws,
		stdoutReader: pr,
		stdoutWriter: pw,
		doneCh:       make(chan struct{}),
	}
	go rw.runReadLoop()
	return rw
}

func (rw *RelaySessionWrap) writeJSON(msg relayWSInput) error {
	rw.writeMu.Lock()
	defer rw.writeMu.Unlock()
	_ = rw.ws.SetWriteDeadline(time.Now().Add(8 * time.Second))
	return rw.ws.WriteJSON(msg)
}

func (rw *RelaySessionWrap) setWaitErr(err error, code int32) {
	rw.waitErrMu.Lock()
	if rw.waitErr == nil && err != nil {
		rw.waitErr = err
	}
	rw.waitErrMu.Unlock()
	rw.exitCode.Store(code)
}

func (rw *RelaySessionWrap) runReadLoop() {
	defer func() {
		panichandler.PanicHandler("RelaySessionWrap:runReadLoop", recover())
	}()
	var (
		firstFrame = true
		ended      = false
		closeNotice string
	)
	defer func() {
		var footer strings.Builder
		if !firstFrame {
			footer.WriteString(relayAttachExitResetSeq)
		}
		switch {
		case closeNotice != "":
			footer.WriteString(closeNotice)
			footer.WriteString("\r\n")
		case ended:
			footer.WriteString("任务已结束 / Task ended.\r\n")
		default:
			footer.WriteString("已断开，任务保留 / Disconnected; task remains on host.\r\n")
		}
		_, _ = io.WriteString(rw.stdoutWriter, footer.String())
		_ = rw.stdoutWriter.Close()
		_ = rw.ws.Close()
		close(rw.doneCh)
	}()

	for {
		var frame relayWSFrame
		err := rw.ws.ReadJSON(&frame)
		if err != nil {
			if rw.detached.Load() {
				rw.setWaitErr(nil, 0)
				return
			}
			var closeErr *websocket.CloseError
			if errors.As(err, &closeErr) {
				switch closeErr.Code {
				case websocket.CloseNormalClosure, websocket.CloseGoingAway:
					rw.setWaitErr(nil, 0)
					return
				case 4001:
					closeNotice = "设备凭据已被主机吊销 / Device credential revoked by host."
					rw.setWaitErr(fmt.Errorf("device credential revoked by host"), 1)
					return
				case 4002:
					closeNotice = "另一台设备已接管该会话 / Another controller took over this session."
					rw.setWaitErr(nil, 0)
					return
				default:
					if strings.TrimSpace(closeErr.Text) != "" {
						closeNotice = closeErr.Text
					}
				}
			}
			rw.setWaitErr(err, 1)
			return
		}

		if firstFrame {
			firstFrame = false
			_, _ = io.WriteString(rw.stdoutWriter, "\x1b[?1049h\x1b[2J"+frame.Data)
		} else if frame.Data != "" {
			_, _ = io.WriteString(rw.stdoutWriter, frame.Data)
		}
		if frame.Error != "" {
			closeNotice = frame.Error
			rw.setWaitErr(errors.New(frame.Error), 1)
			return
		}
		if frame.Type == "ended" {
			ended = true
			rw.setWaitErr(nil, 0)
			return
		}
	}
}

func (rw *RelaySessionWrap) Fd() uintptr {
	return 0
}

func (rw *RelaySessionWrap) Name() string {
	return "relay-ws-pty"
}

func (rw *RelaySessionWrap) Read(p []byte) (int, error) {
	return rw.stdoutReader.Read(p)
}

func (rw *RelaySessionWrap) Write(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	rw.inputMu.Lock()
	out := make([]byte, 0, len(p))
	shouldDetach := false
	for _, b := range p {
		if rw.escapePrefix {
			rw.escapePrefix = false
			if b == 'd' {
				shouldDetach = true
				break
			}
			out = append(out, 29)
			if b == 29 {
				rw.escapePrefix = true
				continue
			}
		}
		if b == 29 {
			rw.escapePrefix = true
		} else {
			out = append(out, b)
		}
	}
	rw.inputMu.Unlock()

	for len(out) > 0 {
		chunkLen := min(len(out), sessionhost.MaxInput)
		if err := rw.writeJSON(relayWSInput{Op: "input", Data: string(out[:chunkLen])}); err != nil {
			return 0, err
		}
		out = out[chunkLen:]
	}
	if shouldDetach {
		rw.detachAndClose()
	}
	return len(p), nil
}

func (rw *RelaySessionWrap) WriteString(s string) (int, error) {
	return rw.Write([]byte(s))
}

func (rw *RelaySessionWrap) detachAndClose() {
	rw.closeOnce.Do(func() {
		rw.detached.Store(true)
		_ = rw.writeJSON(relayWSInput{Op: "detach"})
		rw.writeMu.Lock()
		_ = rw.ws.WriteControl(
			websocket.CloseMessage,
			websocket.FormatCloseMessage(websocket.CloseNormalClosure, "detach"),
			time.Now().Add(500*time.Millisecond),
		)
		rw.writeMu.Unlock()
		_ = rw.ws.Close()
	})
}

func (rw *RelaySessionWrap) Close() error {
	rw.detachAndClose()
	_ = rw.stdoutReader.Close()
	return nil
}

func (rw *RelaySessionWrap) Kill() {
	rw.detachAndClose()
}

func (rw *RelaySessionWrap) KillGraceful(_ time.Duration) {
	rw.detachAndClose()
}

func (rw *RelaySessionWrap) Wait() error {
	<-rw.doneCh
	rw.waitErrMu.Lock()
	defer rw.waitErrMu.Unlock()
	return rw.waitErr
}

func (rw *RelaySessionWrap) Start() error {
	return nil
}

func (rw *RelaySessionWrap) ExitCode() int {
	return int(rw.exitCode.Load())
}

func (rw *RelaySessionWrap) ExitSignal() string {
	return ""
}

func (rw *RelaySessionWrap) StdinPipe() (io.WriteCloser, error) {
	return rw, nil
}

func (rw *RelaySessionWrap) StdoutPipe() (io.ReadCloser, error) {
	return rw.stdoutReader, nil
}

func (rw *RelaySessionWrap) StderrPipe() (io.ReadCloser, error) {
	return io.NopCloser(strings.NewReader("")), nil
}

func (rw *RelaySessionWrap) SetSize(rows int, cols int) error {
	if cols < 1 {
		cols = 80
	} else if cols > sessionhost.MaxCols {
		cols = sessionhost.MaxCols
	}
	if rows < 1 {
		rows = 25
	} else if rows > sessionhost.MaxRows {
		rows = sessionhost.MaxRows
	}
	return rw.writeJSON(relayWSInput{
		Op:   "resize",
		Cols: cols,
		Rows: rows,
	})
}

func StartRelaySessionProc(ctx context.Context, termSize waveobj.TermSize, connName, sessionID string) (*ShellProc, error) {
	cols := termSize.Cols
	rows := termSize.Rows
	if cols <= 0 {
		cols = wavebaseDefaultCols
	}
	if rows <= 0 {
		rows = wavebaseDefaultRows
	}
	ws, err := relayconn.DialAttachWebSocket(ctx, connName, sessionID, cols, rows)
	if err != nil {
		return nil, err
	}
	wrap := MakeRelaySessionWrap(ws)
	return &ShellProc{
		ConnName:  connName,
		Cmd:       wrap,
		CloseOnce: &sync.Once{},
		DoneCh:    make(chan any),
	}, nil
}

const (
	wavebaseDefaultCols = 80
	wavebaseDefaultRows = 25
)
