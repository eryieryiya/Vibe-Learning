package api

import (
	"os"
	"path/filepath"
	"strings"
)

// seedGuest：新游客/新注册用户第一次进入时复制 seed/{topics,concepts} 下的示例话题。
// 只在目标 topics 为空时复制，不覆盖已有内容；seed 目录缺失时静默跳过。

func (s *Server) seedGuest(uid string) {
	if s.SeedDir == "" || uid == "" {
		return
	}
	dst := s.userStore(uid)
	if entries, err := os.ReadDir(dst.TopicsDir()); err == nil && len(entries) > 0 {
		return
	}
	for _, sub := range []string{"topics", "concepts"} {
		srcDir := filepath.Join(s.SeedDir, sub)
		entries, err := os.ReadDir(srcDir)
		if err != nil {
			continue
		}
		target := filepath.Join(dst.Root, sub)
		if err := os.MkdirAll(target, 0o755); err != nil {
			continue
		}
		for _, e := range entries {
			if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
				continue
			}
			b, err := os.ReadFile(filepath.Join(srcDir, e.Name()))
			if err != nil {
				continue
			}
			_ = os.WriteFile(filepath.Join(target, e.Name()), b, 0o644)
		}
	}
}
