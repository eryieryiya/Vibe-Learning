package api

import (
	"net/http/httptest"
	"testing"
)

func TestIPStoreCountsAndReload(t *testing.T) {
	dir := t.TempDir()
	s := getIPStore(dir)
	if g, n := s.get("1.2.3.4"); g != 0 || n != 0 {
		t.Fatalf("fresh store not zero: %d %d", g, n)
	}
	s.addGuest("1.2.3.4")
	s.addGuest("1.2.3.4")
	s.addGen("1.2.3.4")
	if g, n := s.get("1.2.3.4"); g != 2 || n != 1 {
		t.Fatalf("counts = %d/%d, want 2/1", g, n)
	}
	if g, _ := s.get("5.6.7.8"); g != 0 {
		t.Fatalf("other ip = %d, want 0", g)
	}
	// 重开一个进程内实例（重新打开数据库），计数应还在
	closeAuxDB(dir)
	delete(ipSingleton, dir)
	s2 := getIPStore(dir)
	if g, n := s2.get("1.2.3.4"); g != 2 || n != 1 {
		t.Fatalf("after reload = %d/%d, want 2/1", g, n)
	}
	closeAuxDB(dir)
	delete(ipSingleton, dir)
}

func TestEnvInt(t *testing.T) {
	t.Setenv("VIBE_TEST_INT", "7")
	if got := envInt("VIBE_TEST_INT", 1); got != 7 {
		t.Fatalf("envInt = %d, want 7", got)
	}
	t.Setenv("VIBE_TEST_INT", "-3")
	if got := envInt("VIBE_TEST_INT", 1); got != 1 {
		t.Fatalf("negative env should fall back, got %d", got)
	}
	t.Setenv("VIBE_TEST_INT", "")
	if got := envInt("VIBE_TEST_INT", 5); got != 5 {
		t.Fatalf("empty env should fall back, got %d", got)
	}
}

func TestClientIP(t *testing.T) {
	s := &Server{}
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "127.0.0.1:5000"
	r.Header.Set("X-Forwarded-For", "8.8.8.8, 10.0.0.1")
	if got := s.clientIP(r); got != "8.8.8.8" {
		t.Fatalf("loopback proxy should use XFF, got %s", got)
	}
	r2 := httptest.NewRequest("GET", "/", nil)
	r2.RemoteAddr = "9.9.9.9:1234"
	r2.Header.Set("X-Forwarded-For", "1.1.1.1")
	if got := s.clientIP(r2); got != "9.9.9.9" {
		t.Fatalf("direct client should ignore XFF, got %s", got)
	}
}
