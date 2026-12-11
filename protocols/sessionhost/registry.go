// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/google/uuid"
)

type record struct {
	Info   Info   `json:"info"`
	Secret string `json:"secret"`
}

func token() (string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}

func rootDir() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	root := filepath.Join(home, ".termove", "sessions-v1")
	if err := makePrivateDir(root); err != nil {
		return "", err
	}
	if err := checkPrivate(root, true); err != nil {
		return "", err
	}
	return root, nil
}

func paths(id string) (string, string, error) {
	if parsed, err := uuid.Parse(id); err != nil || parsed.String() != id {
		return "", "", fmt.Errorf("invalid session ID")
	}
	root, err := rootDir()
	if err != nil {
		return "", "", err
	}
	sockets := socketDirectory(root)
	if err := makePrivateDir(sockets); err != nil {
		return "", "", err
	}
	if err := checkPrivate(sockets, true); err != nil {
		return "", "", err
	}
	return filepath.Join(root, id+".json"), sessionEndpoint(sockets, id), nil
}

func readRecord(id string) (*record, string, error) {
	path, socket, err := paths(id)
	if err != nil {
		return nil, "", err
	}
	if err := checkPrivate(path, false); err != nil {
		return nil, "", err
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, "", err
	}
	defer f.Close()
	scan := bufio.NewScanner(f)
	scan.Buffer(make([]byte, 1024), 16384)
	if !scan.Scan() {
		return nil, "", fmt.Errorf("invalid session record")
	}
	var r record
	if err := json.Unmarshal(scan.Bytes(), &r); err != nil {
		return nil, "", err
	}
	if r.Info.Version != Version || r.Info.ID != id || len(r.Secret) != 64 {
		return nil, "", fmt.Errorf("incompatible session record")
	}
	return &r, socket, nil
}

type Client struct {
	Conn  net.Conn
	Scan  *bufio.Scanner
	enc   *json.Encoder
	lock  sync.Mutex
	lease string
	seq   uint64
}

func Dial(ctx context.Context, id string, req Request) (*Client, error) {
	r, socket, err := readRecord(id)
	if err != nil {
		return nil, err
	}
	conn, err := dialSession(ctx, socket)
	if err != nil {
		return nil, err
	}
	c := &Client{Conn: conn, enc: json.NewEncoder(conn), Scan: bufio.NewScanner(conn)}
	c.Scan.Buffer(make([]byte, 4096), MaxMessage)
	req.Version, req.Auth = Version, r.Secret
	deadline := time.Now().Add(5 * time.Second)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	conn.SetDeadline(deadline)
	if err := c.enc.Encode(req); err != nil {
		conn.Close()
		return nil, err
	}
	return c, nil
}

func (c *Client) Read() (Event, error) {
	var event Event
	if !c.Scan.Scan() {
		if err := c.Scan.Err(); err != nil {
			return event, err
		}
		return event, fmt.Errorf("session connection closed")
	}
	if err := json.Unmarshal(c.Scan.Bytes(), &event); err != nil {
		return event, err
	}
	if event.Error != "" {
		return event, fmt.Errorf("%s", event.Error)
	}
	return event, nil
}

func (c *Client) Activate(lease string) {
	c.lock.Lock()
	defer c.lock.Unlock()
	c.lease = lease
	c.Conn.SetDeadline(time.Time{})
}

func (c *Client) Send(req Request) error {
	c.lock.Lock()
	defer c.lock.Unlock()
	c.seq++
	req.Version, req.Lease, req.Seq = Version, c.lease, c.seq
	c.Conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
	return c.enc.Encode(req)
}

func OwnerTask(ctx context.Context, id, action string) (string, error) {
	if action != "history" && action != "end" {
		return "", fmt.Errorf("unsupported session action")
	}
	c, err := Dial(ctx, id, Request{Op: action})
	if err != nil {
		return "", err
	}
	defer c.Conn.Close()
	event, err := c.Read()
	return event.Data, err
}

func Inspect(ctx context.Context, id string) (*Info, error) {
	c, err := Dial(ctx, id, Request{Op: "info"})
	if err != nil {
		return nil, err
	}
	defer c.Conn.Close()
	event, err := c.Read()
	return event.Info, err
}

func List(ctx context.Context) ([]Info, error) {
	ctx, cancelList := context.WithTimeout(ctx, 10*time.Second)
	defer cancelList()
	root, err := rootDir()
	if err != nil {
		return nil, err
	}
	dir, err := os.Open(root)
	if err != nil {
		return nil, err
	}
	defer dir.Close()
	result := make([]Info, 0)
	for len(result) < MaxSessions {
		entries, readErr := dir.ReadDir(128)
		if readErr != nil && readErr != io.EOF {
			return nil, readErr
		}
		for _, entry := range entries {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			if !strings.HasSuffix(entry.Name(), ".json") {
				continue
			}
			id := strings.TrimSuffix(entry.Name(), ".json")
			probe, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
			info, err := Inspect(probe, id)
			cancel()
			if err == nil && info != nil {
				result = append(result, *info)
			}
			// Remove crashed hosts only after the startup grace period. A timeout or
			// incompatible live host is never interpreted as permission to delete it.
			if errors.Is(err, syscall.ECONNREFUSED) || errors.Is(err, os.ErrNotExist) {
				path, socket, pathErr := paths(id)
				if stat, statErr := entry.Info(); pathErr == nil && statErr == nil && time.Since(stat.ModTime()) > 30*time.Second && checkPrivate(path, false) == nil {
					os.Remove(path)
					removeEndpoint(socket)
				}
			}
			if len(result) >= MaxSessions {
				break
			}
		}
		if readErr == io.EOF {
			break
		}
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Created < result[j].Created })
	return result, nil
}
