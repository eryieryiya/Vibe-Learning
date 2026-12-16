# Go 后端收尾 Spec（剩余 17 个路由 + 3 处半成品）

> 状态：**已完成（2026-12-15，提交 5f41038）**。20 项全部落地，`tools/parity_round2.py` 差异 0；8770 已由 Go 后端接管（见 `archive/plan/PLAN-depi-go.md` 与 `DEVLOG.md` 第 11 节）。

> 定位：本文件是 Go 侧补齐剩余接口的施工说明。每个条目写清入参、返回、落盘、校验与验收方式。
> 事实来源一律以 `server.py` 与 `report.py` 的同名函数为准；两侧字段名、错误串、边界夹取保持相同。
> 当前双栈：Python `8770`、Go `8771`，两边读同一份 `data/`。

---

## 0. 范围与完成标准

| 编号 | 条目 | Python 源 | 类型 |
|---|---|---|---|
| R1 | `/api/review` 自动评分分支 | `handle_review`、`grade_answer`、`_norm_grade` | 半成品 |
| R2 | `/api/ask` 追问分支 | `ask_followup`、`compact_spec`、`split_intent` | 半成品 |
| R3 | `/api/backup` 恢复 | `restore_backup` | 半成品 |
| G1 | `POST /api/course` | `handle_course_create`、`make_course`、`course_view` | 新做 |
| G2 | `POST /api/course/learn` | `handle_course_learn` | 新做 |
| G3 | `POST /api/course/link` | `handle_course_link` | 新做 |
| G4 | `POST /api/unlink` | `handle_unlink` | 新做 |
| Q1 | `POST /api/clarify` | `handle_clarify` | 新做 |
| Q2 | `POST /api/expand` | `handle_expand` | 新做 |
| Q3 | `POST /api/restyle` | `handle_restyle`、`spec_style_hits`、`_rewrite_details` | 新做 |
| Q4 | `POST /api/doubt/auto` | `handle_doubt_auto`、`resolve_one` | 新做 |
| Q5 | `GET /api/quality/{id}` | 路由内联 | 新做 |
| Q6 | `GET /api/report` | `report.weekly_report` | 新做 |
| Q7 | `POST /api/sweep` | `handle_sweep`、`run_sweep`、`sweep_candidates` | 新做 |
| Q8 | `POST /api/tags` | `handle_tags` | 新做 |
| Q9 | `POST /api/backfill-tags` | `handle_backfill_tags`（599 行） | 新做 |
| M1 | `GET /api/notes/index` | `rebuild_notes_index` | 新做 |
| M2 | `POST /api/notes/export` | `export_all_notes`、`note_markdown` | 新做 |
| M3 | `GET /api/note/{tid}` | `to_markdown` | 新做 |
| M4 | `POST /api/topic/meta` | `handle_topic_meta` | 新做 |
| M5 | `GET /api/plan` | 路由内联（读 `settings.plan`） | 新做 |

**完成的判据**（三条全过才算做完）：

1. 同一份数据、同一份入参，两侧 JSON 逐字段相同（时间戳、绝对路径、随机 id 除外）。
2. 写接口在临时数据副本上跑，落盘文件结构与 Python 版一致（键集合相同，数组顺序相同）。
3. 浏览器在 `8771` 上走通对应入口，`window.__errs` 为空。

暂不并列的项目（需要单独立项，不并入本轮）：`quality_new_steps` 后台线程、`sweep` 的定时触发、
`report.notify` 系统通知。

---

## 1. 通用约定

**1.1 请求体与错误**

- 写接口只收 `POST`，体为 JSON 对象；解析失败回 `400 {"error":"bad json"}`（Go 现有 `readBody` 已统一）。
- 业务校验失败回 `400`，对象不存在回 `404`，模型不可用的降级回 `200` 且带 `ok:false` 或 `degraded:true`（与 Python 逐条对齐，不可自行改成 5xx）。
- 错误串照抄 Python 的中文原文，前端有按字符串分支的地方。

