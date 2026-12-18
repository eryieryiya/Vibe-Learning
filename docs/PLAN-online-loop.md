# 线上版改造计划（五条理念落地）

日期：2026-12-17。基线：`main @ 43feb9a`。
本计划把「提问定位 / 闭卷重建 / 清晰反馈 / 讲出来 / 固定时段」落进现有 Go + React 应用，
并补上线上运行需要的最小组件。

## 0. 范围

### 本轮做（P0）

| 编号 | 项 | 内容 |
|---|---|---|
| A1 | 账号与游客 | 邮箱+口令注册/登录、游客一键进入、升级为正式账号；按账号隔离数据目录 |
| A2 | 用量与限速 | 每次生成计入当日用量；游客 3 次/日、注册用户 20 次/日；超限 429 |
| A3 | 举报入口 | `POST /api/feedback` 落盘（`/api/report` 已被周报占用）；讲解页提供入口 |
| A4 | 数据导入 | 上传本项目导出的 zip（topics/concepts/courses/notes）导入账号 |
| B1 | 提问前定位 | 提问框加「我已知道什么」（从概念卡/话题多选）与「我最卡哪一步」；生成提示词带入并在首页显示 |
| B2 | 闭卷重建 | 逐页凭记忆写要点 → 模型按页评分、列出漏点 → 低分自动建疑点；结果存 `rebuilds` |
| B3 | 每页 checkpoint | 每页正文下方随堂一题：提交即给分数、漏点、回看；低分可「重讲这页」 |
| B4 | 讲一遍 | 写一段讲解 → 模型扮外行听众追问并对照节点/要点报缺口 → 缺口自动建疑点；结果存 `lectures` |
| B5 | 前沿问题 | 生成时产出 `nextQuestions`（1–3 个），在话题页与首页显示为「接着问」 |
| C1 | 自学时段 | 每周时段（星期/时间/分钟）增删改；`/api/calendar.ics` 订阅；守护进程到点通知 |
| C2 | 今日会话 | 首页「今天」卡：下一时段、到期话题、一个前沿问题；一键进入对应动作 |
| D1 | 移动端与 PWA | manifest、service worker、图标；≤640px 布局修正；375px 宽验收 |
| E1 | 测试与文档 | Go 单测/接口测试、vitest、浏览器端到端、README/USAGE/DEVLOG |

### 本轮不做（后续）

- FSRS-6 迁移与重建任务级排期（保留现有 FSRS-4.5 话题级排期）
- 公开讲解页 / 挑错链接 / 分享卡 / 公共讲解索引
- 邮件与 PWA Web Push（本机用守护进程通知替代；接口留出 slots 供后续接入）
- PDF/PPTX 解析、来源锚点、语音
- 任务队列：生成仍是同步请求（保留已有耗时提示）

## 1. 数据与接口

### 账号

- 数据布局（`VIBE_LEARNING_AUTH=***` 开启时）：
  `data/users.json`（账号表）、`data/sessions/`（会话文件）、`data/u/<uid>/{topics,concepts,courses,notes,backups,trash}`。
- 未开启时行为与现在完全一致（默认用户、根目录 `data/`），保证对拍与旧测试。
- Cookie：`vl_sid`，HttpOnly，SameSite=Lax。
- 接口：
  - `GET /api/auth/me` → `{auth: true|false, user?: {id,email,guest}, quota?: {used, limit}}`
  - `POST /api/auth/guest` → 创建游客并登录
  - `POST /api/auth/register {email, password}` → 注册（当前游客则原地升级）并登录
  - `POST /api/auth/login {email, password}` → 登录
  - `POST /api/auth/logout`

### 提问

- `POST /api/ask` 新增可选字段：`knowns: string[]`、`stuck: string`；落盘 `rec.knowns`、`rec.stuck`。
- 提示词：把「用户已知 / 最卡的一步」作为背景附在问题后（`generate.RunWithExtra`）。
- 系统提示词追加：顶层输出 `nextQuestions`（1–3 个，每条 ≤ 30 字）；`spec.Validate` 原样保留该字段。

### 闭卷重建

- `POST /api/rebuild {id, answers: [{page, text}]}`
  → `{ok, at, pages: [{page, score, verdict, covered, missing, correction}], total: {score, max, failed}}`
  逐页复用 `gradeAnswer`（参考=该页要点，上下文=该页正文）；空白页按规则 0 分。
  score ≤ 1 的页写入疑点（`source=rebuild`）。
