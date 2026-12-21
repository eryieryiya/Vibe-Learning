package api

import (
	"path/filepath"
	"sync"

	"vibe-learning/internal/db"
)

// 账号、会话、额度、IP 限流、审计统一走 SQLite；每个 data 根只开一个句柄。
// main 另外持有的 srv.DB 只写事件，与这里的句柄通过 WAL + busy_timeout 协作。

var (
	auxMu  sync.Mutex
	auxMap = map[string]*db.DB{}
)

func auxDB(root string) *db.DB {
	auxMu.Lock()
	defer auxMu.Unlock()
	if d, ok := auxMap[root]; ok {
		return d
	}
	d, err := db.Open(filepath.Join(root, "vibe.db"))
	if err != nil {
		return nil
	}
	auxMap[root] = d
	return d
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

// closeAuxDB 关闭并移除某个根的共享句柄（测试与优雅退出用）。
func closeAuxDB(root string) {
	auxMu.Lock()
	defer auxMu.Unlock()
	if d, ok := auxMap[root]; ok {
		d.Close()
		delete(auxMap, root)
	}
}
