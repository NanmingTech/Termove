package sessionhost

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestManagedPhoneIsIndividuallyRevocable(t *testing.T) {
	root := t.TempDir()
	t.Setenv("HOME", root)
	t.Setenv("USERPROFILE", root)
	first, err := ManageRelayDevices("enroll", "", "Android phone")
	if err != nil {
		t.Fatal(err)
	}
	second, err := ManageRelayDevices("enroll", "", "Tablet")
	if err != nil {
		t.Fatal(err)
	}
	list, err := ManageRelayDevices("list", "", "")
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(list)
	if len(list.Devices) != 2 || list.Credential != "" || strings.Contains(string(data), first.Credential) {
		t.Fatal("unexpected registry response")
	}
	if _, ok := AuthenticateRelayDevice(first.Credential); !ok {
		t.Fatal("enrollment failed")
	}
	if _, err := ManageRelayDevices("revoke", first.EnrolledID, ""); err != nil {
		t.Fatal(err)
	}
	if _, ok := AuthenticateRelayDevice(first.Credential); ok {
		t.Fatal("removed phone authenticated")
	}
	if _, ok := AuthenticateRelayDevice(second.Credential); !ok {
		t.Fatal("other device authorization changed")
	}
}
