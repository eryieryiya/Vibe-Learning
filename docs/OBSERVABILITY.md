# 可观测性（Observability）

目标：小服务器上不引入 Prometheus/Grafana 也能看清「活着没有、用了多少、哪里慢」；需要时能被标准工具抓取。

## 已有的四个面

| 面 | 位置 | 说明 |
|---|---|---|
| 存活 | `GET /healthz` | `{ok, version, uptime, topics, model, dataDir, backend}`；`uptime.yml` 每 30 分钟探测 `vars.UPTIME_URL`（未配置则跳过） |
| 指标 | `GET /metrics` | Prometheus 文本格式（见下），无第三方依赖 |
| 事件 | `events` 表 + `/api/admin/db` | 行为事件按天/类型聚合；后台概览「事件库（SQLite）」卡片展示行数 |
| 运维记录 | `vibe-deploy` / `vibe-backup` 定时器日志 | `journalctl -u vibe-deploy -n 50`、`journalctl -u vibe-backup` |

## `/metrics` 暴露的指标

```
# 进程
vibe_uptime_seconds <秒>
vibe_topics <当前账号可见话题数>
vibe_db_size_bytes <vibe.db 大小>

# 请求（按路径归类；class 只取固定枚举，避免高基数）
vibe_requests_total{class="ask",method="POST",status="200"} 12
vibe_requests_total{class="ask_stream",method="POST",status="200"} 3
vibe_requests_total{class="agent_plan",method="POST",status="200"} 5
vibe_request_seconds_sum{class="ask"} 123.400
vibe_request_seconds_count{class="ask"} 12

# 行为事件（从 SQLite 聚合）
vibe_events_total{kind="ask"} 15
vibe_events_total{kind="agent"} 5
```

class 枚举：healthz / metrics / ask / ask_stream / agent_plan / agent_apply / checkpoint / rebuild / lecture / review / topics / topic / api_other / static。

实现：`go/internal/api/metrics.go`；最外层 `metricsWrap` 用 `statusRecorder` 记录状态码与耗时，并透传 `Flush`（SSE 依赖）。

## 指标口径与用法

- 延迟看 `vibe_request_seconds_sum / vibe_request_seconds_count`（按 class 平均）；延迟分布暂未做直方图，只有 sum/count。
- 首图延迟的验收看流式接口：`/api/ask/stream` 的 `outline` 事件耗时（本地样例 7.6 秒）与 `done` 总耗时（31.5 秒）；生产上以 `vibe_request_seconds_sum{class="ask_stream"}` 与 `vibe_events_total{kind="ask"}` 对照。
- Prometheus 抓取示例（若日后部署）：

```yaml
scrape_configs:
  - job_name: vibe-learning
    metrics_path: /metrics
    static_configs:
      - targets: ["<服务器地址>:8081"]
```

- 该接口公开只读、不含用户内容；正式公开部署时建议在 nginx/Caddy 只允许监控网段访问 `/metrics`。

## 还没做的

- 结构化访问日志与 `X-Request-ID`（目前 Go 标准日志只输出启动信息，请求级日志靠 `/metrics` 与事件表）。
- 延迟直方图（需要 buckets 设计）。
- 告警（目前只靠 uptime workflow 变红与 GitHub 通知邮件）。