**1.2 模型调用**

- 统一走 `llm.Client.Complete(system, prompt)`。系统提示词一律从 Python 导出成 `go/internal/generate/prompts.json` 快照再 `go:embed`，不在 Go 里另写一份。
- 需要新增导出的提示词：`GRADE_SYSTEM`、`FOLLOWUP_SYSTEM`、`COURSE_SYSTEM`、`CLARIFY_SYS`、`DOUBT_RESOLVER`、`CRITIC_SYSTEM`、`REVISE_SYSTEM`、`LANG_RULES`（`DOUBT_RESOLVER` 与 `GRADE_SYSTEM` 末尾拼了 `LANG_RULES`，导出时用拼好的成品）。
- 超时：`clarify` 25 秒；`resolve_one` 默认 90 秒；其余读 `settings.generate.timeout`（当前是字符串 `"120"`，解析要容错）。
- 并发限制：Python 侧有 `_PI_GATE` 与 `_COURSE_GEN_LOCK`。Go 侧加一个带缓冲 channel（容量 2）做全局闸门，课程生成另加 `map+mutex` 的 5 分钟锁，键为 `courseId:nodeId`。

**1.3 落盘**

- 一律 `store.SaveTopic`（话题）、`store.SaveConcept`（概念）、`store.SaveJSONAtomic`（其他 JSON，本轮新增于 `store/io.go`）。
- 话题字段顺序不敏感，但 `turns`、`reviews`、`edits`、`doubts` 这些数组必须按追加顺序，不重排。

**1.4 时间**

- 统一用秒级 float 时间戳（`float64(time.Now().Unix())`）。注意 Python 的 `time.time()` 带小数，对拍时按 1 秒容差比。

---

## R1 `/api/review` 自动评分分支

**现状**：`go/internal/api/review.go` 只做自评分支。缺 `selfScore` 时直接回
`{"ok":false,"source":"self","message":"自动评分不可用，请自评"}`，前端因此退到自评按钮。

**入参**：`{id, qIndex, answer}`，无 `selfScore`。

**流程**（对齐 `handle_review` 第 1 段）：

1. 取 `quiz[qIndex]`；`qIndex` 越界回 `400 {"error":"no such question"}`。
2. `ref = quiz[qIndex].a`，`context = detail_context(spec)`（各页 `caption+detail` 拼接，实现时照 `detail_context` 原文）。
3. `grade_answer(rec.question, ref, context, answer)`：
   - `settings.grading.enabled` 为假 → 返回 `None`；
   - `answer` 去空白为空 → 直接返回规则分数：`{"score":0,"verdict":"空白","covered":[],"missing":[],"correction":"没有作答","model":"rule","rubric":"v1","elapsed":0.0}`；
   - 否则组装 prompt（问题 / 参考答案 / 相关讲解 / 学生答案四段），按 `[grading.model, CFG.grade_fallback 或 generate.model]` 顺序尝试，每个模型用 `grading.timeout` 超时；
   - 用 `GRADE_SYSTEM` + `_norm_grade` 规整：`score` 夹到 0..3、`verdict` 取 8 字、`covered` 4 条 × 60 字、`missing` 3 条 × 60 字、`correction` 160 字；
   - 全部失败 → `None` → 回 `{"ok":false,"source":"self","message":"自动评分不可用，请自评"}`。
4. 成功时 `score = auto.score`，`source = "auto"`。

**要改的第二个地方（重要）**：覆盖判定。

- Python 写进记录的是 `"auto": {...dict...}`（字典，真值）或 `None`；判定条件是 `r.get("auto")` 为真且 `now - at < 900`。
- Go 现在把它当 `bool` 断言（`m["auto"].(bool)`），自动评分接上之后这一支永远不成立，覆盖会变成新增。
- 改法：写一个 `isAutoTruthy(v any) bool`，字典非空、布尔真都算真；`entry` 的 `auto` 字段存字典或 `nil`，`selfScore` 在自动分支写 `nil`（Python 是 `None if auto else score`）。

