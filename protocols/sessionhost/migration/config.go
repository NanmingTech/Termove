// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package migration

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var savedAlias = regexp.MustCompile("^(?:waddle|termbay)-session-[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}(-jump)?$")

func renameAlias(alias string) string {
	if savedAlias.MatchString(alias) {
		return "termove" + alias[strings.IndexByte(alias, '-'):]
	}
	return alias
}

func migrateConnections(root string) error {
	path := filepath.Join(root, "connections.json")
	info, err := stat(path)
	if err != nil || info == nil || !info.Mode().IsRegular() {
		return err
	}
	original, err := os.ReadFile(path)
	if err != nil || (!bytes.Contains(original, []byte("waddle")) && !bytes.Contains(original, []byte("termbay"))) {
		return err
	}
	var hosts map[string]map[string]json.RawMessage
	if err := json.Unmarshal(original, &hosts); err != nil {
		return err
	}
	changed := false
	for alias, config := range hosts {
		renamed := renameAlias(alias)
		if renamed != alias {
			if _, exists := hosts[renamed]; exists {
				return fmt.Errorf("duplicate saved SSH host %s", renamed)
			}
			hosts[renamed] = config
			delete(hosts, alias)
			changed = true
		}
		var jumps []string
		if json.Unmarshal(config["ssh:proxyjump"], &jumps) == nil {
			for i, jump := range jumps {
				if next := renameAlias(jump); next != jump {
					jumps[i] = next
					config["ssh:proxyjump"], _ = json.Marshal(jumps)
					changed = true
				}
			}
		}
		var helper string
		if json.Unmarshal(config["conn:wshpath"], &helper) == nil && (helper == "~/.termbay/bin/wsh" || helper == "~/.waddle/bin/wsh") {
			config["conn:wshpath"] = json.RawMessage(`"~/.termove/bin/wsh"`)
			changed = true
		}
	}
	if !changed {
		return nil
	}
	data, err := json.MarshalIndent(hosts, "", "  ")
	if err != nil {
		return err
	}
	stage, err := os.CreateTemp(root, ".connections-")
	if err != nil {
		return err
	}
	defer os.Remove(stage.Name())
	if _, err := stage.Write(append(data, '\n')); err != nil {
		stage.Close()
		return err
	}
	if err := stage.Close(); err != nil {
		return err
	}
	return os.Rename(stage.Name(), path)
}
