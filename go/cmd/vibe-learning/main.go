// vibe-learning：Vibe-Learning 后端的 Go 实现（进行中）。
// 第一刀只提供只读接口，跑在 8771，与 Python 版（8770）共用同一份 data/。
package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"vibe-learning/internal/api"
	"vibe-learning/internal/db"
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
	// 命令行：创建/提升管理员并重设口令（口令通过环境变量传入，不进命令行历史）
	//   VIBE_LEARNING_ADMIN_EMAIL=a@b.c VIBE_LEARNING_ADMIN_PASSWORD=... vibe-learning.exe -create-admin
	if len(os.Args) > 1 && os.Args[1] == "-create-admin" {
		email := strings.TrimSpace(os.Getenv("VIBE_LEARNING_ADMIN_EMAIL"))
		pass := os.Getenv("VIBE_LEARNING_ADMIN_PASSWORD")
		if email == "" || pass == "" {
			fmt.Fprintln(os.Stderr, "需要 VIBE_LEARNING_ADMIN_EMAIL 与 VIBE_LEARNING_ADMIN_PASSWORD 两个环境变量")
			os.Exit(2)
		}
		res, err := api.BootstrapAdmin(root, email, pass, true)
		if err != nil {
			fmt.Fprintln(os.Stderr, "创建管理员失败："+err.Error())
			os.Exit(1)
		}
		b, _ := json.Marshal(res)
		fmt.Println(string(b))
		return
	}

	addr := env("GO_ADDR", env("VIBE_LEARNING_ADDR", "127.0.0.1:8770"))
	model := env("PI_MODEL", "opencode-go/deepseek-v4.1-flash")

	// 启动时用环境变量引导管理员：已存在只提升、不改口令；不存在才创建。
	if api.AuthEnvOn() {
		if email, pass := os.Getenv("VIBE_LEARNING_ADMIN_EMAIL"), os.Getenv("VIBE_LEARNING_ADMIN_PASSWORD"); email != "" && pass != "" {
			if res, err := api.BootstrapAdmin(root, email, pass, false); err != nil {
				log.Printf("[admin] 环境变量引导管理员失败：%v", err)
			} else {
				log.Printf("[admin] 管理员已就绪 email=%v created=%v", res["email"], res["created"])
			}
		}
	}

	st := store.New(root)
	srv := api.New(st, "0.11-go", model)
	srv.LLMBase = env("VIBE_LEARNING_BASE_URL", "https://opencode.ai/zen/go/v1")
	srv.WebDir = env("VIBE_LEARNING_WEB", "")
	if srv.WebDir == "" {
		if _, err := os.Stat("index.html"); err == nil {
			srv.WebDir = "."
		} else {
			srv.WebDir = filepath.Dir(root)
		}
	}
	srv.SeedDir = env("VIBE_LEARNING_SEED", "")
	if srv.SeedDir == "" {
		cand := filepath.Join(filepath.Dir(root), "seed")
		if fi, err := os.Stat(filepath.Join(cand, "topics")); err == nil && fi.IsDir() {
			srv.SeedDir = cand
		}
	}
	srv.DistDir = env("VIBE_LEARNING_DIST", "")
	if srv.DistDir == "" {
		srv.DistDir = inferDistDir(srv.WebDir)
	}
	if d, err := db.Open(filepath.Join(root, "vibe.db")); err == nil {
		srv.DB = d
		log.Printf("[db] sqlite %s (WAL)", filepath.Join(root, "vibe.db"))
	} else {
		log.Printf("[db] 打开失败，事件记录停用：%v", err)
	}

	log.Printf("[go] http://%s  data=%s  web=%s  dist=%s  topics=%d", addr, root, srv.WebDir, srv.DistDir, st.CountTopics())
	if err := http.ListenAndServe(addr, srv.Routes()); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// inferDistDir：默认找 <repo>/web/dist。依次试 WebDir、exe 的上一级（bin/ 的上级）、
// exe 同级、当前目录。都不存在就返回 WebDir 下的那个路径：静态处理每次请求都会重新判断
// web/dist 是否可用，目录后建好也能自动接上。
func inferDistDir(webDir string) string {
	var cands []string
	if webDir != "" {
		cands = append(cands, filepath.Join(webDir, "web", "dist"))
	}
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		cands = append(cands,
			filepath.Join(filepath.Dir(exeDir), "web", "dist"),
			filepath.Join(exeDir, "web", "dist"))
	}
	cands = append(cands, filepath.Join("web", "dist"))
	for _, c := range cands {
		if fi, err := os.Stat(filepath.Join(c, "index.html")); err == nil && !fi.IsDir() {
			return c
		}
	}
	return cands[0]
}