**不改的部分**：轮次推进、轮末平均分、FSRS 状态、`pendingRound`、`leech`。这些第四刀已对拍通过（差异 0）。

**验收**：

| 用例 | 输入 | 期望 |
|---|---|---|
| 越界题号 | `qIndex=99` | 400 `no such question` |
| 空答案 | `answer=""` | `score=0`、`verdict=空白`、`source=auto`，记录里 `finalScore=0` |
| 关评分开关 | `grading.enabled=false` | 200 `ok:false source:self` |
| 覆盖 | 先自动评分，再 15 分钟内提交 `selfScore` | 记录条数不变，该条 `override=true`、`selfScore` 改为提交值、`finalScore` 同步 |
| 轮末排期 | 4 题答满 | `intervalDays`、`policy.stability`、`fsrs` 与 Python 同值（沿用 `tools/review_parity.py`） |

**对拍提示**：模型输出不可复现，自动分支比字段集合与类型，不比文本；规则分支（空答案）可全字段比。

---

## R2 `/api/ask` 追问分支

**现状**：`ask.go` 只做新建，忽略 `topicId` 与 `mode`。

**路由与分流**（照 Python `do_POST`）：

- `mode = 去空白小写(body.mode) or split_intent(question) 的意图`；不属于 `new`/`follow` 时置空。
- `mode == "new"` 时忽略 `topicId`；否则取 `body.topicId`。
- `topicId` 非空 → 走追问；为空 → 走现有新建路径。

**追问流程**（`ask_followup(tid, q, force_follow = (mode=="follow"))`）：

1. 话题不存在 → `404 {"error":"no such topic"}`；`spec.steps` 为空 → `404 {"error":"这篇还没有图"}`。
2. `turn_id = "t" + (len(turns)+1)`。
3. prompt = `已有图（compact_spec 后的 JSON）` + `学生的追问：q`；`force_follow` 时追加"要留在这张图里，不要输出 outOfScope"那段话。
4. 用 `FOLLOWUP_SYSTEM` 调模型；JSON 解析失败时带一句"请只输出一个 JSON 对象"重试一次。
5. 返回结构按 `kind` 分流：

| kind | 返回 |
|---|---|
| `out_of_scope` / `too_big` | 原样字段 + `{id: tid, mode: mode or "auto"}` |
| `chat` | 原样字段 + `{id, mode, elapsed}` |
| `patch` | `{id, kind:"patch", turnId, mode, spec, info, note, turns, quality, elapsed}` |

6. `patch` 的落盘：把模型给的增量合并进 `spec`（节点、边、页、quiz），`turns` 追加一条（`id`、`q`、`at`、`kind`、`addedNodes`、`addedSteps`），然后写回。

**说明**：Python 在 `patch` 之后起 `quality_new_steps` 后台线程复核新增页。Go 本轮**不做**这项，返回里不写 `quality` 的新值（保持原值），并在 `archive/plan/PLAN-depi-go.md` 记录差异。前端不依赖它。

**需要新增**：`FOLLOWUP_SYSTEM` 提示词导出；`compact_spec(spec)` 平移（去掉长文本、保留结构）；`split_intent` 平移（若尚未有）。

**验收**：

| 用例 | 期望 |
|---|---|
| 不存在的 topicId | 404 `no such topic` |
| `mode=new` 且带 topicId | 新建话题，返回新 id |
| 追问命中 | 返回 `kind=patch`，`turns` 长度 +1，`spec.steps` 末尾多出新页 |
| 追问超范围 | 返回 `kind=out_of_scope`，话题文件未改动（比 `updatedAt`） |

---

## R3 `/api/backup` 恢复

**现状**：`str(b["action"]) == "restore"` 时回 `{"ok":false,"message":"Go 版暂未实现备份恢复…"}`。

**流程**（`restore_backup(name)`）：

