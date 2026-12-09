// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package wcore

import (
	"testing"

	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/waveobj"
)

func TestDefaultLayoutsStartWithFiles(t *testing.T) {
	for name, layout := range map[string]PortableLayout{"starter": GetStarterLayout(), "new-tab": GetNewTabLayout()} {
		t.Run(name, func(t *testing.T) {
			if len(layout) < 2 || layout[0].BlockDef.Meta[waveobj.MetaKey_View] != "preview" || layout[0].BlockDef.Meta[waveobj.MetaKey_File] != "~" {
				t.Fatal("default layout must begin with the home file browser")
			}
			if len(layout[0].IndexArr) != 1 || layout[0].IndexArr[0] != 0 {
				t.Fatal("files must occupy the first root column")
			}
			files, focused := 0, 0
			for _, item := range layout {
				if item.BlockDef.Meta[waveobj.MetaKey_View] == "preview" {
					files++
				}
				if item.Focused {
					focused++
					if item.BlockDef.Meta[waveobj.MetaKey_View] != "term" {
						t.Fatal("the terminal must retain initial keyboard focus")
					}
				}
			}
			if files != 1 || focused != 1 {
				t.Fatalf("expected one files pane and one focused terminal, got %d and %d", files, focused)
			}
		})
	}
}
