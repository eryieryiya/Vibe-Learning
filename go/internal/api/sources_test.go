package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"vibe-learning/internal/store"
)

func TestMatchQuoteNormalization(t *testing.T) {
	src := "太阳白光由各种波长的可见光组成。大气中的分子对短波长的蓝光散射更强，因此天空呈蓝色。ABC 123"
	ok := []string{
		"大气中的分子对短波长的蓝光散射更强",
		"大气中的分子 对短波长的\n蓝光散射更强",
		"ＡＢＣ１２３",
		"“大气中的分子对短波长的蓝光散射更强”",
	}
	for _, q := range ok {
		if r := matchQuote(src, q); r != "" {
			t.Fatalf("quote %q should match, got %s", q, r)
		}
	}
	bad := map[string]string{
		"散射更强": "太短",
		"分子对长波长的红光散射更强":  "编造",
		"完全不存在的一段资料原文内容": "编造",
	}
	for q, want := range bad {
		if r := matchQuote(src, q); r == "" {
			t.Fatalf("quote %q should fail (%s)", q, want)
		}
	}
}

func TestVerifyAnchors(t *testing.T) {
	src := &sourceRec{ID: "s1234abcd", Text: "太阳白光由各种波长组成。大气分子对短波长的蓝光散射更强，天空呈蓝色。"}
	spec := map[string]any{"steps": []any{
		map[string]any{"caption": "a", "anchor": map[string]any{"sourceId": "s1234abcd", "quote": "大气分子对短波长的蓝光散射更强"}},
		map[string]any{"caption": "b"},
		map[string]any{"caption": "c", "anchor": map[string]any{"sourceId": "s1234abcd", "quote": "这句是模型自己编造的引用内容"}},
	}}
	stats, warn := verifyAnchors(spec, []*sourceRec{src})
	if stats["total"] != 2 || stats["verified"] != 1 || stats["missing"] != 1 || stats["invalid"] != 1 {
		t.Fatalf("stats=%v", stats)
	}
	if len(warn) != 1 || !strings.Contains(warn[0], "第 3 页") {
		t.Fatalf("warnings=%v", warn)
	}
	steps := spec["steps"].([]any)
	a0 := steps[0].(map[string]any)["anchor"].(map[string]any)
	if a0["verified"] != true {
		t.Fatalf("step0 should be verified: %v", a0)
	}
	a2 := steps[2].(map[string]any)["anchor"].(map[string]any)
	if a2["verified"] != false || a2["reason"] == "" {
		t.Fatalf("step2 should be flagged: %v", a2)
	}
	// sourceId 写错时按原文反查
	spec2 := map[string]any{"steps": []any{map[string]any{"anchor": map[string]any{"sourceId": "sxxxx", "quote": "太阳白光由各种波长组成"}}}}
	st2, _ := verifyAnchors(spec2, []*sourceRec{src})
	if st2["verified"] != 1 {
		t.Fatalf("fallback by quote should verify: %v", st2)
	}
	if got := spec2["steps"].([]any)[0].(map[string]any)["anchor"].(map[string]any)["sourceId"]; got != "s1234abcd" {
		t.Fatalf("sourceId should be corrected, got %v", got)
	}
}

