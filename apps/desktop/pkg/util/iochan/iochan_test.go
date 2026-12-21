// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package iochan_test

import (
	"context"
	"io"
	"sync"
	"testing"
	"time"

	"github.com/NanmingTech/Termove/apps/desktop/pkg/util/iochan"
)

const (
	buflen = 1024
)

func TestIochan_Basic(t *testing.T) {
	// Write the packet to the source pipe from a goroutine
	srcPipeReader, srcPipeWriter := io.Pipe()
	packet := []byte("hello world")
	go func() {
		_, _ = srcPipeWriter.Write(packet)
		_ = srcPipeWriter.Close()
	}()

	// Initialize the reader channel
	readerDone := make(chan struct{})
	var readerOnce sync.Once
	readerChanCallback := func() {
		_ = srcPipeReader.Close()
		readerOnce.Do(func() {
			close(readerDone)
		})
	}
	defer readerChanCallback() // Ensure resources are cleaned up
	ioch := iochan.ReaderChan(context.TODO(), srcPipeReader, buflen, readerChanCallback)

	// Initialize the destination pipe and the writer channel
	destPipeReader, destPipeWriter := io.Pipe()
	writerDone := make(chan struct{})
	var writerOnce sync.Once
	writerChanCallback := func() {
		_ = destPipeReader.Close()
		_ = destPipeWriter.Close()
		writerOnce.Do(func() {
			close(writerDone)
		})
	}
	defer writerChanCallback() // Ensure resources are cleaned up
	iochan.WriterChan(context.TODO(), destPipeWriter, ioch, writerChanCallback, func(err error) {})

	// Read the packet from the destination pipe and compare it to the original packet
	buf := make([]byte, buflen)
	n, err := destPipeReader.Read(buf)
	if err != nil {
		t.Fatalf("Read failed: %v", err)
	}
	if n != len(packet) {
		t.Fatalf("Read length mismatch: %d != %d", n, len(packet))
	}
	if string(buf[:n]) != string(packet) {
		t.Fatalf("Read data mismatch: %s != %s", buf[:n], packet)
	}

	timeout := time.NewTimer(2 * time.Second)
	defer timeout.Stop()
	select {
	case <-readerDone:
	case <-timeout.C:
		t.Fatalf("ReaderChan callback not called")
	}
	select {
	case <-writerDone:
	case <-timeout.C:
		t.Fatalf("WriterChan callback not called")
	}
}
