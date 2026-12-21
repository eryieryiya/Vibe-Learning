# 学习顾问（Agent 应用）

接口：`POST /api/agent/plan`（只读工具 + 提案）与 `POST /api/agent/apply`（确认后执行写操作）。两者都需要登录/游客会话，并计入每日额度。

## 循环

1. Go 把固定 system prompt 与用户目标（≤200 字）发给模型（`llm.Client.Complete`）。
2. 模型每次只输出一行 JSON：
   - `{"tool":"due_list","args":{}}` → Go 执行工具，把结果（截断到 500 字）回填进下一轮提示；
   - `{"final":"..."}` → 结束，返回最终建议。
3. 最多 5 轮模型调用（4 次工具调用）；不是 JSON 时把文本当 final；模型不可用返回 502 `upstream_unavailable`。
4. `propose_slots` 只生成 `proposals`，**不写数据**；用户在前端点「应用时段」后，前端调用 `/api/agent/apply {"action":"set_slots","slots":[...]}`，Go 用 `normSlots` 再校验一次才写 `slots.json`。

## 工具白名单

| 工具 | 读/写 | 参数 | 返回 |
|---|---|---|---|
| `due_list` | 读 | 无 | 最多 10 条到期复习 |
| `topic_list` | 读 | 无 | 最多 15 条话题 |
| `stats` | 读 | 无 | `store.Stats()` JSON（截断 1500 字节） |
| `search` | 读 | `{"query":"..."}` | 标题/问题/标签命中的最多 5 条 |
| `propose_slots` | 提案 | `{"slots":[{"weekday":1,"time":"20:00","minutes":45}]}` | 经 `normSlots` 校验后进入 `proposals`，不写文件 |

`/api/agent/apply` 只接受 `action = "set_slots"`，其它一律 400；不会执行 shell、文件路径或外网请求。

## 返回

```json
{"answer":"…","steps":[{"tool":"due_list","args":{},"result":"…"}],
 "proposals":[{"action":"set_slots","title":"设置 1 个每周学习时段（不会自动写入）","slots":[…]}],
 "elapsedMs":1234,"model":"opencode-go/deepseek-v4.1-flash"}
```

前端 `web/src/features/agent/AgentCard.tsx`：按钮「帮我排今晚」，展示建议、提案确认按钮与工具轨迹。

## 测试与评测

- 假模型单测 `go/internal/api/agent_test.go`：工具→提案→final、未知工具报错回填、非 JSON 输出、模型报错、apply 白名单与非法时段、评测集完整性。
- 固定评测集 `go/internal/api/testdata/agent_goals.json`（20 条目标，标注期望工具）。
- 评测命令（对运行中的服务）：

```bash
# 本地单用户模式（无登录）：
go run ./cmd/agent-eval -base http://127.0.0.1:8770 -out /tmp/agent_eval.json
# 账号模式：加 -cookie "vl_sid=..."
```
输出 `successRate / toolHitRate / avgSteps / avgLatencyMs / p95LatencyMs` 与每条结果；数字记录在 `docs/EVAL.md`。
