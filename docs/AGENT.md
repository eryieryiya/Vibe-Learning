# 学习顾问（Agent 应用）

接口：`POST /api/agent/plan`，请求体 `{"goal": "可选，默认按现状排今晚"}`（≤ 200 字），需要登录/游客会话。

## 循环

1. Go 把固定 system prompt 与用户目标发给模型（OpenAI 兼容 chat completions，走项目里同一个 `llm.Client.Complete`）。
2. 模型每次只输出一行 JSON：
   - `{"tool":"due_list","args":{}}` → Go 执行只读工具，把结果（截断到 500 字）回填进下一轮提示；
   - `{"final":"..."}` → 结束，返回最终建议。
3. 最多 5 轮模型调用（即最多 4 次工具调用）；模型输出不是 JSON 时把文本当作 final；模型不可用返回 502 `upstream_unavailable`。

## 工具白名单（全部只读）

| 工具 | 参数 | 返回 |
|---|---|---|
| `due_list` | 无 | 最多 10 条到期复习（title / question / due） |
| `topic_list` | 无 | 最多 15 条话题（id / title / question / steps / due / reviews） |
| `stats` | 无 | `store.Stats()` 的 JSON（截断 1500 字节） |
| `search` | `{"query":"..."}` | 标题/问题/标签包含关键词的最多 5 条话题 |

未知工具返回错误文本，模型据此重试或直接给 final。工具不访问网络、不写数据、不调用外部 API。

## 返回

```json
{"answer":"…","steps":[{"tool":"due_list","args":{},"result":"…"}],"elapsedMs":1234,"model":"opencode-go/deepseek-v4.1-flash"}
```

前端 `web/src/features/agent/AgentCard.tsx` 放在首页，按钮「帮我排今晚」，展开可看工具轨迹。

## 安全边界与已知限制

- 只读工具，无副作用；不接收文件路径、不执行 shell。
- 工具结果与模型输出都直接给前端展示，可能包含话题标题；不含口令/邮箱。
- 单次请求最长约 5 分钟（client 超时 60 秒 × 5 轮由上层上下文约束），未做单独的并发/费用计数（生成额度只作用于 `/api/ask`）。
- 事件记录：成功后写 `events(kind='agent')`。
