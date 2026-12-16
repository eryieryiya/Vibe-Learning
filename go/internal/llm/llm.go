// Package llm 是 llm.py 的 Go 版：直连 OpenAI 兼容接口，流式读取。
package llm

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const DefaultBase = "https://opencode.ai/zen/go/v1"

type Client struct {
	BaseURL string
	APIKey  string
	Model   string
	Timeout time.Duration
	HTTP    *httpDoer
}

func uuid4() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%s-%s-%s-%s-%s", hex.EncodeToString(b[0:4]), hex.EncodeToString(b[4:6]),
		hex.EncodeToString(b[6:8]), hex.EncodeToString(b[8:10]), hex.EncodeToString(b[10:16]))
}

// APIKey 的查找顺序与 llm.py 一致：环境变量 → data/config.json → ~/.pi/agent/auth.json。
func APIKey(root string) (string, string) {
	for _, env := range []string{"VIBE_LEARNING_API_KEY", "OPENCODE_GO_API_KEY"} {
		if v := strings.TrimSpace(os.Getenv(env)); v != "" {
			return v, "env:" + env
		}
	}
	if root != "" {
		if b, err := os.ReadFile(filepath.Join(root, "config.json")); err == nil {
			var d map[string]any
			if json.Unmarshal(b, &d) == nil {
				for _, k := range []string{"api_key", "apiKey", "key"} {
					if s, ok := d[k].(string); ok && strings.TrimSpace(s) != "" {
						return strings.TrimSpace(s), filepath.Join(root, "config.json")
					}
				}
			}
		}
	}
	home, _ := os.UserHomeDir()
	legacy := filepath.Join(home, ".pi", "agent", "auth.json")
	if b, err := os.ReadFile(legacy); err == nil {
		var d map[string]any
		if json.Unmarshal(b, &d) == nil {
			if p, ok := d["opencode-go"].(map[string]any); ok {
				if s, ok := p["key"].(string); ok && strings.TrimSpace(s) != "" {
					return strings.TrimSpace(s), legacy
				}
			}
		}
	}
	return "", ""
}

func ModelID(model string) string {
	m := strings.TrimSpace(model)
	if i := strings.LastIndex(m, "/"); i >= 0 {
		return m[i+1:]
	}
	return m
}

// Complete：一次补全，返回全文。流式读取，避免长回答被判读超时。
func (c *Client) Complete(system, prompt string) (string, error) {
	if c.APIKey == "" {
		return "", errors.New("没有可用的 API key：设置 VIBE_LEARNING_API_KEY，或写 data/config.json")
	}
	body, _ := json.Marshal(map[string]any{
		"model":  ModelID(c.Model),
		"stream": true,
		"messages": []map[string]string{
			{"role": "system", "content": system},
			{"role": "user", "content": prompt},
		},
	})
	url := strings.TrimRight(c.BaseURL, "/") + "/chat/completions"
	req, err := newRequest(url, bytes.NewReader(body), c.APIKey)
	if err != nil {
		return "", err
	}

	timeout := c.Timeout
	if timeout <= 0 {
		timeout = 240 * time.Second
	}
	resp, err := c.do(req, timeout)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != 200 {
		raw := make([]byte, 400)
		n, _ := resp.Body.Read(raw)
		msg := string(raw[:n])
		switch resp.StatusCode {
		case 401, 403:
			return "", fmt.Errorf("密钥被拒（HTTP %d）：检查 API key 是否过期", resp.StatusCode)
		case 429:
			return "", errors.New("被限流（HTTP 429），稍后再试")
		}
		return "", fmt.Errorf("接口返回 HTTP %d：%s", resp.StatusCode, msg)
	}

	ctype := resp.Header.Get("Content-Type")
	if !strings.Contains(strings.ToLower(ctype), "event-stream") {
		var data map[string]any
		if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
			return "", err
		}
		return pickContent(data)
	}

	out := strings.Builder{}
	sc := bufio.NewScanner(resp.Body)
	sc.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		payload := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if payload == "[DONE]" || payload == "DONE" {
			break
		}
		var ev map[string]any
		if json.Unmarshal([]byte(payload), &ev) != nil {
			continue
		}
		ch, _ := ev["choices"].([]any)
		if len(ch) == 0 {
			continue
		}
		m, _ := ch[0].(map[string]any)
		d, _ := m["delta"].(map[string]any)
		if piece, ok := d["content"].(string); ok && piece != "" {
			out.WriteString(piece)
		}
	}
	text := strings.TrimSpace(out.String())
	if text == "" {
		return "", errors.New("模型返回空内容")
	}
	return text, nil
}

func pickContent(data map[string]any) (string, error) {
	ch, _ := data["choices"].([]any)
	if len(ch) == 0 {
		b, _ := json.Marshal(data)
		return "", fmt.Errorf("接口没返回 choices：%s", string(b)[:min(200, len(b))])
	}
	m, _ := ch[0].(map[string]any)
	msg, _ := m["message"].(map[string]any)
	if s, ok := msg["content"].(string); ok && strings.TrimSpace(s) != "" {
		return strings.TrimSpace(s), nil
	}
	if s, ok := msg["reasoning_content"].(string); ok && strings.TrimSpace(s) != "" {
		return strings.TrimSpace(s), nil
	}
	return "", errors.New("模型返回空内容")
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
