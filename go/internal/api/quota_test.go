package api

import (
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"

	"vibe-learning/internal/store"
)

func newQuotaTestServer(t *testing.T) (*Server, string) {
	t.Helper()
	dir := t.TempDir()
	s := &Server{AuthOn: true, Store: store.New(dir), baseRoot: dir}
	s.auth = newAuthStore(dir)
	s.auth.users["u1"] = &authUser{ID: "u1", CreatedAt: 1}
	t.Cleanup(func() { closeAuxDB(dir) })
	return s, dir
}

func quotaRequest(uid, ip string) *httptest.ResponseRecorder {
	req := httptest.NewRequest("POST", "/api/ask", nil)
	if uid != "" {
		req.Header.Set("X-VL-UID", uid)
	}
	req.RemoteAddr = ip + ":1234"
	return httptest.NewRecorder()
}

// 最后一个名额：准入后立刻占 1 次；再请求被拒；失败退款后又能请求。
func TestReserveQuotaLastSlotRefund(t *testing.T) {
	s, _ := newQuotaTestServer(t)
	if err := s.setQuotaCfg(quotaCfgT{Guest: 1, User: 1, IPGen: 100, DailyCap: 0}); err != nil {
		t.Fatal(err)
	}
	req1 := httptest.NewRequest("POST", "/api/ask", nil)
	req1.Header.Set("X-VL-UID", "u1")
	req1.RemoteAddr = "10.0.0.1:1234"
	rec1 := httptest.NewRecorder()
	release, ok := s.reserveQuota(rec1, req1)
	if !ok {
		t.Fatalf("first request should be admitted, code=%d body=%s", rec1.Code, rec1.Body.String())
	}
	if used := s.quotaUsed("u1"); used != 1 {
		t.Fatalf("after reserve used=%d want 1", used)
	}
	// 第二个请求：额度已满 → 429，且不会影响已准入的第一个请求
	req2 := httptest.NewRequest("POST", "/api/ask", nil)
	req2.Header.Set("X-VL-UID", "u1")
	req2.RemoteAddr = "10.0.0.1:1234"
	rec2 := httptest.NewRecorder()
	if _, ok := s.reserveQuota(rec2, req2); ok {
		t.Fatal("second request should be rejected")
	}
	if rec2.Code != 429 {
		t.Fatalf("second code=%d want 429", rec2.Code)
	}
	if used := s.quotaUsed("u1"); used != 1 {
		t.Fatalf("rejected request must not consume quota, used=%d", used)
	}
	// 第一个请求失败退款 → 恢复 1 次
	release(false)
	if used := s.quotaUsed("u1"); used != 0 {
		t.Fatalf("after refund used=%d want 0", used)
	}
	req3 := httptest.NewRequest("POST", "/api/ask", nil)
	req3.Header.Set("X-VL-UID", "u1")
	req3.RemoteAddr = "10.0.0.1:1234"
	rec3 := httptest.NewRecorder()
	release3, ok := s.reserveQuota(rec3, req3)
	if !ok {
		t.Fatalf("after refund request should be admitted, code=%d", rec3.Code)
	}
	release3(true) // 成功：不退款
	if used := s.quotaUsed("u1"); used != 1 {
		t.Fatalf("after commit used=%d want 1", used)
	}
}

// 并发抢最后 3 个名额：只放行 3 个，不会超额。
func TestReserveQuotaConcurrent(t *testing.T) {
	s, _ := newQuotaTestServer(t)
	if err := s.setQuotaCfg(quotaCfgT{Guest: 3, User: 3, IPGen: 100, DailyCap: 0}); err != nil {
		t.Fatal(err)
	}
	var admitted int32
	var wg sync.WaitGroup
	for i := 0; i < 12; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			req := httptest.NewRequest("POST", "/api/ask", nil)
			req.Header.Set("X-VL-UID", "u1")
			req.RemoteAddr = "10.0.0.2:1234"
			rec := httptest.NewRecorder()
			if _, ok := s.reserveQuota(rec, req); ok {
				atomic.AddInt32(&admitted, 1)
			}
		}()
	}
	wg.Wait()
	if admitted != 3 {
		t.Fatalf("admitted=%d want 3", admitted)
	}
	if used := s.quotaUsed("u1"); used != 3 {
		t.Fatalf("used=%d want 3", used)
	}
}

func TestQuotaConfigAndOverride(t *testing.T) {
	s, _ := newQuotaTestServer(t)
	if err := s.setQuotaCfg(quotaCfgT{Guest: 4, User: 30, IPGen: 12, DailyCap: 500}); err != nil {
		t.Fatal(err)
	}
	cfg := s.quotaCfg()
	if cfg.Guest != 4 || cfg.User != 30 || cfg.IPGen != 12 || cfg.DailyCap != 500 {
		t.Fatalf("cfg=%+v", cfg)
	}
	guest := authUser{ID: "g1", Guest: true}
	user := authUser{ID: "u1"}
	override := authUser{ID: "u1", QuotaLimit: 7}
	if s.quotaForUser(guest) != 4 || s.quotaForUser(user) != 30 || s.quotaForUser(override) != 7 {
		t.Fatalf("quotaForUser wrong: %d %d %d", s.quotaForUser(guest), s.quotaForUser(user), s.quotaForUser(override))
	}
	s.auth.users["u1"].QuotaLimit = 7
	if s.quotaLimit("u1") != 7 {
		t.Fatalf("override not applied: %d", s.quotaLimit("u1"))
	}
}
