// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

type RelayDevice struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type relayCredential struct {
	RelayDevice
	Digest string `json:"digest"`
}

func devicesDir() (string, error) {
	root, err := rootDir()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(root, "relay-devices")
	if err = makePrivateDir(dir); err != nil {
		return "", err
	}
	return dir, checkPrivate(dir, true)
}
func deviceFile(id string) (string, error) {
	parsed, err := uuid.Parse(id)
	if err != nil || parsed.String() != id {
		return "", fmt.Errorf("invalid device ID")
	}
	dir, err := devicesDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, id+".json"), nil
}

func EnrollRelayDevice(name string) (RelayDevice, string, error) {
	device := RelayDevice{ID: uuid.NewString(), Name: cleanLabel(name)}
	if strings.TrimSpace(device.Name) == "" {
		return device, "", fmt.Errorf("enter a device name")
	}
	file, err := deviceFile(device.ID)
	if err != nil {
		return device, "", err
	}
	key, err := token()
	if err != nil {
		return device, "", err
	}
	digest := sha256.Sum256([]byte(key))
	f, err := os.OpenFile(file, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return device, "", err
	}
	err = json.NewEncoder(f).Encode(relayCredential{device, hex.EncodeToString(digest[:])})
	closeErr := f.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		os.Remove(file)
		return device, "", err
	}
	return device, device.ID + "." + key, nil
}
var relayUploadsMu sync.Mutex

func deviceUploadsDir() (string, error) {
	root, err := rootDir()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(root, "relay-uploads")
	if err = makePrivateDir(dir); err != nil {
		return "", err
	}
	return dir, checkPrivate(dir, true)
}

func deviceUploadsFile(id string) (string, error) {
	parsed, err := uuid.Parse(id)
	if err != nil || parsed.String() != id {
		return "", fmt.Errorf("invalid device ID")
	}
	dir, err := deviceUploadsDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, id+".json"), nil
}

func IsRelayDeviceEnrolled(id string) bool {
	if id == "" {
		return false
	}
	r, err := readRelayDevice(id)
	return err == nil && r.ID == id
}

func RegisterRelayDeviceUpload(id, partPath string) {
	if id == "" || partPath == "" {
		return
	}
	relayUploadsMu.Lock()
	defer relayUploadsMu.Unlock()
	file, err := deviceUploadsFile(id)
	if err != nil {
		return
	}
	var paths []string
	if data, rErr := os.ReadFile(file); rErr == nil {
		_ = json.Unmarshal(data, &paths)
	}
	for _, existing := range paths {
		if existing == partPath {
			return
		}
	}
	paths = append(paths, partPath)
	if raw, mErr := json.Marshal(paths); mErr == nil {
		_ = os.WriteFile(file, raw, 0600)
	}
}

func UnregisterRelayDeviceUpload(id, partPath string) {
	if id == "" || partPath == "" {
		return
	}
	relayUploadsMu.Lock()
	defer relayUploadsMu.Unlock()
	file, err := deviceUploadsFile(id)
	if err != nil {
		return
	}
	var paths []string
	if data, rErr := os.ReadFile(file); rErr == nil {
		_ = json.Unmarshal(data, &paths)
	}
	if len(paths) == 0 {
		return
	}
	kept := paths[:0]
	for _, p := range paths {
		if p != partPath {
			kept = append(kept, p)
		}
	}
	if len(kept) == 0 {
		_ = os.Remove(file)
		return
	}
	if raw, mErr := json.Marshal(kept); mErr == nil {
		_ = os.WriteFile(file, raw, 0600)
	}
}

func CleanupRelayDeviceUploads(id string) {
	if id == "" {
		return
	}
	relayUploadsMu.Lock()
	defer relayUploadsMu.Unlock()
	file, err := deviceUploadsFile(id)
	if err != nil {
		return
	}
	var paths []string
	if data, rErr := os.ReadFile(file); rErr == nil {
		_ = json.Unmarshal(data, &paths)
	}
	for _, p := range paths {
		base := filepath.Base(p)
		if strings.HasPrefix(base, ".termove-upload-") && strings.HasSuffix(base, ".part") {
			_ = os.Remove(p)
		}
	}
	_ = os.Remove(file)
}

func RevokeRelayDevice(id string) error {
	file, err := deviceFile(id)
	if err != nil {
		return err
	}
	removeErr := os.Remove(file)
	CleanupRelayDeviceUploads(id)
	return removeErr
}
func readRelayDevice(id string) (relayCredential, error) {
	var record relayCredential
	file, err := deviceFile(id)
	if err != nil {
		return record, err
	}
	if err = checkPrivate(file, false); err != nil {
		return record, err
	}
	data, err := os.ReadFile(file)
	if err != nil {
		return record, err
	}
	err = json.Unmarshal(data, &record)
	return record, err
}
func RelayDevices() ([]RelayDevice, error) {
	dir, err := devicesDir()
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	result := []RelayDevice{}
	for _, e := range entries {
		if !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		r, err := readRelayDevice(strings.TrimSuffix(e.Name(), ".json"))
		if err == nil {
			result = append(result, r.RelayDevice)
		}
	}
	return result, nil
}
func AuthenticateRelayDevice(credential string) (RelayDevice, bool) {
	id, key, ok := strings.Cut(credential, ".")
	if !ok || len(key) != 64 {
		return RelayDevice{}, false
	}
	r, err := readRelayDevice(id)
	if err != nil || r.ID != id {
		return RelayDevice{}, false
	}
	digest := sha256.Sum256([]byte(key))
	return r.RelayDevice, subtle.ConstantTimeCompare([]byte(r.Digest), []byte(hex.EncodeToString(digest[:]))) == 1
}
