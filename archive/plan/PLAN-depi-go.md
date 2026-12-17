# 摆脱 pi 依赖 + Go 重构：整改计划

写于 2026-12-14。基于当前代码实测，内容来自验证结果。

---

## 0. 结论

**摆脱 pi：可行，1–2 天。** pi 在项目里只充当「一次性模型客户端」——`call_pi()` 起一个 node 子进程，带 `--no-tools --no-skills --no-sessions` 发一句话，读回 `message_end` 事件。它没有用到 pi 的工具、技能、会话能力。直连 provider 的 OpenAI 兼容接口已经实测通过。

**Go 重构：可行，但那是另一件事。** 后端 4,072 行 Python、129 个函数、47 个 API、219 条自检。重写能换来单二进制分发与更低内存，代价是 12–20 个工作日和一轮回归风险。**建议先做第一阶段，Go 改造分片进行、双栈并行，不做一次性推倒。**

---

## 1. 现状与证据

### 1.1 pi 被当作什么在用

```python
args = [node, pi_cli(), "-p",
        "--provider", CFG["provider"], "--model", model or CFG["model"],
        "--mode", "json", "--no-tools", "--no-extensions", "--no-skills",
        "--no-context-files", "--no-prompt-templates", "--thinking", "off",
        "--no-session", "--system-prompt", system, "--", prompt]
p = subprocess.run(args, ..., timeout=timeout)
```

全部调用点（7 处）：生成、节点注释、体系拆解、追问、答疑、修订、润色。没有一处依赖 pi 的 agent 能力。

### 1.2 直连实测（今天跑的）

| 项 | 值 |
|---|---|
| 端点 | `https://opencode.ai/zen/go/v1/chat/completions` |
| 认证 | `Authorization: Bearer <key>`，key 在 `~/.pi/agent/auth.json` → `opencode-go.key` |
| 必需头 | `x-opencode-session: <uuid>`，缺了返回 400 `MissingSessionID` |
| 结果 | HTTP 200，2.2s，正常返回正文与 usage（含 cost） |
| 注意 | 必须绕开系统代理（`ProxyHandler({})`），否则 403/超时 |

也就是说：**pi 可以整段删掉，换成 100 行左右的 HTTP 客户端。**

### 1.3 规模

| 文件 | 行数 |
|---|---|
| server.py | 4,072 |
| selfcheck.py | 944 |
| daemon.py | 388 |
| organize.py / report.py | 248 |
| fsrs.py | 89 |
| 前端 js/ + css/ | 约 4,500 |

---

## 2. 第一阶段：去掉 pi（1–2 天）

### A. 抽 LLM 客户端（0.5 天）

新增 `llm.py`：

```python
def complete(prompt, system, model, timeout, backend="http"):
    if backend == "pi":   return _via_pi(...)      # 现有逻辑原样搬过来
    if backend == "http": return _via_http(...)
```

- `_via_http`：urllib + `ProxyHandler({})`，POST `/chat/completions`，带 `x-opencode-session`（每次请求一个新 uuid），返回 `choices[0].message.content`。
- 404/401/400 分别抛 `LLMBadKey` / `LLMRateLimit` / `LLMBadRequest`，保留现有 `err_brief` 日志格式。
- `call_pi()` 改成薄壳：`return llm.complete(...)`，调用点一处不改。

**验收**：`PI_BACKEND=http` 下跑一遍生成、追问、评分、节点注释，输出结构一致；`selfcheck.py` 219 项仍全过。

**回滚**：`PI_BACKEND=pi` 一条环境变量切回。

### B. 密钥与配置归位（0.5 天）

优先级：`VIBE_LEARNING_API_KEY` 环境变量 → `data/config.json` → `~/.pi/agent/auth.json`（兼容读取，只读）。
启动时打印「当前用 http 后端，key 来源：config」，不打印 key。

**验收**：删掉 pi 安装目录后，服务仍能生成。

