package sessioncmd

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	sh "github.com/NanmingTech/Termove/protocols/sessionhost"
	"github.com/NanmingTech/Termove/protocols/sessionhost/gitwork"
	"github.com/spf13/cobra"
)

func sessionGit(ctx context.Context, id string, q gitwork.Request) (json.RawMessage, error) {
	c, e := sh.Dial(ctx, id, sh.Request{Op: "git", Git: &q})
	if e != nil {
		return nil, e
	}
	defer c.Conn.Close()
	stop := context.AfterFunc(ctx, func() { c.Conn.Close() })
	defer stop()
	c.Conn.SetReadDeadline(time.Now().Add(125 * time.Second))
	event, e := c.Read()
	if e != nil || event.Type != "git" || event.Git == nil {
		return nil, errors.New("session workspace unavailable")
	}
	return event.Git, nil
}
func relayGit(w http.ResponseWriter, r *http.Request, id string) {
	if r.Header.Get("Origin") != "" {
		http.Error(w, "native client required", 403)
		return
	}
	var q gitwork.Request
	if e := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&q); e != nil {
		http.Error(w, "invalid request", 400)
		return
	}
	if !q.ReadOnly() && !q.Confirmed {
		http.Error(w, "confirmation required", 409)
		return
	}
	data, e := sessionGit(r.Context(), id, q)
	if e != nil {
		http.Error(w, "session unavailable", 404)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.Write(data)
}
func gitCommand() *cobra.Command {
	return &cobra.Command{Use: "git [session-id]", Short: "Run a source control request supplied on stdin", Args: cobra.MaximumNArgs(1), RunE: func(cmd *cobra.Command, args []string) error {
		var q gitwork.Request
		if e := json.NewDecoder(io.LimitReader(cmd.InOrStdin(), 1<<20)).Decode(&q); e != nil {
			return errors.New("invalid request")
		}
		if len(args) > 0 {
			data, e := sessionGit(cmd.Context(), args[0], q)
			if e != nil {
				return e
			}
			return json.NewEncoder(cmd.OutOrStdout()).Encode(data)
		}
		if q.Cwd == "" {
			q.Cwd = "~"
		}
		return json.NewEncoder(cmd.OutOrStdout()).Encode(gitwork.Execute(cmd.Context(), q))
	}}
}
