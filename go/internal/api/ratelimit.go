package api

import (
	"encoding/json"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// 线上防护：按 IP 限制游客创建与生成次数，以及全站每日生成上限。
// 只在账号模式（VIBE_LEARNING_AUTH=1）下生效；本地模式不受影响。

type ipCount struct {
	Guests int `json:"guests"`
	Gens   int `json:"gens"`
}

type ipStore struct {
	mu      sync.Mutex
	root    string
	entries map[string]map[string]*ipCount // day -> ip -> counts
}

var ipSingleton = map[string]*ipStore{}

func getIPStore(root string) *ipStore {
	if s, ok := ipSingleton[root]; ok {
		return s
	}
	s := &ipStore{root: root, entries: map[string]map[string]*ipCount{}}
	if b, err := os.ReadFile(filepath.Join(root, "ipusage.json")); err == nil {
		_ = json.Unmarshal(b, &s.entries)
	}
	ipSingleton[root] = s
	return s
}

func (s *ipStore) saveLocked() {
	for k := range s.entries {
		if k < time.Now().AddDate(0, 0, -7).Format("2006-01-02") {
			delete(s.entries, k)
		}
	}
	b, _ := json.MarshalIndent(s.entries, "", " ")
	tmp := filepath.Join(s.root, "ipusage.json.tmp")
	if os.WriteFile(tmp, b, 0o600) == nil {
		_ = os.Rename(tmp, filepath.Join(s.root, "ipusage.json"))
	}
}

func (s *ipStore) entryLocked(ip string) *ipCount {
	day := todayKey()
	if s.entries[day] == nil {
		s.entries[day] = map[string]*ipCount{}
	}
	e := s.entries[day][ip]
	if e == nil {
		e = &ipCount{}
		s.entries[day][ip] = e
	}
	return e
}

func (s *ipStore) get(ip string) (guests, gens int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e := s.entries[todayKey()][ip]
	if e == nil {
		return 0, 0
	}
	return e.Guests, e.Gens
}

func (s *ipStore) addGuest(ip string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entryLocked(ip).Guests++
	s.saveLocked()
}

func (s *ipStore) addGen(ip string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entryLocked(ip).Gens++
	s.saveLocked()
}

func envInt(name string, def int) int {
	v := strings.TrimSpace(os.Getenv(name))
	if v == "" {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < 0 {
		return def
	}
	return n
}

// 部署在 Caddy 之后时，RemoteAddr 是本机回环，真实来源在 X-Forwarded-For 里。
func (s *Server) clientIP(r *http.Request) string {
	host := r.RemoteAddr
	if h, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		host = h
	}
	if host == "127.0.0.1" || host == "::1" || host == "localhost" {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			if i := strings.Index(xff, ","); i >= 0 {
				xff = xff[:i]
			}
			if t := strings.TrimSpace(xff); t != "" {
				return t
			}
		}
	}
	return host
}

func (s *Server) dailyCap() int    { return envInt("VIBE_LEARNING_DAILY_CAP", 0) }
func (s *Server) guestPerIP() int  { return envInt("VIBE_LEARNING_GUEST_PER_IP", 3) }
func (s *Server) genPerIP() int    { return envInt("VIBE_LEARNING_GEN_PER_IP", 10) }
