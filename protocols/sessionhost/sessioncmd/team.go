// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessioncmd

import (
	"bufio"
	"context"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/spf13/cobra"
)

func teamCommand() *cobra.Command {
	return &cobra.Command{Use: "team <session-id>", Short: "Manage shared access to this session", Args: cobra.ExactArgs(1), RunE: func(cmd *cobra.Command, args []string) error { return teamMenu(cmd.Context(), args[0]) }}
}

func teamMenu(ctx context.Context, id string) error {
	reader := bufio.NewScanner(os.Stdin)
	prompt := func(label string) string {
		fmt.Print(label + " ")
		if !reader.Scan() {
			return ""
		}
		return strings.TrimSpace(reader.Text())
	}
	fmt.Println("Team access · " + id)
	for {
		roster, err := sessionhost.ManageTeam(ctx, id, sessionhost.TeamCommand{Action: "list"})
		if err != nil {
			return err
		}
		for _, inv := range roster.Invitations {
			fmt.Printf("Invite %s · closed=%t · expires %s\n", inv.ID, inv.Closed, time.UnixMilli(inv.Expires).Format(time.Kitchen))
		}
		for _, m := range roster.Members {
			role := m.Role
			if m.Requested {
				role += " · requests control"
			}
			fmt.Printf("Member %s · %s · %s\n", m.ID, m.Name, role)
		}
		for _, r := range roster.Resources {
			fmt.Printf("%s %s · %s\n", r.Kind, r.ID, r.Title)
		}
		fmt.Println("invite · admit CODE · grant CODE · deny-control CODE · close-applications ID · reclaim · revoke ID · host · command · unshare ID · audit · refresh · quit")
		fields := strings.Fields(prompt(">"))
		if len(fields) == 0 {
			return nil
		}
		action := fields[0]
		cmd := sessionhost.TeamCommand{Action: action}
		if len(fields) > 1 {
			cmd.ID = fields[1]
		}
		switch action {
		case "quit", "q":
			return nil
		case "refresh", "r":
			continue
		case "audit":
			for _, a := range roster.Audit {
				fmt.Printf("%s  %s  %s  %s\n", time.UnixMilli(a.At).Format(time.RFC3339), a.Actor, a.Action, a.Target)
			}
			continue
		case "invite":
			minutes := prompt("Access duration in minutes [15]:")
			cmd.Minutes = 15
			if minutes != "" {
				cmd.Minutes, err = strconv.Atoi(minutes)
				if err != nil {
					fmt.Println("Enter 1–480 minutes.")
					continue
				}
			}
		case "host", "command":
			cmd.Title = prompt("Title:")
			if cmd.Title == "" {
				continue
			}
			cmd.Text = prompt("Host address or command to share with admitted members:")
		case "admit":
			if prompt("Verify this code with the person through a separate channel. Allow read-only access? [y/N]") != "y" {
				continue
			}
		case "grant":
			if prompt("This grants shell input with this session account's privileges and disconnects its previous controller. Grant control? [y/N]") != "y" {
				continue
			}
		case "deny-control", "close-applications", "revoke", "unshare", "reclaim":
		default:
			fmt.Println("Choose an action from the menu.")
			continue
		}
		result, err := sessionhost.ManageTeam(ctx, id, cmd)
		if err != nil {
			fmt.Println(err)
			continue
		}
		if result.CreatedURL != "" {
			u, err := url.Parse(result.CreatedURL)
			if err != nil {
				return err
			}
			fmt.Println("Open locally: " + u.String())
			fmt.Printf("For a remote guest, have them use their own restricted SSH account with TCP forwarding and keep this running:\nssh -N -L 127.0.0.1:%[1]s:127.0.0.1:%[1]s their-user@session-host\nThen open the link and send you the verification code.\n", u.Port())
		} else {
			fmt.Println("Updated.")
		}
	}
}
