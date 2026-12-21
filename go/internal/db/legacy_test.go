package db

import (
	"os"
	"path/filepath"
	"testing"
)

func TestImportLegacyJSONOnce(t *testing.T) {
	dir := t.TempDir()
	write := func(name, content string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("users.json", `{"users":{"u1":{"id":"u1","email":"a@b.co","admin":true,"salt":"s","hash":"pbkdf2$120000$aa","createdAt":1}},"emails":{"a@b.co":"u1"}}`)
	write("sessions.json", `{"sid1":{"uid":"u1","expires":9999999999},"sid2":{"uid":"ghost","expires":1}}`)
	write("usage.json", `{"2026-12-21":{"u1":3}}`)
	write("ipusage.json", `{"2026-12-21":{"127.0.0.1":{"guests":1,"gens":2}}}`)
	write("admin-audit.jsonl", `{"at":1,"admin":"u1","action":"disable","target":"u2","detail":"x"}`+"\n")

	d, err := Open(filepath.Join(dir, "vibe.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer d.Close()
	var n int
	_ = d.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&n)
	if n != 1 {
		t.Fatalf("users = %d, want 1", n)
	}
	_ = d.QueryRow(`SELECT COUNT(*) FROM sessions`).Scan(&n)
	if n != 1 {
		t.Fatalf("sessions = %d, want 1 (ghost dropped by FK)", n)
	}
	_ = d.QueryRow(`SELECT n FROM usage WHERE uid='u1' AND day='2026-12-21'`).Scan(&n)
	if n != 3 {
		t.Fatalf("usage = %d, want 3", n)
	}
	_ = d.QueryRow(`SELECT gens FROM ip_usage WHERE ip='127.0.0.1'`).Scan(&n)
	if n != 2 {
		t.Fatalf("ip gens = %d, want 2", n)
	}
	_ = d.QueryRow(`SELECT COUNT(*) FROM audit`).Scan(&n)
	if n != 1 {
		t.Fatalf("audit = %d, want 1", n)
	}
	if _, err := os.Stat(filepath.Join(dir, "users.json.migrated")); err != nil {
		t.Fatalf("legacy file should be renamed: %v", err)
	}
	d.Close()
	// 再开一次，不应重复导入
	d2, err := Open(filepath.Join(dir, "vibe.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer d2.Close()
	_ = d2.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&n)
	if n != 1 {
		t.Fatalf("reopen users = %d, want 1", n)
	}
}
