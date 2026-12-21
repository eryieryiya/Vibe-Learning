# Agent 评测（docs/EVAL.md）

## 口径

- 评测集：`go/internal/api/testdata/agent_goals.json`，20 条目标，每条标注期望使用的工具（`due_list` / `topic_list` / `stats` / `search` / `propose_slots`）。
- 环境：本地单用户模式（`http://127.0.0.1:8862`），数据目录放 `seed/` 的两篇示例话题与概念；模型 `opencode-go/deepseek-v4.1-flash`（`VIBE_LEARNING_BASE_URL=https://opencode.ai/zen/go/v1`）；并发 4。
- 判定：
  - `success`：HTTP 200、无 `error`、`answer` 非空；
  - `toolHit`：实际调用的工具集合 **包含** 该条目标的 `expect_tools`；
  - 延迟为每次 `/api/agent/plan` 的端到端耗时（含模型推理与工具执行）。
- 运行时间：2026-12-21 23:09（+08:00）。命令：

```bash
cd go
go run ./cmd/agent-eval -base http://127.0.0.1:8862 -goals internal/api/testdata/agent_goals.json -out /tmp/agent_eval.json
```

## 结果

| 指标 | 数值 |
|---|---|
| 目标数 | 20 |
| 成功（有最终建议） | 20 / 20（100%） |
| 工具命中（包含期望工具） | 20 / 20（100%） |
| 平均工具调用次数 | 2.4 |
| 平均延迟 | 9,178 ms |
| p95 延迟 | 12,780 ms |

## 解读与局限

- 20 条目标覆盖五类工具；工具命中只是"是否调用了对的工具"，**没有**检查建议是否合理，也没有人工 1–5 分评分。面试里这组数字只能说明循环稳定、工具选择基本正确。
- 命中判定是"包含"而非"恰好"，模型多调用不相关工具时仍算命中；`avgSteps = 2.4` 说明大部分目标调用了 2–3 个工具，存在冗余调用的空间。
- 评测集由项目作者自拟且规模小（20 条），有对提示词过拟合的风险。下一步可扩到 50 条、加 10 条模糊/越界目标（如"帮我写周报"不应触发写工具）、并补人工评分与另一模型的对照。
- 假模型单测（`agent_test.go`）覆盖的是循环逻辑：工具结果回填、未知工具、非 JSON、错误、apply 白名单，与线上评测互补。
