package llm

import (
	"fmt"
	"net/http"
	"time"
)

// httpDoer 只包一层：禁代理、给超时。回环与国内直连都不该走系统代理。
type httpDoer struct {
	client *http.Client
}

func NewClient(base, key, model string, timeout time.Duration) *Client {
	if base == "" {
		base = DefaultBase
	}
	return &Client{BaseURL: base, APIKey: key, Model: model, Timeout: timeout}
}

// do：只限制「等响应头」的时间；流式响应一旦开始，靠逐块读取保活，不设总超时。
func (c *Client) do(req *http.Request, timeout time.Duration) (*http.Response, error) {
	cl := &http.Client{Transport: &http.Transport{
		Proxy:                 nil,
		ResponseHeaderTimeout: timeout,
		ForceAttemptHTTP2:     true,
	}}
	return cl.Do(req)
}

func newRequest(url string, body interface{ Read([]byte) (int, error) }, key string) (*http.Request, error) {
	req, err := http.NewRequest("POST", url, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("x-opencode-session", uuid4())
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("User-Agent", "vibe-learning/0.3")
	return req, nil
}

var _ = fmt.Sprintf
