// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessioncmd

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/NanmingTech/Termove/protocols/sessionhost/migration"
	"github.com/google/uuid"
	"github.com/spf13/cobra"
)

func Command(report func(string, bool)) *cobra.Command {
	var sessionProtocol int
	group := &cobra.Command{Use: "session", Short: "Persistent sessions on this host; accessible through SSH", PersistentPreRunE: func(*cobra.Command, []string) error {
		if sessionProtocol != sessionhost.Version {
			return fmt.Errorf("unsupported session protocol; update Termove on the host")
		}
		return migration.Host()
	}}
	group.PersistentFlags().IntVar(&sessionProtocol, "protocol", sessionhost.Version, "session protocol version")
	list := &cobra.Command{Use: "list", Args: cobra.NoArgs, Short: "List this account's sessions", RunE: func(cmd *cobra.Command, args []string) error {
		items, err := sessionhost.List(cmd.Context())
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(items)
	}}
	var name, cwd string
	newCmd := &cobra.Command{Use: "new", Args: cobra.NoArgs, Short: "Start a persistent local shell", RunE: func(cmd *cobra.Command, args []string) error {
		exe, err := os.Executable()
		if err != nil {
			return err
		}
		info, err := sessionhost.Launch(cmd.Context(), exe, name, cwd)
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(info)
	}}
	newCmd.Flags().StringVar(&name, "name", "Shell", "session name")
	newCmd.Flags().StringVar(&cwd, "cwd", "", "working directory (defaults to home)")
	var takeover bool
	var device string
	attach := &cobra.Command{Use: "attach <id>", Args: cobra.ExactArgs(1), Short: "Connect to a session; Ctrl+] then d disconnects", RunE: func(cmd *cobra.Command, args []string) error {
		return sessionAttach(cmd.Context(), args[0], device, takeover)
	}}
	attach.Flags().BoolVar(&takeover, "takeover", false, "explicitly transfer control from another device")
	attach.Flags().StringVar(&device, "device", "Termove", "device label")
	history := &cobra.Command{Use: "history <id>", Args: cobra.ExactArgs(1), Short: "Show bounded recent output", RunE: func(cmd *cobra.Command, args []string) error { return sessionHistory(cmd.Context(), args[0]) }}
	endCmd := &cobra.Command{Use: "end <id>", Args: cobra.ExactArgs(1), Short: "Terminate a persistent session by ID", RunE: func(cmd *cobra.Command, args []string) error {
		if _, err := uuid.Parse(args[0]); err != nil {
			return fmt.Errorf("invalid session ID")
		}
		info, err := sessionhost.OwnerTask(cmd.Context(), args[0], "end")
		if err != nil {
			return err
		}
		return json.NewEncoder(os.Stdout).Encode(info)
	}}
	preview := &cobra.Command{Use: "preview <id>", Args: cobra.ExactArgs(1), Short: "Preview a task before taking control", RunE: func(cmd *cobra.Command, args []string) error {
		info, err := sessionhost.Inspect(cmd.Context(), args[0])
		if err != nil {
			return err
		}
		fmt.Printf("%s · %s\n", info.Name, info.ID)
		if info.Device != "" {
			fmt.Printf("控制设备 / Controller: %s\n", info.Device)
		}
		if err := sessionHistory(cmd.Context(), info.ID); err != nil {
			return err
		}
		if !info.Running {
			fmt.Println("任务已结束 / Session ended")
			return nil
		}
		fmt.Print("\n接管此会话？输入 y 确认，其他输入返回 / Take over this session? [y/N] ")
		answer, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil || strings.TrimSpace(answer) != "y" {
			return nil
		}
		return sessionAttach(cmd.Context(), info.ID, device, true)
	}}
	preview.Flags().StringVar(&device, "device", "Termove", "device label")
	menu := &cobra.Command{Use: "menu", Args: cobra.NoArgs, Short: "Browse, create and take over sessions", RunE: func(cmd *cobra.Command, args []string) error { return sessionMenu(cmd.Context()) }}
	var serveID, serveName, serveCwd string
	serve := &cobra.Command{Use: "serve", Hidden: true, Args: cobra.NoArgs, RunE: func(*cobra.Command, []string) error {
		if _, err := uuid.Parse(serveID); err != nil {
			return fmt.Errorf("invalid session ID")
		}
		ready := readinessFile()
		if _, err := ready.Stat(); err != nil {
			return err
		}
		return sessionhost.RunStandalone(serveID, serveName, serveCwd, ready)
	}}
	serve.Flags().StringVar(&serveID, "id", "", "session ID")
	serve.Flags().StringVar(&serveName, "name", "Shell", "session name")
	serve.Flags().StringVar(&serveCwd, "cwd", "", "working directory")
	for _, command := range []*cobra.Command{list, newCmd, attach, history, endCmd, menu} {
		run, activity := command.RunE, "session:"+command.Name()
		command.RunE = func(cmd *cobra.Command, args []string) (err error) {
			// No GUI RPC is initialized here: plain SSH sessions remain independent
			// of a running desktop. sendActivity is a no-op without an RPC client.
			defer func() { report(activity, err == nil) }()
			return run(cmd, args)
		}
	}
	group.AddCommand(list, newCmd, attach, history, endCmd, preview, menu, serve)
	group.AddCommand(gitCommand(), filesCommand(), relayCommand(), teamCommand(), devicesCommand())
	return group
}

