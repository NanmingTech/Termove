package sessioncmd

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	sh "github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

func TestRelayPreviewTakeoverInputAndRevocation(t *testing.T) {
	privateHome := t.TempDir()
	t.Setenv("HOME", privateHome)
	t.Setenv("USERPROFILE", privateHome)
	id := uuid.NewString()
	input := make(chan string, 1)
	host, err := sh.Start(id, "test", 80, 24, sh.Callbacks{
		Directory: func() string { return privateHome },
		Input:     func(p []byte) error { input <- string(p); return nil },
		Resize:    func(int, int) error { return nil }, Takeover: func() {}, Terminate: func() {},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer host.Close()
	host.Write([]byte("previous screen\r\n"))
	enrolled, key, err := sh.EnrollRelayDevice("tablet")
	if err != nil {
		t.Fatal(err)
	}
	relay := httptest.NewServer(relayHandler())
	defer relay.Close()
	get := func(path, token string) (*http.Response, error) {
		request, err := http.NewRequestWithContext(context.Background(), http.MethodGet, relay.URL+path, nil)
		if err != nil {
			return nil, err
		}
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		return relay.Client().Do(request)
	}
	response, err := get("/v1/sessions", "")
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 401 {
		t.Fatal("missing device credential accepted")
	}
	response, err = get("/v1/sessions/"+id+"/preview", key)
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != http.StatusOK {
		response.Body.Close()
		t.Fatalf("preview returned %s; the test process needs access to the current user's session endpoint", response.Status)
	}
	var preview struct{ Data string }
	err = json.NewDecoder(response.Body).Decode(&preview)
	response.Body.Close()
	if err != nil || !strings.Contains(preview.Data, "previous screen") {
		t.Fatal("missing preview", err)
	}
	for _, step := range []struct {
		body string
		code int
	}{{`{"op":"status"}`, 200}, {`{"op":"init"}`, 409}, {`{"op":"init","confirmed":true}`, 200}} {
		req, _ := http.NewRequest("POST", relay.URL+"/v1/sessions/"+id+"/git", strings.NewReader(step.body))
		req.Header.Set("Authorization", "Bearer "+key)
		res, e := relay.Client().Do(req)
		if e != nil {
			t.Fatal(e)
		}
		if res.StatusCode != step.code {
			t.Errorf("git response %d, want %d", res.StatusCode, step.code)
		}
		if res.StatusCode == 200 {
			var reply struct{ Error string }
			if json.NewDecoder(res.Body).Decode(&reply) != nil || reply.Error != "" {
				t.Error("git operation failed", reply.Error)
			}
		}
		res.Body.Close()
	}
	info, err := sh.Inspect(context.Background(), id)
	if err != nil || info.Claimed {
		t.Fatal("preview changed controller", err)
	}
	endpoint := "ws" + strings.TrimPrefix(relay.URL, "http") + "/v1/sessions/" + id + "/attach?takeover=true&cols=64&rows=20"
	ws, _, err := websocket.DefaultDialer.Dial(endpoint, http.Header{"Authorization": {"Bearer " + key}})
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()
	ws.SetReadDeadline(time.Now().Add(5 * time.Second))
	var frame struct{ Type, Data, Lease string }
	if err = ws.ReadJSON(&frame); err != nil || frame.Type != "attached" || frame.Lease != "" {
		t.Fatal("invalid initial frame", err)
	}
	if err = ws.WriteJSON(map[string]string{"op": "input", "data": "typed"}); err != nil {
		t.Fatal(err)
	}
	select {
	case typed := <-input:
		if typed != "typed" {
			t.Fatal("wrong input")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("missing input")
	}
	if err = sh.RevokeRelayDevice(enrolled.ID); err != nil {
		t.Fatal(err)
	}
	for {
		if err = ws.ReadJSON(&frame); err != nil {
			break
		}
	}
	response, err = get("/v1/sessions", key)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 401 {
		t.Fatal("revoked device accepted")
	}
}