1. 名字不匹配 `^vibe-\d{8}-\d{6}\.zip$` → `400 {"error":"非法备份名"}`；文件不存在 → `404 {"error":"备份不存在"}`。
2. 逐个成员检查：规范化路径，以 `..` 或 `/` 开头跳过（zip slip）。
3. 只接受三类目录成员（`topics/`、`courses/`、`notes/`）与根下的 `settings.json`；其余跳过。
4. 目录成员写到 `data/<目录>/<basename>`，跳过隐藏文件；`settings.json` 直接覆盖。
5. 返回 `{"ok":true,"name":name,"restored":{"topics":n,"courses":n,"notes":n,"settings":0|1}}`。
6. 读 zip 出错 → `500 {"error":"恢复失败"}`。

**与 Python 的一处差异**：Python 不备份现网数据就直接覆盖。Go 侧保持同样行为（不额外加自动备份），避免与 Python 对拍时落盘不一致；恢复前的备份由用户用 `action` 缺省的创建分支自行做。

**验收**：创建一份备份 → 改一个标题 → 恢复 → 标题回到备份时的值，`restored` 计数与 Python 相同。

---

## G1–G4 体系类

### G1 `POST /api/course`

- 入参：`{title, goal?}`；`title` 截 60 字，空则 `400 {"error":"need title"}`；`goal` 截 120 字。
- `make_course(title, goal)`：prompt 为 `领域：title` + 可选 `学习目标：goal` + `请给出概念依赖图。`；`COURSE_SYSTEM` 调模型；JSON 坏时重试一次。
- 规整：节点最多 16 个；`id` 只留 `[0-9a-zA-Z_-]` 截 12 字，重复加 `_2`；`label` 截 24 字、`plain` 截 40 字；`deps` 先去重、只保留存在的 id 且不等于自身；**少于 4 个节点抛错**（走「生成失败」分支）。
- 每个节点写 `rank`：由 `_ranks_from_deps` 计算依赖深度后夹到 6；`edges` 由 `deps` 反推，每条 `{from, to, label:""}`。
- 课程 id 格式 `%Y%m%d-%H%M%S-<hex4>`（与话题 id 同构）；`title` 取模型值或输入值截 40 字，`summary` 取模型值或 `goal` 截 120 字。
- 落盘 `courses/<id>.json`。返回 `{"ok":true,"course": course_view(course)}`。
- `course_view`：每个节点附 `mastery`；`topicId` 对应的话题若处于 `generating` 状态，则该节点 `mastery="none"` 且加 `generating:true`；另算 `learned` 计数与建议下一步 `next`（照原函数其余部分）。
- 加 `_COURSE_GEN_LOCK`（5 分钟）。超时回 `200 {"ok":false,"message":"生成超时，再试一次"}`，其他异常回 `200 {"ok":false,"message":"生成失败，再试一次"}`。

### G2 `POST /api/course/learn`

- 入参：`{courseId, nodeId}`。课程不存在 → 404 `no such course`；节点不存在 → 404 `no such node`。
- 节点已有 `topicId` 且话题有效 → `{"ok":true,"topicId":…,"created":false,"spec":…}`，不重新生成。
- 否则加锁后生成：先建一条 `generating=true` 的占位话题（前端据此显示占位卡），再调生成链路，成功后写 `spec`、清 `generating`、节点 `topicId` 回填、返回 `{ok:true, topicId, created:true, spec}`。
- 同键并发：5 分钟内重复请求回 `{"ok":false,"message":"正在生成，请稍候"}`（照原函数该分支）。

### G3 `POST /api/course/link`

- 入参：`{courseId, nodeId, topicId}`。课程不存在 → 404；节点与话题任一无效 → `400 {"error":"bad node or topic"}`。
- 动作：`node.topicId = topicId`，写回课程。返回 `{"ok":true}`。

### G4 `POST /api/unlink`

- 入参：`{topicId}`。话题不存在 → 404 `no such topic`。
- 动作：取 `rec.course.id`；对应课程里 `topicId` 匹配的节点置 `null` 并写回；`rec` 删除 `course` 字段；写回话题。返回 `{"ok":true}`。

