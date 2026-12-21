package db

import (
	"testing"
)

func TestOpenMigrateAndAggregate(t *testing.T) {
	dir := t.TempDir()
	path := dir + "/vibe.db"
	d, err := Open(path)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer d.Close()

	d.AddEvent("u1", "ask", "", map[string]any{"n": 1})
	d.AddEvent("u1", "checkpoint", "", nil)
	d.AddEvent("u2", "ask", "t1", nil)
	s := d.Summary(14)
	if s["enabled"] != true {
		t.Fatalf("enabled = %v", s["enabled"])
	}
	if s["total"] != 3 || s["today"] != 3 {
		t.Fatalf("total/today = %v/%v, want 3/3", s["total"], s["today"])
	}
	if len(s["byKind"].([]map[string]any)) != 2 {
		t.Fatalf("byKind = %v", s["byKind"])
	}
	d.Close()

	// 重新打开：数据保留、迁移不重复
	d2, err := Open(path)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	defer d2.Close()
	if n := d2.Summary(7)["total"]; n != 3 {
		t.Fatalf("after reopen total = %v, want 3", n)
	}
	// 事件类型为空时不写
	d2.AddEvent("u1", "", "", nil)
	if n := d2.Summary(7)["total"]; n != 3 {
		t.Fatalf("empty kind should be skipped, total = %v", n)
	}
	// nil 接收者安全
	var nd *DB
	nd.AddEvent("x", "ask", "", nil)
	if got := nd.Summary(7); got["enabled"] != false {
		t.Fatalf("nil summary = %v", got)
	}
}
