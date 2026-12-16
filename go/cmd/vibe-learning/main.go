// vibe-learning：Vibe-Learning 后端的 Go 实现（进行中）。
// 第一刀只提供只读接口，跑在 8771，与 Python 版（8770）共用同一份 data/。
package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"vibe-learning/internal/api"
	"vibe-learning/internal/store"
)

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	// 兼容旧变量名：VIBE_LEARNING_X → VIBE_PI_X
	if strings.HasPrefix(k, "VIBE_LEARNING_") {
		if v := os.Getenv("VIBE_PI_" + strings.TrimPrefix(k, "VIBE_LEARNING_")); v != "" {
			return v
		}
	}
	return def
}

func main() {
	// 默认数据目录：<repo>/data，与 Python 版一致
	root := env("VIBE_LEARNING_HOME", "")
	if root == "" {
		exe, _ := os.Executable()
		root = filepath.Join(filepath.Dir(filepath.Dir(exe)), "data")
		if _, err := os.Stat(root); err != nil {
			root = "data"
		}
	}
	addr := env("GO_ADDR", env("VIBE_LEARNING_ADDR", "127.0.0.1:8770"))
	model := env("PI_MODEL", "opencode-go/deepseek-v4.1-flash")

	st := store.New(root)
	srv := api.New(st, "0.3-go", model)
	srv.LLMBase = env("VIBE_LEARNING_BASE_URL", "https://opencode.ai/zen/go/v1")
	srv.WebDir = env("VIBE_LEARNING_WEB", "")
	if srv.WebDir == "" {
		if _, err := os.Stat("index.html"); err == nil {
			srv.WebDir = "."
		} else {
			srv.WebDir = filepath.Dir(root)
		}
	}

	log.Printf("[go] http://%s  data=%s  topics=%d", addr, root, st.CountTopics())
	if err := http.ListenAndServe(addr, srv.Routes()); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
