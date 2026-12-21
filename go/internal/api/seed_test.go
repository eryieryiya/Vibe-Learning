package api

import (
	"os"
	"path/filepath"
	"testing"

	"vibe-learning/internal/store"
)

func TestSeedGuestCopiesOnce(t *testing.T) {
	base := t.TempDir()
	seed := filepath.Join(base, "seed")
	_ = os.MkdirAll(filepath.Join(seed, "topics"), 0o755)
	_ = os.MkdirAll(filepath.Join(seed, "concepts"), 0o755)
	_ = os.WriteFile(filepath.Join(seed, "topics", "t1.json"), []byte(`{"id":"t1","question":"q"}`), 0o644)
	_ = os.WriteFile(filepath.Join(seed, "concepts", "c1.json"), []byte(`{"id":"c1","topicId":"t1"}`), 0o644)

	s := &Server{Store: store.New(filepath.Join(base, "data")), baseRoot: filepath.Join(base, "data"), SeedDir: seed}
	s.seedGuest("u1")
	us := s.userStore("u1")
	if _, err := os.Stat(filepath.Join(us.TopicsDir(), "t1.json")); err != nil {
		t.Fatalf("topic not seeded: %v", err)
	}
	if _, err := os.Stat(filepath.Join(us.ConceptsDir(), "c1.json")); err != nil {
		t.Fatalf("concept not seeded: %v", err)
	}
	// 用户已有话题时不再覆盖
	_ = os.WriteFile(filepath.Join(us.TopicsDir(), "t1.json"), []byte(`{"id":"t1","question":"mine"}`), 0o644)
	s.seedGuest("u1")
	b, _ := os.ReadFile(filepath.Join(us.TopicsDir(), "t1.json"))
	if string(b) != `{"id":"t1","question":"mine"}` {
		t.Fatalf("seed overwrote existing topic: %s", b)
	}
	// 空 SeedDir 安全
	s2 := &Server{Store: s.Store, baseRoot: s.baseRoot}
	s2.seedGuest("u2")
}
