// agent-eval：对 /api/agent/plan 跑固定评测集，统计成功率、工具命中率与延迟。
package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"sort"
	"sync"
	"time"
)

type goal struct {
	ID          string   `json:"id"`
	Goal        string   `json:"goal"`
	ExpectTools []string `json:"expect_tools"`
}

type planResp struct {
	Answer string `json:"answer"`
	Steps  []struct {
		Tool string `json:"tool"`
	} `json:"steps"`
	Error string `json:"error"`
}

type result struct {
	ID     string   `json:"id"`
	Goal   string   `json:"goal"`
	OK     bool     `json:"ok"`
	Tools  []string `json:"tools"`
	Hit    bool     `json:"hit"`
	Ms     int64    `json:"ms"`
	Error  string   `json:"error,omitempty"`
	Answer string   `json:"answer,omitempty"`
}

func main() {
	base := flag.String("base", "http://127.0.0.1:8770", "服务地址")
	goalsPath := flag.String("goals", "go/internal/api/testdata/agent_goals.json", "评测集")
	conc := flag.Int("conc", 4, "并发数")
	cookie := flag.String("cookie", "", "Cookie 头（账号模式需要）")
	outPath := flag.String("out", "", "把详细结果写到文件")
	flag.Parse()

	raw, err := os.ReadFile(*goalsPath)
	if err != nil {
		fmt.Fprintln(os.Stderr, "读取评测集失败：", err)
		os.Exit(1)
	}
	var goals []goal
	if err := json.Unmarshal(raw, &goals); err != nil {
		fmt.Fprintln(os.Stderr, "解析评测集失败：", err)
		os.Exit(1)
	}

	client := &http.Client{Timeout: 240 * time.Second}
	results := make([]result, len(goals))
	var wg sync.WaitGroup
	sem := make(chan struct{}, *conc)
	for i, g := range goals {
		wg.Add(1)
		go func(i int, g goal) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			start := time.Now()
			r := result{ID: g.ID, Goal: g.Goal, Tools: []string{}}
			body, _ := json.Marshal(map[string]any{"goal": g.Goal})
			req, _ := http.NewRequest("POST", *base+"/api/agent/plan", bytes.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			if *cookie != "" {
				req.Header.Set("Cookie", *cookie)
			}
			resp, err := client.Do(req)
			r.Ms = time.Since(start).Milliseconds()
			if err != nil {
				r.Error = err.Error()
				results[i] = r
				return
			}
			defer resp.Body.Close()
			b, _ := io.ReadAll(resp.Body)
			if resp.StatusCode != 200 {
				r.Error = fmt.Sprintf("HTTP %d", resp.StatusCode)
				results[i] = r
				return
			}
			var pr planResp
			if err := json.Unmarshal(b, &pr); err != nil {
				r.Error = "响应不是 JSON"
				results[i] = r
				return
			}
			r.Answer = pr.Answer
			for _, s := range pr.Steps {
				r.Tools = append(r.Tools, s.Tool)
			}
			r.OK = pr.Error == "" && pr.Answer != ""
			set := map[string]bool{}
			for _, t := range r.Tools {
				set[t] = true
			}
			r.Hit = true
			for _, want := range g.ExpectTools {
				if !set[want] {
					r.Hit = false
				}
			}
			results[i] = r
		}(i, g)
	}
	wg.Wait()

	okN, hitN, steps := 0, 0, 0
	lat := make([]int64, 0, len(results))
	for _, r := range results {
		if r.OK {
			okN++
		}
		if r.Hit {
			hitN++
		}
		steps += len(r.Tools)
		lat = append(lat, r.Ms)
	}
	sort.Slice(lat, func(i, j int) bool { return lat[i] < lat[j] })
	var sum int64
	for _, v := range lat {
		sum += v
	}
	var p95 int64
	if len(lat) > 0 {
		p95 = lat[int(float64(len(lat)-1)*0.95)]
	}
	summary := map[string]any{
		"total": len(results), "success": okN, "toolHit": hitN,
		"successRate":  float64(okN) / float64(len(results)),
		"toolHitRate":  float64(hitN) / float64(len(results)),
		"avgSteps":     float64(steps) / float64(len(results)),
		"avgLatencyMs": float64(sum) / float64(len(results)),
		"p95LatencyMs": p95,
		"goals":        *goalsPath, "base": *base, "at": time.Now().Format(time.RFC3339),
	}
	out, _ := json.MarshalIndent(map[string]any{"summary": summary, "results": results}, "", " ")
	fmt.Println(string(out))
	if *outPath != "" {
		if err := os.WriteFile(*outPath, out, 0o644); err != nil {
			fmt.Fprintln(os.Stderr, "写文件失败：", err)
			os.Exit(1)
		}
	}
}
