package llm

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

// CompleteVision：多模态补全（图片 + 提示词），用于图片 OCR。要求模型支持 image_url 输入。
func (c *Client) CompleteVision(system, prompt string, image []byte, mime string) (string, error) {
	if c.APIKey == "" {
		return "", errors.New("没有可用的 API key：设置 VIBE_LEARNING_API_KEY，或写 data/config.json")
	}
	if mime == "" {
		mime = "image/png"
	}
	userContent := []any{
		map[string]any{"type": "text", "text": prompt},
		map[string]any{"type": "image_url", "image_url": map[string]any{"url": "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(image)}},
	}
	body, _ := json.Marshal(map[string]any{
		"model":  ModelID(c.Model),
		"stream": false,
		"messages": []any{
			map[string]any{"role": "system", "content": system},
			map[string]any{"role": "user", "content": userContent},
		},
	})
	url := strings.TrimRight(c.BaseURL, "/") + "/chat/completions"
	req, err := newRequest(url, bytes.NewReader(body), c.APIKey)
	if err != nil {
		return "", err
	}
	timeout := c.Timeout
	if timeout < 90*time.Second {
		timeout = 90 * time.Second
	}
	resp, err := c.do(req, timeout)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		raw := make([]byte, 400)
		n, _ := resp.Body.Read(raw)
		return "", fmt.Errorf("接口返回 HTTP %d：%s", resp.StatusCode, string(raw[:n]))
	}
	var data map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
		return "", err
	}
	return pickContent(data)
}