- 数据：`rec.rebuilds[] = {at, pages:[...], total}`。

### 每页 checkpoint

- `POST /api/checkpoint {id, page, answer}` → 同上评分结构 + `at`；存 `rec.checkpoints[]`。
- `POST /api/reteach {id, page, missing: string[]}` → 复用 `rewriteDetails` 按漏点重写该页；返回 `{ok, page, detail}`；写修订记录（kind=reteach）。

### 讲一遍

- `POST /api/lecture {id, text}` → `{ok, at, questions: string[], gaps: [{page, point}], covered: number}`；
  新提示词 `lecture_sys`；缺口最多 3 条写入疑点（`source=lecture`）。
- 数据：`rec.lectures[] = {at, text, questions, gaps}`。

### 时段

- `GET/POST /api/slots`：`{slots: [{id, weekday (0=周日..6), time "HH:MM", minutes (10–90)}]}`，存 `data/slots.json`（或用户目录）。
- `GET /api/today`：`{slots: 今日时段, next: {weekday, time, inMinutes}, due: [...], newQuestion: {id, question} | null}`。
- `GET /api/calendar.ics`：每周重复事件（浮点本地时间），`text/calendar`。

### 其他

- `POST /api/feedback {topicId, page, reason, detail, kind}` → 追加 `data/reports.jsonl`。
- `POST /api/import {zipBase64}` → 解压到当前用户目录（只允许 topics/ concepts/ courses/ notes/ 前缀，拒绝路径穿越与 >20MB）。
- 疑点来源扩展：`rebuild`、`lecture`。

## 2. 前端

- `AuthGate`：启动调 `/api/auth/me`；`auth=false` 直接进应用（本地模式）；未登录显示登录/游客页；顶栏显示账号与退出。
- `AskBox`：新增「我已知道」（从 `/api/concepts` 取前 8 个做多选，可跳过）与「我最卡哪一步」（单行，可跳过）。
- 话题页工具栏：新增「重建」「讲一遍」按钮，分别打开对应对话框；重建结果可「回看第 k 页」。
- 讲解区：正文下方嵌入 `CheckpointPanel`（输入一句话 → 评分/漏点/回看/重讲这页）。
- 话题页：`nextQuestions` 显示为「接着问」chips，点击回首页带问题。
- 设置页：新增「自学时段」编辑区（星期多选、时间、分钟数），保存调用 `/api/slots`，展示订阅地址 `/api/calendar.ics`。
- 首页：新增「今天」卡（下一时段、到期数、前沿问题）；切到今日时段的入口沿用 `/review`。
- 设置页：新增「导入数据」与「复制我的学习数据」（跳过可不做）。
- 举报按钮：讲解区信息弹窗内「内容有误/报错」入口。
- PWA：`manifest.webmanifest`、`sw.js`、192/512 图标；`index.html` 补 theme-color 与 manifest 链接。

## 3. 测试

- Go：`go build`、`go vet`、`go test ./...`（新文件加单测：slots 校验、ICS 生成、评分归一等）。
- 前端：`npm run typecheck`、`npm run lint`、`npm test`（新组件逻辑测试）、`npm run build`。
- 接口：用真实 key 对 `/api/ask`（带 knowns/stuck）→ `/api/checkpoint` → `/api/rebuild` → `/api/lecture` → `/api/reteach` → `/api/slots` → `/api/today` → `/api/calendar.ics` → `/api/report` 做冒烟；auth 开/关两种模式各测。
- 浏览器：1440 与 375 宽度走完「提问 → 讲解 → checkpoint → 重建 → 讲一遍 → 今天/时段」；无横向溢出，`window.__errs` 为空。
- 回归：`python selfcheck.py`（225）、`tools/parity*.py`（默认 auth 关）；`web` 126 项。

## 4. 验收

1. 五条理念在界面各有一条入口，且均产生落盘数据（knowns/stuck、rebuilds、checkpoints、lectures、slots）。
2. 重建/讲一遍产生的缺口在 `/api/doubts` 里能看到（source=rebuild/lecture）。
3. 375px 宽度可用；手机与桌面共享同一套功能。
4. 打开认证模式时：未登录只能看到登录页，游客与登录用户的数据互不可见，超限返回 429；关闭认证时与现状一致。
