package generate

import "testing"

func TestNormalizeOutline(t *testing.T) {
	m := map[string]any{
		"title": "标题", "nodes": []any{map[string]any{"id": "a"}, map[string]any{"id": "b"}},
		"steps": []any{
			map[string]any{"caption": "c1", "focus": []any{"a"}, "detail": "不该保留", "points": []any{"p"}},
			map[string]any{"caption": "c2", "focus": []any{"b"}},
		},
	}
	if err := normalizeOutline(m); err != nil {
		t.Fatalf("err: %v", err)
	}
	steps := m["steps"].([]any)
	if got := steps[0].(map[string]any)["detail"]; got != "" {
		t.Fatalf("detail should be cleared, got %q", got)
	}
	if _, ok := m["quiz"].([]any); !ok {
		t.Fatalf("quiz default missing")
	}
	if _, ok := m["nextQuestions"].([]any); !ok {
		t.Fatalf("nextQuestions default missing")
	}
	bad := map[string]any{"title": "x", "nodes": []any{}, "steps": []any{}}
	if normalizeOutline(bad) == nil {
		t.Fatalf("expected error for too few nodes/steps")
	}
	if _, err := ParseLoose("no json here"); err == nil {
		t.Fatalf("expected ParseLoose error")
	}
}
