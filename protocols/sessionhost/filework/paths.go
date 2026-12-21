// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package filework

import (
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"unicode"
)

func Platform() string {
	if runtime.GOOS == "windows" {
		return "windows"
	}
	return "posix"
}

func AvailableDrives() []string {
	if runtime.GOOS != "windows" {
		return nil
	}
	return DetectWindowsDrives(func(root string) bool {
		info, err := os.Stat(root)
		return err == nil && info.IsDir()
	})
}

func DetectWindowsDrives(exists func(root string) bool) []string {
	var drives []string
	for letter := 'A'; letter <= 'Z'; letter++ {
		drive := string(letter) + ":"
		if exists(drive + `\`) {
			drives = append(drives, drive)
		}
	}
	return drives
}

func IsWindowsDriveLetter(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z')
}

func HasWindowsDrivePrefix(p string) bool {
	if len(p) >= 3 && p[0] == '/' && IsWindowsDriveLetter(p[1]) && p[2] == ':' {
		return len(p) == 3 || p[3] == '/' || p[3] == '\\'
	}
	if len(p) >= 2 && IsWindowsDriveLetter(p[0]) && p[1] == ':' {
		return len(p) == 2 || p[2] == '/' || p[2] == '\\'
	}
	return false
}

func NormalizeWindowsPath(raw, home string) (string, error) {
	if strings.IndexByte(raw, 0) >= 0 {
		return "", errors.New("invalid")
	}
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "~" {
		if home == "" {
			return `C:\`, nil
		}
		return cleanWindowsAbs(home), nil
	}
	if strings.HasPrefix(trimmed, "~/") || strings.HasPrefix(trimmed, `~\`) {
		rel := strings.ReplaceAll(trimmed[2:], "/", `\`)
		rel = strings.TrimLeft(rel, `\`)
		if rel == "" {
			return cleanWindowsAbs(home), nil
		}
		cleanedRel := cleanWindowsRel(rel)
		if cleanedRel == ".." || strings.HasPrefix(cleanedRel, `..\`) {
			return "", errors.New("invalid")
		}
		return cleanWindowsAbs(cleanWindowsAbs(home) + `\` + cleanedRel), nil
	}
	if len(trimmed) >= 3 && trimmed[0] == '/' && IsWindowsDriveLetter(trimmed[1]) && trimmed[2] == ':' && (len(trimmed) == 3 || trimmed[3] == '/' || trimmed[3] == '\\') {
		trimmed = trimmed[1:]
	}
	if len(trimmed) >= 2 && IsWindowsDriveLetter(trimmed[0]) && trimmed[1] == ':' {
		drive := strings.ToUpper(trimmed[:1]) + ":"
		rest := strings.ReplaceAll(trimmed[2:], "/", `\`)
		if rest == "" || rest == `\` {
			return drive + `\`, nil
		}
		if !strings.HasPrefix(rest, `\`) {
			rest = `\` + rest
		}
		return cleanWindowsDrivePath(drive, rest), nil
	}
	if strings.HasPrefix(trimmed, `\\`) || strings.HasPrefix(trimmed, `//`) {
		unc := strings.ReplaceAll(trimmed, "/", `\`)
		return cleanWindowsUNC(unc), nil
	}
	if strings.HasPrefix(trimmed, `/`) || strings.HasPrefix(trimmed, `\`) {
		baseDrive := "C:"
		if len(home) >= 2 && IsWindowsDriveLetter(home[0]) && home[1] == ':' {
			baseDrive = strings.ToUpper(home[:1]) + ":"
		}
		return cleanWindowsDrivePath(baseDrive, strings.ReplaceAll(trimmed, "/", `\`)), nil
	}
	cleanedRel := cleanWindowsRel(strings.ReplaceAll(trimmed, "/", `\`))
	if cleanedRel == ".." || strings.HasPrefix(cleanedRel, `..\`) {
		return "", errors.New("invalid")
	}
	base := cleanWindowsAbs(home)
	if cleanedRel == "" {
		return base, nil
	}
	return cleanWindowsAbs(base + `\` + cleanedRel), nil
}

func cleanWindowsRel(rel string) string {
	parts := strings.Split(strings.ReplaceAll(rel, "/", `\`), `\`)
	var out []string
	for _, part := range parts {
		if part == "" || part == "." {
			continue
		}
		if part == ".." {
			if len(out) > 0 && out[len(out)-1] != ".." {
				out = out[:len(out)-1]
			} else {
				out = append(out, "..")
			}
			continue
		}
		out = append(out, part)
	}
	return strings.Join(out, `\`)
}

func cleanWindowsDrivePath(drive, rest string) string {
	parts := strings.Split(strings.ReplaceAll(rest, "/", `\`), `\`)
	var out []string
	for _, part := range parts {
		if part == "" || part == "." {
			continue
		}
		if part == ".." {
			if len(out) > 0 {
				out = out[:len(out)-1]
			}
			continue
		}
		out = append(out, part)
	}
	if len(out) == 0 {
		return drive + `\`
	}
	return drive + `\` + strings.Join(out, `\`)
}

func cleanWindowsUNC(unc string) string {
	trimmed := strings.TrimLeft(strings.ReplaceAll(unc, "/", `\`), `\`)
	parts := strings.Split(trimmed, `\`)
	if len(parts) < 2 {
		return `\\` + trimmed
	}
	prefix := `\\` + parts[0] + `\` + parts[1]
	var out []string
	for _, part := range parts[2:] {
		if part == "" || part == "." {
			continue
		}
		if part == ".." {
			if len(out) > 0 {
				out = out[:len(out)-1]
			}
			continue
		}
		out = append(out, part)
	}
	if len(out) == 0 {
		return prefix
	}
	return prefix + `\` + strings.Join(out, `\`)
}

func cleanWindowsAbs(p string) string {
	p = strings.ReplaceAll(strings.TrimSpace(p), "/", `\`)
	if len(p) >= 2 && IsWindowsDriveLetter(p[0]) && p[1] == ':' {
		return cleanWindowsDrivePath(strings.ToUpper(p[:1])+":", p[2:])
	}
	if strings.HasPrefix(p, `\\`) {
		return cleanWindowsUNC(p)
	}
	return cleanWindowsDrivePath("C:", `\`+p)
}

func ResolvePathForOS(raw, home, goos string) (string, error) {
	if strings.IndexByte(raw, 0) >= 0 {
		return "", errors.New("invalid")
	}
	if goos == "windows" {
		return NormalizeWindowsPath(raw, home)
	}
	trimmed := strings.TrimSpace(raw)
	if home == "" {
		home = "/"
	}
	if trimmed == "" || trimmed == "~" {
		return path.Clean(home), nil
	}
	if strings.HasPrefix(trimmed, "~/") {
		rel := path.Clean(strings.TrimLeft(trimmed[2:], "/"))
		if rel == "." {
			return path.Clean(home), nil
		}
		if rel == ".." || strings.HasPrefix(rel, "../") {
			return "", errors.New("invalid")
		}
		return path.Join(home, rel), nil
	}
	if !strings.HasPrefix(trimmed, "/") {
		rel := path.Clean(trimmed)
		if rel == ".." || strings.HasPrefix(rel, "../") {
			return "", errors.New("invalid")
		}
		if rel == "." {
			return path.Clean(home), nil
		}
		return path.Join(home, rel), nil
	}
	return path.Clean(trimmed), nil
}

func isProtectedInternalPath(resolved, home, goos string) bool {
	if home == "" || resolved == "" {
		return false
	}
	var protected string
	if goos == "windows" {
		protected = strings.ToLower(cleanWindowsAbs(cleanWindowsAbs(home) + `\.termove\sessions-v1`))
		cand := strings.ToLower(cleanWindowsAbs(resolved))
		return cand == protected || strings.HasPrefix(cand, protected+`\`)
	}
	protected = path.Join(path.Clean(home), ".termove", "sessions-v1")
	cand := path.Clean(resolved)
	return cand == protected || strings.HasPrefix(cand, protected+"/")
}

func ResolvePath(raw string) (string, string, error) {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		if runtime.GOOS == "windows" {
			home = `C:\`
		} else {
			home = "/"
		}
	}
	home = filepath.Clean(home)
	resolved, err := ResolvePathForOS(raw, home, runtime.GOOS)
	if err != nil {
		return "", home, err
	}
	if isProtectedInternalPath(resolved, home, runtime.GOOS) {
		return "", home, errors.New("permission")
	}
	if realPath, evalErr := filepath.EvalSymlinks(resolved); evalErr == nil && isProtectedInternalPath(realPath, home, runtime.GOOS) {
		return "", home, errors.New("permission")
	}
	return resolved, home, nil
}

func ParentPathForOS(cleanPath, goos string) string {
	if goos == "windows" {
		norm := cleanWindowsAbs(cleanPath)
		if len(norm) == 3 && IsWindowsDriveLetter(norm[0]) && norm[1] == ':' && norm[2] == '\\' {
			return ""
		}
		if strings.HasPrefix(norm, `\\`) {
			parts := strings.Split(strings.TrimLeft(norm, `\`), `\`)
			if len(parts) <= 2 {
				return ""
			}
			if len(parts) == 3 {
				return `\\` + parts[0] + `\` + parts[1]
			}
			return `\\` + strings.Join(parts[:len(parts)-1], `\`)
		}
		idx := strings.LastIndex(norm, `\`)
		if idx <= 2 {
			return norm[:3]
		}
		return norm[:idx]
	}
	norm := path.Clean(cleanPath)
	if norm == "/" || norm == "." || norm == "" {
		return ""
	}
	return path.Dir(norm)
}

func BaseNameForOS(cleanPath, goos string) string {
	if goos == "windows" {
		norm := cleanWindowsAbs(cleanPath)
		if len(norm) == 3 && IsWindowsDriveLetter(norm[0]) && norm[1] == ':' && norm[2] == '\\' {
			return norm[:2]
		}
		idx := strings.LastIndex(norm, `\`)
		if idx >= 0 && idx+1 < len(norm) {
			return norm[idx+1:]
		}
		return norm
	}
	norm := path.Clean(cleanPath)
	if norm == "/" {
		return "/"
	}
	return path.Base(norm)
}

func JoinPathForOS(dirPath, name, goos string) string {
	if goos == "windows" {
		norm := cleanWindowsAbs(dirPath)
		if strings.HasSuffix(norm, `\`) {
			return norm + name
		}
		return norm + `\` + name
	}
	return path.Join(dirPath, name)
}

func ValidateSingleName(name string) error {
	if name == "" || name == "." || name == ".." || len(name) > 255 {
		return errors.New("invalid")
	}
	if strings.ContainsAny(name, `/\:`) || strings.IndexByte(name, 0) >= 0 {
		return errors.New("invalid")
	}
	for _, r := range name {
		if unicode.IsControl(r) {
			return errors.New("invalid")
		}
	}
	if runtime.GOOS == "windows" {
		if strings.ContainsAny(name, `<>"|?*`) {
			return errors.New("invalid")
		}
		trimmed := strings.TrimRight(name, ". ")
		if trimmed == "" || trimmed != name {
			return errors.New("invalid")
		}
		stem := strings.ToUpper(trimmed)
		if dot := strings.IndexByte(stem, '.'); dot >= 0 {
			stem = stem[:dot]
		}
		switch stem {
		case "CON", "PRN", "AUX", "NUL",
			"COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
			"LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9":
			return errors.New("invalid")
		}
	}
	return nil
}

func SuggestNonCollidingName(name string, exists func(candidate string) bool) string {
	stem := name
	ext := ""
	if dot := strings.LastIndexByte(name, '.'); dot > 0 {
		stem = name[:dot]
		ext = name[dot:]
	}
	for i := 1; i <= 9999; i++ {
		candidate := fmt.Sprintf("%s (%d)%s", stem, i, ext)
		if !exists(candidate) {
			return candidate
		}
	}
	return name + ".copy"
}
