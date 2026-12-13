package remote

import "testing"

func TestSSHConnectionKeys(t *testing.T) {
	for input, want := range map[string]string{"_deploy@prod_db:22": "_deploy@prod_db", "u@[fd00::a]:2200": "u@[fd00::a]:2200", "fd00::22": "[fd00::22]"} {
		o, e := ParseOpts(input)
		if e != nil || o.String() != want {
			t.Fatal(input, o, e)
		}
		b, e := ParseOpts(want)
		if e != nil || *b != *o {
			t.Fatal(b, e)
		}
	}
	if defaultSSHUser("D\\alice", "windows") != "alice" {
		t.Fatal("domain")
	}
	t.Setenv("SSH_AUTH_SOCK", "agent")
	for _, s := range []string{"", "SSH_AUTH_SOCK", "$SSH_AUTH_SOCK"} {
		if v, e := identityAgentPath(s); e != nil || v != "agent" {
			t.Fatal(v, e)
		}
	}
	if v, _ := identityAgentPath("none"); v != "" {
		t.Fatal(v)
	}
}
