package api

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"vibe-learning/internal/store"
)

func TestAgentLoopToolThenFinal(t *testing.T) {
	dir := t.TempDir()
	s := &Server{Store: store.New(dir), baseRoot: dir}
	script := []string{
		`{"tool":"due_list"}`,
		`{"tool":"propose_slots","args":{"slots":[{"weekday":1,"time":"20:00","minutes":45}]}}`,
		`{"final":"建议每周一 20:00 学 45 分钟，先把到期复习清掉。"}`,
	}
	calls := 0
	var prompts []string
	out, steps, proposals, err := s.agentRun("排今晚", func(system, prompt string) (string, error) {
		prompts = append(prompts, prompt)
		resp := script[calls]
		calls++
		return resp, nil
	})
	if err != nil {
		t.Fatalf("err: %v", err)
	}
	if calls != 3 || len(steps) != 2 {
		t.Fatalf("calls=%d steps=%d, want 3/2", calls, len(steps))
	}
	if steps[0].Tool != "due_list" || steps[1].Tool != "propose_slots" {
		t.Fatalf("steps=%v", steps)
	}
	if len(proposals) != 1 || proposals[0].Action != "set_slots" || len(proposals[0].Slots) != 1 {
		t.Fatalf("proposals=%v", proposals)
	}
	if !strings.Contains(out, "20:00") {
		t.Fatalf("answer=%q", out)
	}
	// 第二次提示必须包含第一步工具结果与剩余次数提示
	if !strings.Contains(prompts[1], "工具 due_list 返回") || !strings.Contains(prompts[1], "还剩 3 次") {
		t.Fatalf("prompt[1] missing tool feedback: %q", prompts[1])
	}
	// 提案不能直接落盘
	if _, err := os.Stat(filepath.Join(dir, "slots.json")); err == nil {
		t.Fatalf("propose_slots must not write slots.json")
	}
}

func TestAgentLoopUnknownToolAndNonJSON(t *testing.T) {
	dir := t.TempDir()
	s := &Server{Store: store.New(dir), baseRoot: dir}
	script := []string{`{"tool":"nope"}`, `直接回答，不是 JSON`}
	i := 0
	out, steps, _, err := s.agentRun("x", func(system, prompt string) (string, error) {
		r := script[i]
		i++
		return r, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(steps) != 1 || !strings.Contains(steps[0].Result, "未知工具") {
		t.Fatalf("steps=%v", steps)
	}
	if out != "直接回答，不是 JSON" {
		t.Fatalf("out=%q", out)
	}
	// 模型出错
	_, _, _, err = s.agentRun("x", func(system, prompt string) (string, error) { return "", os.ErrClosed })
	if err == nil {
		t.Fatalf("expected error")
	}
}

func TestAgentApplyWritesSlotsOnlyWhitelisted(t *testing.T) {
	dir := t.TempDir()
	s := &Server{Store: store.New(dir), baseRoot: dir}
	body := `{"action":"set_slots","slots":[{"weekday":1,"time":"20:00","minutes":45}]}`
	req := httptest.NewRequest("POST", "/api/agent/apply", bytes.NewBufferString(body))
	rec := httptest.NewRecorder()
	s.agentApply(rec, req)
	if rec.Code != 200 {
		t.Fatalf("apply code=%d body=%s", rec.Code, rec.Body.String())
	}
	slots := s.loadSlots()
	if len(slots) != 1 || slots[0].Time != "20:00" || slots[0].Weekday != 1 || slots[0].Minutes != 45 {
		t.Fatalf("slots=%v", slots)
	}
	// 非白名单 action
	req2 := httptest.NewRequest("POST", "/api/agent/apply", bytes.NewBufferString(`{"action":"drop_table"}`))
	rec2 := httptest.NewRecorder()
	s.agentApply(rec2, req2)
	if rec2.Code != 400 {
		t.Fatalf("bad action code=%d", rec2.Code)
	}
	// 非法时段
	req3 := httptest.NewRequest("POST", "/api/agent/apply", bytes.NewBufferString(`{"action":"set_slots","slots":[{"weekday":9,"time":"99:99","minutes":0}]}`))
	rec3 := httptest.NewRecorder()
	s.agentApply(rec3, req3)
	if rec3.Code != 400 {
		t.Fatalf("bad slots code=%d body=%s", rec3.Code, rec3.Body.String())
	}
	var _ = json.Valid
}

func TestAgentGoalsFixture(t *testing.T) {
	b, err := os.ReadFile("testdata/agent_goals.json")
	if err != nil {
		t.Fatalf("read goals: %v", err)
	}
	var goals []struct {
		ID          string   `json:"id"`
		Goal        string   `json:"goal"`
		ExpectTools []string `json:"expect_tools"`
	}
	if err := json.Unmarshal(b, &goals); err != nil {
		t.Fatalf("parse goals: %v", err)
	}
	if len(goals) != 20 {
		t.Fatalf("goals=%d, want 20", len(goals))
	}
	seen := map[string]bool{}
	for _, g := range goals {
		if g.ID == "" || g.Goal == "" || len(g.ExpectTools) == 0 || seen[g.ID] {
			t.Fatalf("bad goal: %+v", g)
		}
		seen[g.ID] = true
	}
}