**验收**：创建课程 → 结构无环且节点数 8–16 → learn 生成一篇 → `GET /api/courses` 里该节点 `mastery` 变化 → unlink 后节点 `topicId` 为 `null`、话题无 `course` 键；`/api/unlink` 与 G3 均对齐 Python 的 404/400 分支。

---

## Q1–Q9 模型质检类

### Q1 `POST /api/clarify`

- 入参：`{question}`，截 300 字，空回 `400 {"error":"question required"}`。
- `CLARIFY_SYS`、超时 25 秒；返回 `{"ok":true,"questions":[{"q":…,"options":[…]}]}`：最多 2 问，`q` 截 80 字，`options` 最多 3 项、每项 20 字。
- 模型失败或 JSON 坏 → `{"ok":true,"questions":[],"degraded":true}`（前端据此直接生成）。

### Q2 `POST /api/expand`

- 入参：`{id}`。话题不存在 → 404 `no such topic`。
- 只补详情，不改骨架：prompt 内放骨架 JSON（`title`、`summary`、节点 `id/label/plain`、边 `from/to/label`、页 `caption/focus`），要求 `steps` 与骨架逐条对应。
- 回填：`detail` 截 900 字（模型没给就保留原值）；`points` 最多 5 条、每条 40 字；`quiz` 最多 6 条（`q` 120 字、`a` 500 字），非空才覆盖 `spec.quiz`。
- 写 `expandedAt`。返回 `{"ok":true,"steps":n,"quiz":m,"id":…}`；异常回 `200 {"error":"expand_failed","message":"补详解失败了，再试一次"}`。

### Q3 `POST /api/restyle`

- 入参：`{id}`。先算 `spec_style_hits(spec)` 数量；为 0 直接回 `{"ok":true,"changed":false,"before":0,"after":0}`。
- 最多两轮改写命中的页（`_rewrite_details`）；命中数不变或不降就停。
- 写 `spec.style = {hits, before, fixed:true, items:[…]}`，`edits` 追加 `{at, kind:"style", before, after}`。
- 返回 `{"ok":true,"changed":true,"before":b,"after":a,"spec":spec}`；首轮改写失败回 `200 {"ok":false,"message":"改写失败，再试一次"}`。

### Q4 `POST /api/doubt/auto`

- 入参：`{topicId?, limit?}`。`limit` 夹到 1..3，缺省 2。
- 目标：给了 `topicId` 就取该篇 `status ∈ {open, investigating}` 的前 `limit` 条；否则取全库 `open` 的前 `limit` 条。
- 每条走 `resolve_one`：`DOUBT_RESOLVER`（拼 `LANG_RULES`）、超时 90 秒；`verdict ∈ {resolved, accepted, needs_user}`；`patch` 非空且 `page` 有效时改写该页正文，并在 `edits` 记一条；`resolved` 写 `resolution`，`accepted` 保持 open 并把 `resolution` 写成结论。
- 返回 `{"ok":true,"checked":n,"resolved":r,"accepted":a,"fixed":f,"results":[…]}`；`fixed` 是 `changedPage` 为真的条数；异常回 `200 {"ok":false,"message":"核查失败，稍后再试"}`。

### Q5 `GET /api/quality/{id}`

- 话题不存在 → 404。返回 `{"id": id, "quality": rec.quality or {"status":"off"}}`（缺字段时回 `off`，不动文件）。

### Q6 `GET /api/report`

- 调 `report.weekly_report()`，返回 `{"ok":true,"markdown":md,"file":fp}`。Go 侧平移 `report.py` 的统计（近 7 天新增、复习次数、疑点、到期数、连续天数），markdown 模板照抄；`file` 指向 `data/reports/*.md`（与 Python `overview` 同名规则，对拍时忽略 `file`）。
- `report.notify`（Windows 通知）**不迁**。

### Q7 `POST /api/sweep`

