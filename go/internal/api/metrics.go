package api

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// 轻量可观测性：请求计数/耗时（按路径归类）+ /metrics（Prometheus 文本格式）。
// 不引入第三方库，也不含任何用户内容。

type metricsState struct {
	mu       sync.Mutex
	req      map[string]int
	durSum   map[string]float64
	durCount map[string]int
}

var mx = &metricsState{req: map[string]int{}, durSum: map[string]float64{}, durCount: map[string]int{}}

func classifyPath(p string) string {
	switch {
	case p == "/healthz":
		return "healthz"
	case p == "/metrics":
		return "metrics"
	case p == "/api/ask":
		return "ask"
	case p == "/api/ask/stream":
		return "ask_stream"
	case p == "/api/agent/plan":
		return "agent_plan"
	case p == "/api/agent/apply":
		return "agent_apply"
	case p == "/api/checkpoint":
		return "checkpoint"
	case p == "/api/rebuild":
		return "rebuild"
	case p == "/api/lecture":
		return "lecture"
	case p == "/api/review":
		return "review"
	case p == "/api/topics":
		return "topics"
	case strings.HasPrefix(p, "/api/topic/"):
		return "topic"
	case strings.HasPrefix(p, "/api/"):
		return "api_other"
	default:
		return "static"
	}
}

func metricObserve(class, method string, status int, seconds float64) {
	mx.mu.Lock()
	defer mx.mu.Unlock()
	key := fmt.Sprintf("%s|%s|%d", class, method, status)
	mx.req[key]++
	mx.durSum[class] += seconds
	mx.durCount[class]++
}

// metricsWrap 放在最外层：统计每个请求的状态码与耗时，并透传 Flush（SSE 需要）。
func (s *Server) metricsWrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: 200}
		next.ServeHTTP(rec, r)
		code := rec.status
		if code == 0 {
			code = 200
		}
		metricObserve(classifyPath(r.URL.Path), r.Method, code, time.Since(start).Seconds())
	})
}

func promEscape(v string) string {
	return strings.NewReplacer("\\", "\\\\", "\"", "\\\"", "\n", "\\n").Replace(v)
}

func (s *Server) metricsHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeJSON(w, 405, map[string]any{"error": "GET only"})
		return
	}
	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	var b strings.Builder
	fmt.Fprintf(&b, "# HELP vibe_uptime_seconds 进程运行秒数\n# TYPE vibe_uptime_seconds gauge\nvibe_uptime_seconds %d\n", int(time.Since(s.StartedAt).Seconds()))
	fmt.Fprintf(&b, "# HELP vibe_topics 当前账号可见的话题数\n# TYPE vibe_topics gauge\nvibe_topics %d\n", s.Store.CountTopics())

	mx.mu.Lock()
	for k, v := range mx.req {
		parts := strings.SplitN(k, "|", 3)
		if len(parts) != 3 {
			continue
		}
		fmt.Fprintf(&b, "vibe_requests_total{class=\"%s\",method=\"%s\",status=\"%s\"} %d\n",
			promEscape(parts[0]), promEscape(parts[1]), promEscape(parts[2]), v)
	}
	for class, sum := range mx.durSum {
		fmt.Fprintf(&b, "vibe_request_seconds_sum{class=\"%s\"} %.3f\n", promEscape(class), sum)
		fmt.Fprintf(&b, "vibe_request_seconds_count{class=\"%s\"} %d\n", promEscape(class), mx.durCount[class])
	}
	mx.mu.Unlock()

	if fi, err := os.Stat(filepath.Join(s.baseRoot, "vibe.db")); err == nil {
		fmt.Fprintf(&b, "# HELP vibe_db_size_bytes 事件库文件大小\n# TYPE vibe_db_size_bytes gauge\nvibe_db_size_bytes %d\n", fi.Size())
	}
	if s.DB != nil {
		if rows, err := s.DB.Query(`SELECT kind, COUNT(*) FROM events GROUP BY kind`); err == nil {
			for rows.Next() {
				var kind string
				var c int
				if rows.Scan(&kind, &c) == nil {
					fmt.Fprintf(&b, "vibe_events_total{kind=\"%s\"} %d\n", promEscape(kind), c)
				}
			}
			_ = rows.Close()
		}
	}
	_, _ = w.Write([]byte(b.String()))
}