func sessionHistory(ctx context.Context, id string) error {
	c, err := sessionhost.Dial(ctx, id, sessionhost.Request{Op: "history"})
	if err != nil {
		return err
	}
	defer c.Conn.Close()
	event, err := c.Read()
	if err != nil {
		return err
	}
	fmt.Print(event.Data)
	return nil
}

func sessionMenu(ctx context.Context) error {
	reader := bufio.NewReader(os.Stdin)
	for {
		items, err := sessionhost.List(ctx)
		if err != nil {
			return err
		}
		fmt.Print("\r\nTermove · 此主机的持久会话 / Sessions on this host\r\n")
		for i, item := range items {
			state := "运行中 / running"
			if !item.Running {
				state = "已结束 / ended"
			}
			fmt.Printf("  %d  %s  [%s] %s\r\n", i+1, item.Name, state, item.Device)
		}
		if len(items) == 0 {
			fmt.Print("  暂无会话 / No sessions\r\n")
		}
		fmt.Print("\r\n数字: 接管 / take over · n: 新建 / new · h 数字: 历史 / history\r\nk 数字: 结束任务 / end task · r: 刷新 / refresh · q: 断开 / disconnect\r\n> ")
		line, err := reader.ReadString('\n')
		if err != nil {
			return nil
		}
		fields := strings.Fields(line)
		if len(fields) == 0 {
			continue
		}
		op := fields[0]
		if op == "q" {
			return nil
		}
		if op == "r" {
			continue
		}
		if op == "n" {
			exe, err := os.Executable()
			if err != nil {
				return err
			}
			info, err := sessionhost.Launch(ctx, exe, "Shell", "")
			if err == nil {
				err = sessionAttach(ctx, info.ID, "Termove mobile / SSH", true)
			}
			if err != nil {
				fmt.Printf("\r\n%s\r\n", err)
			}
			continue
		}
		number := op
		if (op == "h" || op == "k") && len(fields) == 2 {
			number = fields[1]
		}
		n, err := strconv.Atoi(number)
		if err != nil || n < 1 || n > len(items) {
			fmt.Print("请选择有效的会话 / Choose a listed session\r\n")
			continue
		}
		item := items[n-1]
		if op == "h" {
			err = sessionHistory(ctx, item.ID)
		} else {
			if op == "k" {
				fmt.Printf("结束 %s？输入 end 确认 / Type end to terminate: ", item.Name)
				answer, e := reader.ReadString('\n')
				if e != nil {
					return nil
				}
				if strings.TrimSpace(answer) != "end" {
					continue
				}
			} else if item.Device != "" || !item.Claimed {
				fmt.Print("将从原设备接管；原设备不会自动抢回。输入 y 继续 / Take over? y: ")
				answer, e := reader.ReadString('\n')
				if e != nil {
					return nil
				}
				if strings.TrimSpace(answer) != "y" {
					continue
				}
			}
			if op == "k" {
				_, err = sessionhost.OwnerTask(ctx, item.ID, "end")
			} else {
				err = sessionAttach(ctx, item.ID, "Termove mobile / SSH", true)
			}
		}
		if err != nil {
			fmt.Printf("\r\n%s\r\n", err)
		}
		if op == "h" {
			fmt.Print("\r\n按回车返回 / Enter to return: ")
			if _, err := reader.ReadString('\n'); err != nil {
				return nil
			}
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(20 * time.Millisecond):
		}
	}
}
