// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessioncmd

import (
	"bufio"
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/spf13/cobra"
)

func devicesCommand() *cobra.Command {
	return &cobra.Command{Use: "devices", Short: "Manage devices enrolled in this host's relay", Args: cobra.NoArgs, RunE: func(cmd *cobra.Command, args []string) error {
		reader := bufio.NewScanner(os.Stdin)
		for {
			devices, err := sessionhost.RelayDevices()
			if err != nil {
				return err
			}
			fmt.Println("Enrolled relay devices")
			for i, d := range devices {
				fmt.Printf("%d. %s · %s\n", i+1, d.Name, d.ID)
			}
			if len(devices) == 0 {
				fmt.Println("No relay devices are enrolled. SSH devices authenticate through your SSH server.")
				return nil
			}
			fmt.Print("Choose a device number to revoke its relay access, r to refresh, or Enter to exit: ")
			if !reader.Scan() {
				return nil
			}
			choice := strings.TrimSpace(reader.Text())
			if choice == "" {
				return nil
			}
			if choice == "r" {
				continue
			}
			n, err := strconv.Atoi(choice)
			if err != nil || n < 1 || n > len(devices) {
				fmt.Println("Choose a listed device number.")
				continue
			}
			d := devices[n-1]
			fmt.Printf("Revoke %s (%s) and disconnect its active relay sessions? [y/N] ", d.Name, d.ID)
			if !reader.Scan() {
				return nil
			}
			if strings.TrimSpace(reader.Text()) != "y" {
				continue
			}
			if err := sessionhost.RevokeRelayDevice(d.ID); err != nil {
				fmt.Println(err)
			} else {
				fmt.Println("Device revoked.")
			}
		}
	}}
}