func TestSourcesCRUDAndCollect(t *testing.T) {
	dir := t.TempDir()
	s := &Server{Store: store.New(dir), baseRoot: dir}

	text := strings.Repeat("这是一段关于天空为什么是蓝色的资料。大气分子对蓝光散射更强。", 3)
	body, _ := json.Marshal(map[string]any{"title": "天空资料", "text": text})
	req := httptest.NewRequest("POST", "/api/sources", bytes.NewReader(body))
	rec := httptest.NewRecorder()
	s.sourcesHandler(rec, req)
	if rec.Code != 200 {
		t.Fatalf("create code=%d body=%s", rec.Code, rec.Body.String())
	}
	var created struct {
		OK     bool `json:"ok"`
		Source struct {
			ID    string `json:"id"`
			Chars int    `json:"chars"`
		} `json:"source"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil || !created.OK || created.Source.ID == "" {
		t.Fatalf("bad create response: %s", rec.Body.String())
	}
	id := created.Source.ID
	if created.Source.Chars != len([]rune(text)) {
		t.Fatalf("chars=%d want %d", created.Source.Chars, len([]rune(text)))
	}

	// 列表
	reqL := httptest.NewRequest("GET", "/api/sources", nil)
	recL := httptest.NewRecorder()
	s.sourcesHandler(recL, reqL)
	if recL.Code != 200 || !strings.Contains(recL.Body.String(), id) {
		t.Fatalf("list: %d %s", recL.Code, recL.Body.String())
	}

	// 进提示词
	recs, refs, extra := s.collectSources([]string{id})
	if len(recs) != 1 || len(refs) != 1 || !strings.Contains(extra, id) || !strings.Contains(extra, "anchor") {
		t.Fatalf("collectSources: recs=%d refs=%d extra=%q", len(recs), len(refs), extra[:80])
	}

	// 单个读取与删除
	reqG := httptest.NewRequest("GET", "/api/sources/"+id, nil)
	recG := httptest.NewRecorder()
	s.sourceItem(recG, reqG)
	if recG.Code != 200 || !strings.Contains(recG.Body.String(), "天空资料") {
		t.Fatalf("get: %d", recG.Code)
	}
	reqD := httptest.NewRequest("DELETE", "/api/sources/"+id, nil)
	recD := httptest.NewRecorder()
	s.sourceItem(recD, reqD)
	if recD.Code != 200 {
		t.Fatalf("delete: %d %s", recD.Code, recD.Body.String())
	}
	if _, err := s.loadSource(id); err == nil {
		t.Fatalf("source should be gone")
	}

	// 太短与内网地址
	short, _ := json.Marshal(map[string]any{"text": "太短"})
	r := httptest.NewRecorder()
	s.sourcesHandler(r, httptest.NewRequest("POST", "/api/sources", bytes.NewReader(short)))
	if r.Code != 400 {
		t.Fatalf("short text code=%d", r.Code)
	}
	for _, u := range []string{"http://127.0.0.1/x", "http://169.254.169.254/latest", "file:///etc/passwd"} {
		if _, _, err := fetchSourceURL(u); err == nil {
			t.Fatalf("url %s should be rejected", u)
		}
	}
}

func TestNormAnchorChecks(t *testing.T) {
	raw := []any{
		map[string]any{"page": float64(1), "verdict": "support", "note": "ok"},
		map[string]any{"page": float64(2), "verdict": "unsupported", "note": "引用讲的是波长，不是散射强度"},
		map[string]any{"page": float64(9), "verdict": "weak", "note": "页码越界"},
		map[string]any{"page": float64(1), "verdict": "bogus", "note": "bad verdict"},
		"not a map",
	}
	out := normAnchorChecks(raw, 4)
	if len(out) != 2 {
		t.Fatalf("checks=%d want 2: %v", len(out), out)
	}
	m1 := out[1].(map[string]any)
	if m1["verdict"] != "unsupported" || !strings.Contains(m1["note"].(string), "波长") {
		t.Fatalf("unexpected check: %v", m1)
	}
}

// 批量口径：10 条资料原文引用应全部通过；10 条编造引用应全部被拦截。
func TestAnchorBatchEval(t *testing.T) {
	text := strings.Repeat("大气中的分子对短波长的蓝光散射更强，因此天空呈蓝色，而红光散射较弱。", 12)
	src := &sourceRec{ID: "sbatch001", Text: text}
	r := []rune(text)
	verified, blocked := 0, 0
	for i := 0; i < 10; i++ {
		start := i * 7
		quote := string(r[start : start+18])
		an := map[string]any{"sourceId": src.ID, "quote": quote}
		st := map[string]any{"anchor": an}
		if matchQuote(src.Text, quote) == "" {
			verified++
		}
		fake := fmt.Sprintf("这是模型编造的引用片段第%d条内容", i)
		fst := map[string]any{"anchor": map[string]any{"sourceId": src.ID, "quote": fake}}
		if matchQuote(src.Text, fake) != "" {
			blocked++
		}
		_ = st
		_ = fst
	}
	if verified != 10 || blocked != 10 {
		t.Fatalf("verified=%d/10 blocked=%d/10", verified, blocked)
	}
}