- 入参：`{limit}`，夹到 1..30，缺省 10。
- `settings.quality.mode == "off"` → 返回 `{"skipped":"quality off"}`。
- 候选（`sweep_candidates`）：只取有 `detail` 的篇；12 小时内查过跳过；24 小时内改过 pri=0，从未查过 pri=1，超 7 天没查 pri=2；按 (pri, 时间) 排序取前 `limit`。
- 每篇跑 `quality_job`：`critic_review`（`CRITIC_SYSTEM`）→ 有阻断问题时 `revise_details`（`REVISE_SYSTEM`，仅 `quality.autoRevise` 为真）→ 写 `rec.quality`（`status`、`scores`、`issues`、`revised`、`at`）→ 失败也写 `failed`。
- 报告：`{at, source:"manual", checked, fixed, issues, items:[{id,title,status,issues,revised}]}`，追加到 `data/sweep.json`，保留最近 30 条。

### Q8 `POST /api/tags`

- 入参：`{id, tags}`；话题不存在 → 404。`tags` 去空白、截 12 字、最多 8 个；写 `rec.tags`；返回 `{"ok":true,"tags":[…]}`。不写 `spec.tags`（与 Python 一致）。

### Q9 `POST /api/backfill-tags`

- 599 行，须单独立项：先读原文分段（规则打标 / 模型打标 / 写入与跳过条件），再拆成子函数平移；**不得**自行简化成"按标签词表匹配"。
- 验收以 Python 对一份旧数据跑出的标签集合为基准。

---

## M1–M5 杂项

### M1 `GET /api/notes/index`

- 调用 `rebuild_notes_index(force=true)`（10 秒节流可保留），写 `data/notes/INDEX.md`：`# Vibe-Learning 笔记索引`、`共 N 篇。`，按首个 tag 分组（无 tag 归"未分类"），组内按 `createdAt` 降序，每行 `- [标题](slug) · N 页`。
- 返回该 markdown 正文，`Content-Type: text/markdown; charset=utf-8`；文件不存在回 404 `{"error":"no notes yet"}`。

### M2 `POST /api/notes/export`

- 遍历全部话题，逐篇写 `notes/<note_slug>.md`，最后重建索引；返回 `{"ok":true,"exported":n,"dir":notes 目录}`。
- `note_markdown(rec)` 111 行：front matter（`id`、`tags`、`created`、`quality`、`reviews`）+ 标题 + 摘要 + `## 大纲` + 各页 `## i. caption` + `## 术语` + `## 关系` + `## 追问记录` + `## 自测` + `## 我的作答` + `## 我的理解`（`myNote`）+ `## 修订记录`。平移时逐段对照原文，模板不可改写。

### M3 `GET /api/note/{tid}`

- `tid` 允许带 `.md` 后缀（去掉再查）；话题不存在 → 404。
- 返回 `to_markdown(rec)` 正文，`Content-Type: text/markdown; charset=utf-8`，`Content-Disposition: attachment; filename="<id>.md"`。
- 注意 `to_markdown`（导出用，141 行）与 `note_markdown`（落盘用，111 行）是两个不同模板，都要平移，不可互用。导出正文靠 `tools/parity_round2.py` 做逐字节比对。

### M4 `POST /api/topic/meta`

- 入参：`{id, title?, tags?}`。
- `title`：去空白截 40 字，空回 `400 {"error":"标题不能为空"}`；写 `spec.title`。
- `tags`：可传字符串（按 `[,，\s]+` 切）或数组；每项截 8 字、去重、最多 6 个；同时写 `rec.tags` 与 `spec.tags`。
- 两个都不在 → `400 {"error":"nothing to change"}`。
- 写 `edits` 追加 `{at, kind:"meta", changed:{…}}`；返回 `{"ok":true,"title":…,"tags":[…]}`。

### M5 `GET /api/plan`

- 直接返回 `{"plan": settings.plan}`。改动走 `POST /api/settings` 的 `plan` 组（Go 现有 `applySettings` 已支持），但**要补范围校验**，当前 Go 直接赋值（见风险 5）。Python `_RANGES` 全表：