### C. 清理 pi 痕迹（0.5 天）

- 删 `pi_cli()`、`PI_CLI` 探测、`--no-*` 参数拼装。
- `README` / `USAGE` 里「需要先装 pi」改成「填一个 API key」。
- `daemon.py` 的健康检查不再检查 pi 是否存在。

**风险**：provider 侧若将来要求 pi 签名，会退回 400。保留 `backend=pi` 分支即可兜底。

---

## 3. 第二阶段：Go 重构（建议分五刀）

### 3.1 目录

```
vibepi/
├── cmd/vibe-learning/main.go          启动、路由注册、信号处理
├── internal/store/             JSON 读写、原子写、目录布局（与 data/ 完全一致）
├── internal/spec/              schema、validate() 的修复逻辑、extract_json
├── internal/llm/               OpenAI 兼容客户端、超时、重试、限流
├── internal/generate/          提问→spec、追问补页、节点注释、改写
├── internal/schedule/          FSRS + SM-2 双算法（fsrs.py 平移）
├── internal/quality/           评分、critic、修订
├── internal/api/               47 个路由的 handler
└── internal/export/            Markdown、Anki TSV、备份 zip
```

规则：**API 契约一字不改**（路径、请求体、返回体），前端零改动。

### 3.2 数据兼容

- 继续用 `data/topics/*.json`、`data/concepts/*.json`、`data/courses/*.json`。
- 原子写：写临时文件 → `os.Rename`，与 Python 侧一致。
- 单实例锁：`data/.lock`（flock），Python 与 Go 不能同时写同一份数据；切换期用端口区分（8770 Python / 8771 Go），共读不共写。

### 3.3 分刀顺序（每刀都能独立上线）

| 刀 | 内容 | 工时 | 验收 |
|---|---|---|---|
| 1 | store + 只读 API（topics、concepts、courses、stats、search） | 2–3 天 | 与 Python 返回 JSON 结构一致（脚本 diff） |
| 2 | schedule（FSRS/SM-2）+ review/edit/note 写接口 | 2 天 | 219 条里排期相关断言全过 |
| 3 | llm + generate（ask/clarify/followup/node/rewrite） | 3–5 天 | 同一 prompt 生成结构等价，耗时不超过 Python 1.3 倍 |
| 4 | quality（grade/critic/revise）+ doubts + course | 3–5 天 | 评分分布与 Python 对照，误差 ≤1 档 |
| 5 | export、backup/restore、daemon 化、单二进制打包 | 2 天 | 双击启动、健康检查、自动重启 |

合计 **12–20 个工作日**（全职）。兼职按 4–6 周算。

### 3.4 测试策略

1. **把 219 条自检平移成 Go 表驱动测试**：`selfcheck.py` 已经按功能分组（extract、validate、gates、retry、review、grading、quality、settings、concepts、course、fsrs、recall、suggest/export），一组一个 `_test.go`。
2. **契约测试**：同一批请求（40 个）分别打 8770 与 8771，比较状态码 + JSON 字段集合 + 关键字段值，允许时间戳、id 差异。
3. **回归场景**：生成一篇 → 点节点 → 追问 → 自测 → 复习 → 体系生成一节 → 导出，全程无 4xx/5xx。
4. **性能门槛**：`/api/stats` p95 < 50ms、`/api/concepts` < 100ms（100 张卡）、生成 40–90s（不比现在慢）。

### 3.5 切换与回滚

- 双栈并行至少一周：8770 Python 主用，8771 Go 只读对跑。
- 写接口开放前先做一次数据备份（现成的 `/api/backup`）。
- 正式切换只改 `启动 Vibe-Learning.vbs` 里的端口与可执行文件。
- 回滚：把 vbs 改回去，Python 侧代码保持可用直到 Go 稳定两周。

---

## 4. 风险表

