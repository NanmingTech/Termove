// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

package sessionhost

import (
	"errors"
	"strings"
)

type DeviceList struct {
	Devices    []RelayDevice `json:"devices"`
	Credential string        `json:"credential,omitempty"`
	EnrolledID string        `json:"enrolledid,omitempty"`
}

func ManageRelayDevices(action, id, name string) (*DeviceList, error) {
	devices, err := RelayDevices()
	if err != nil {
		return nil, err
	}
	result := &DeviceList{Devices: devices}
	switch action {
	case "list":
	case "enroll":
		if len(strings.TrimSpace(name)) == 0 || len(name) > 128 {
			return nil, errors.New("choose a device name of up to 128 bytes")
		}
		device, credential, err := EnrollRelayDevice(name)
		if err != nil {
			return nil, err
		}
		result.Devices = append(result.Devices, device)
		result.Credential = credential
		result.EnrolledID = device.ID
	case "revoke":
		if err := RevokeRelayDevice(id); err != nil {
			return nil, err
		}
		result.Devices = []RelayDevice{}
		for _, d := range devices {
			if d.ID != id {
				result.Devices = append(result.Devices, d)
			}
		}
	default:
		return nil, errors.New("unknown device action")
	}
	return result, nil
}