| 键 | 范围 |
|---|---|
| `review.firstInterval.{wrong,partial,good}` | 1–365 |
| `review.growth.partial` | 1.0–3.0 |
| `review.ease.start` | 1.3–3.0 |
| `review.ease.min` | 1.0–2.5 |
| `review.ease.stepPenalty` / `stepPartial` | 0.0–0.6 |
| `review.maxInterval` | 1–3650 |
| `review.retention` | 0.70–0.99 |
| `grading.timeout` | 5–180 |
| `generate.timeout` | 20–600 |

  另有 `_ENUMS`：`review.algorithm ∈ {fsrs, sm2}`。越界值夹到边界；未知键跳过并写一条 `notes`，与 Python `save_settings` 的提示语一致。

---

## 2. 实施顺序与工作量

| 批次 | 条目 | 说明 |
|---|---|---|
| 第一批 | R1、R3、M4、M5、Q5、Q8、Q1 | 改动小、无新架构；R1 影响正常自测流程，排最前 |
| 第二批 | M1、M2、M3、G3、G4 | 模板与文件操作，靠文本对拍 |
| 第三批 | R2、Q2、Q3、Q4 | 均需提示词快照与"模型输出 → 规整 → 落盘"三段；R2 另需 `compact_spec` |
| 第四批 | G1、G2、Q6、Q7 | 体系生成与质检链路，依赖第三批的闸门与规整函数 |
| 第五批 | Q9 | 单独读原文后拆 |

---

## 3. 验收与对拍

**3.1 扩展对拍脚本**

- 现有：`tools/parity.py`（读接口 7 类）、`tools/parity_misc.py`（数据类 9 项）、`tools/review_parity.py`（复习写接口）。
- 新增 `tools/parity_round2.py`：复制两份 `data/`，Python 起 8786、Go 起 8787，按同序调用写接口，比对返回 JSON 与落盘文件（过滤时间戳与随机 id）。
- 模型类接口对拍规则：字段集合、类型、条数上限必须相同；文本不比。纯规则分支（空答案评分、`clarify` 降级、`tags` 夹取）全字段比。

**3.2 浏览器检查**

每批完成后在 `8771` 上走对应入口，至少覆盖：自测（自动评分与自评两条）、追问、体系页建课与学习、疑点自动核查、笔记导出、设置页排期算法与记住率。检查 `window.__errs` 为空，控制台无 4xx/5xx。

**3.3 回归**

`python selfcheck.py` 必须保持 225 passed 以上（新增用例另计）；`tools/parity.py` 与 `tools/parity_misc.py` 必须保持 0 差异。

---

## 4. 风险与未决

1. **`auto` 字段类型**：Go 现在按布尔断言，接自动评分后覆盖判定会失效（见 R1）。这是本轮唯一已知会破坏既有行为的改动点，必须附带覆盖用例。
2. **`settings` 数值是字符串**：`data/settings.json` 里 `timeout`、`retention` 等存成 `"120"`、`"0.9"`。Go 侧读这些值一律走 `floatOf/intOf`（已支持字符串）。新代码不要直接 `.(float64)`。
3. **后台任务**：Python 在 `patch` 后起 `quality_new_steps` 线程、`sweep` 靠外部定时器触发。Go 本轮同步做、不建后台 goroutine 池；差异记入 `archive/plan/PLAN-depi-go.md`。
4. **`file` / `dir` 字段**：`report`、`notes/export`、`notes/list` 返回里含绝对路径，对拍时过滤，不视为差异。
5. **设置写入缺范围校验**：`POST /api/settings` 的 Go 实现目前直接赋值，Python 的 `save_settings` 按 `_RANGES`/`_ENUMS` 夹取并回 `notes`。M5 一并补上，否则前端提交越界值会写进文件。
6. **两套 markdown 模板**：`to_markdown` 与 `note_markdown` 字段相近但用途不同，混用会导致导出内容与 Python 不一致。