| 风险 | 影响 | 对策 |
|---|---|---|
| `extract_json` / `validate()` 的容错细节多 | Go 版解析更严格会把能用的输出判废 | 先写 30 条畸形样本做对照测试，再动生成链路 |
| 并发闸门（`_PI_GATE`、`_COURSE_GEN_LOCK`）语义 | 并发打爆额度或互相阻塞 | Go 用 semaphore + 带时间戳的 map，行为逐条对齐 |
| Windows 原子写与文件锁 | 数据损坏 | 统一临时文件 + rename；单实例锁 |
| 模型超时与重试 | 有的请求 110s | Go 侧 timeout 可配，保留 180s 起 |
| 前端依赖的字段名 | 少一个字段就白屏 | 契约测试覆盖字段集合 |
| 重写引入回归 | 学习数据受影响 | 双栈并行 + 219 条断言 + 备份 |

---

## 5. 不建议做的

1. **不要一次删 Python。** 先并跑，再切。
2. **不要动前端。** 这次整改是后端内部替换，F/E 契约不变，否则风险翻倍。
3. **不要为 Go 引入 ORM 或 Web 框架。** 标准库 + `net/http` 足够，依赖越少越好。
4. **不要把「摆脱 pi」和「换语言」绑在一起验收。** 前者 1–2 天见效，后者是数量级更大的工程，绑在一起会让前者被后者拖住。

---

## 6. 今天就能动的第一步

1. 新增 `llm.py`，`PI_BACKEND=http` 跑通生成与评分，观察 3 天。
2. 把 `call_pi` 改成一行转发。
3. 观察期结束后删 pi 探测代码，更新 README。

这三步不碰数据结构、不碰前端、不碰 Go，出问题一条环境变量切回。


---

## 7. 进度（2026-12-14 更新）

| 阶段 | 状态 | 证据 |
|---|---|---|
| 第一阶段：脱离 pi | **已完成**（标签 `no-pi`） | 生成 95.3s / 评分 7.5s / 节点注释 13.8s 全走 http；自检 225 项 |
| Go 第一刀：只读 API | **已完成** | topics / topic / concepts / concept，`tools/parity.py` 差异 0 |
| Go 第二刀：体系读接口 | **已完成** | courses / course/{id}（含 mastery、next 建议），差异 0 |
| Go 第三刀：设置与统计 | **已完成** | settings / stats / due；默认值用 Python 导出的快照做 go:embed，合并规则一致 |
| Go 第四刀：写接口 + FSRS | **已完成（自评分支）** | 原子写、FSRS-4.5 平移、/api/review；`tools/review_parity.py` 差异 0 |
| Go 第五刀：生成链路 | **已完成（基础版）** | llm 流式客户端、extract_json/validate 平移、/api/ask 落盘话题与概念卡；实测 50s/4 页 |
| Go 第六刀：整站可跑 | **已完成** | 静态文件服务、设置写入、连线/建议/删除、节点注释、改写、回忆、导出 |
| Go 第七刀：数据类接口 | **已完成** | 疑点、回收站、手改回滚、排期、我的笔记、搜索、术语、笔记清单、备份清单/创建；`tools/parity_misc.py` 9 项差异 0 |
| Go 第八刀：按 `archive/plan/SPEC-go-remaining.md` 收尾 | **已完成** | 自动评分（含覆盖判定）、追问、备份恢复、体系生成/学习/绑定/解绑、clarify/expand/restyle/doubt-auto/quality/report/sweep/tags/backfill-tags、笔记索引/导出/单篇、meta、plan；`tools/parity_round2.py` 全项差异 0 |
| 切换 | **已完成** | `daemon.py` 默认拉起 `bin/vibe-learning.exe`（`VIBE_LEARNING_ENGINE=python` 可回退）；8770 已由 Go 监听；`start.bat` 同步切换；`tools/functest_go.py` 51 项全通过，守护进程重启验证通过 |

跑对比：`python tools/parity.py`，退出码 0 表示两侧契约一致。
