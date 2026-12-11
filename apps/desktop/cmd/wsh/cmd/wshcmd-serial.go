// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"fmt"
	"io"
	"os"

	"github.com/spf13/cobra"
	"go.bug.st/serial"
	"golang.org/x/term"
)

// serial runs independently of the app's RPC connection so closing its terminal
// always closes the serial handle, including when the device is unplugged.
func init() {
	var baud int
	command := &cobra.Command{Use: "serial <device>", Short: "Open an 8N1 serial terminal; Ctrl+] disconnects", Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, args []string) error {
		if baud <= 0 || baud > 4000000 {
			return fmt.Errorf("unsupported baud rate %d", baud)
		}
		port, err := serial.Open(args[0], &serial.Mode{BaudRate: baud, DataBits: 8, Parity: serial.NoParity, StopBits: serial.OneStopBit})
		if err != nil {
			return fmt.Errorf("open serial device %s: %w", args[0], err)
		}
		defer port.Close()
		fd := int(os.Stdin.Fd())
		if term.IsTerminal(fd) {
			fmt.Fprintf(os.Stderr, "Connected to %s at %d baud (8N1). Ctrl+] disconnects.\n", args[0], baud)
			old, err := term.MakeRaw(fd)
			if err != nil {
				return err
			}
			defer term.Restore(fd, old)
		}
		ended := make(chan error, 2)
		go func() { _, err := io.Copy(os.Stdout, port); ended <- err }()
		go func() {
			block := make([]byte, 2048)
			for {
				n, err := os.Stdin.Read(block)
				terminator := bytes.IndexByte(block[:n], 29)
				if terminator >= 0 {
					n = terminator
				}
				if n > 0 {
					if _, writeErr := port.Write(block[:n]); writeErr != nil {
						ended <- writeErr
						return
					}
				}
				if terminator >= 0 || err == io.EOF {
					ended <- nil
					return
				}
				if err != nil {
					ended <- err
					return
				}
			}
		}()
		select {
		case err := <-ended:
			return err
		case <-cmd.Context().Done():
			return cmd.Context().Err()
		}
	}}
	command.Flags().IntVar(&baud, "baud", 115200, "serial baud rate")
	rootCmd.AddCommand(command)
}
