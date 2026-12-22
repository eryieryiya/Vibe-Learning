# Vibe-Learning 开发日志

最后更新：2026-12-16（UTC+8）
维护者：Hermes
版本：0.2

---

## 1. 项目在哪里

| 项 | 位置 |
|---|---|
| 代码目录 | 本仓库根目录（`vibe-learning/`） |
| 数据目录 | `data/`（与代码同盘，随项目；`VIBE_LEARNING_HOME` 可覆盖） |
| 服务地址 | `http://127.0.0.1:8770`（只监听回环，不外露） |
| 启动入口 | `启动 Vibe-Learning.vbs` → `daemon.py` → 常驻 `server.py` |
| 开机自启 | `启用开机自启.bat` 建 Startup 快捷方式，**实际指向 `start.bat`**（console 里跑 `python server.py`，没有 daemon）。与设计不符，见 §8 待办 7 |
| 版本管理 | git 本地仓库（3 个 commit，无远端）。改前仍按老规矩留 `.bak` |
| 构建 | **无构建**。原生 ES Modules + 纯 Python 标准库 |

目录内约 7,600 行代码（实测 7,664 行，`wc -l` 计），服务端不用第三方 Python 包；前端依赖只有 `vendor/` 下的 marked / KaTeX / DOMPurify（24 个文件，656 KB，离线可用）。
外部依赖只有三样：Node.js（这台机器 v24.12.0）、全局包 `@earendil-works/pi-coding-agent`（1.8.0）、用户级环境变量 `OPENCODE_API_KEY`。

---

## 2. 当前状态（2026-12-07）

```
/healthz  ok · version 0.2 · host 127.0.0.1:8770 · pid 每次启动都变（19:18 重启后为 8912）
数据      topics 1（样例《天空为什么是蓝的》）· courses 0 · notes 1 · trash 0 · reviews 0 · 未决疑点 2
自检      python selfcheck.py → 168 passed, 0 failed
设置      默认（首次间隔 1/3/7 天，ease 2.5，上限 60 天，提醒 08:30）
备份      无（19:16 的测试备份已删除）
```

数据在 2026-12-07 11:00 被完全清空（清空前曾打包备份，随后按用户要求删除备份文件）。目录结构由服务启动时自动重建。
19:10 起做了一轮完整回归测试，产生的测试话题 / 测试体系 / 测试备份已全部清掉，只留 18:38 那篇样例。

**已知限制**

- 单用户、单机、无鉴权。设计如此，不要加登录。
- 无测试框架，只有 `selfcheck.py`（结构化断言，覆盖 HTML 结构、接口、算法用例）。
- 移动端未适配。
- 模型调用依赖 `opencode-go`，离线时生成不可用，但已读内容与复习排期不受影响。

---

## 3. 代码构成

| 文件 | 行数 | 职责 |
|---|---|---|
| `server.py` | 3,313 | HTTP 服务、全部 `/api/*`、提示词、评分、质检、排期、备份 |
| `js/app.js` | 2,062（96.0 KB） | 前端主程序：渲染、分页、检索、自测、闭环条、向导调用 |
| `index.html` | 870 | 外壳与全部样式（49.2 KB） |
| `selfcheck.py` | 612 | 140 项结构化自检 |
| `daemon.py` | 384 | 守护：探活、退避重启、每日清扫、整理、提醒、周报 |
| `js/tour.js` | 78 | 八步使用向导 |
| `js/core.js` | 26 | `$ / esc / openModal / closeModal / apiGet / apiPost` |
| `organize.py` | 141 | 概念卡生成、同术语异说检测 |
| `report.py` | 107 | 周报与 Windows 气泡通知 |
| `migrate_v2.py` | 71 | 旧数据升 v2（补 turns/edits/reviews 字段） |
| `archive/design/DESIGN-*.md` | 7 份 | 设计文档：闭环、评分质检、课程层、v2 检索笔记 |

前端加载方式是 `<script type="module" src="/js/app.js">`，`js/package.json` 只声明 `{"type":"module"}` 供 `node --check` 体检。**不要引入打包器**——双击启动、断网可用是这个项目的前提。

---

## 4. 业务逻辑

### 4.1 六个核心对象

| 对象 | 载体 | 说明 |
|---|---|---|
| 话题 topic | `data/topics/<id>.json` | 一次提问的全部产物，最大的对象 |
| 步骤 step | topic 内 `spec.steps[]` | 讲解的每一页：`caption / focus / detail / points` |
| 节点 node | topic 内 `spec.nodes[]` | 结构图的元件：`id / label / plain / x / y` |
| 课程 course | `data/courses/<id>.json` | 概念 DAG：8–16 个概念、依赖边、rank 分层 |
| 疑点 doubt | topic 内 `doubts[]` | 一等对象，有自己的状态机 |
| 复习项 review | topic 内 `reviews[]` | 每次答题一条，带评分与排期结果 |

### 4.2 一个话题从生到熟

```
提问 → 生成（骨架 + 讲解 + 自测题） → 阅读
   → 核验（critic 独立审） → 自测（模型判分） → 写下自己的理解
   → 排期（下次什么时候问） → 复盘答题 → 修订（发现旧错就改）
```

对应到界面上那条闭环条：

```
学 读 5/5 · 验 已核验 · 测 已答 4/4 · 记 有我的理解 · 复 3 天后
```

五个 chip 各自可点：补详解 / 看核查 / 开始自测 / 写笔记 / 改期。

**状态机**

| 维度 | 取值 |
|---|---|
| 详解 | 只有标题 → 有 detail → 补齐（`expandedAt`） |
| 核验 | 未核查 → 核查中 → 已核验 / 已修订 / 核查失败 |
| 自测 | 0 题 → 已答 x/y → 全部答完 |
| 笔记 | 空 → `myNote` 有内容 |
| 复习 | 未排期 → 已排期 → 到期 → 答完重排 |

**掌握度（体系节点用）**

```
none 未学 / new 学过未测 / weak 薄弱(<1.5) / learning 巩固中(1.5–2.5) / mastered 已掌握(≥2.5)
```

未决疑点存在时，任何情况下都不判「已掌握」。

### 4.3 排期算法

自写的 SM-2 变体，每次答题后重算该话题的下次时间：

```
第一次：1 分 → 1 天   2 分 → 3 天   3 分 → 7 天
之后：  1 分 → 回到 1 天
        2 分 → 上次间隔 × 1.2
        3 分 → 上次间隔 × ease（初始 2.5，最低 1.3）
ease：  1 分 -0.3，2 分 -0.15
上限：  60 天
```

用户可选四档计划（`plan.mode`）：`auto`（默认，走上面算法）/ `relaxed [3,7,16,35,60]` / `steady [1,3,7,15,30,60]` / `dense [1,2,4,8,16,32]` / `custom`（自填数组）。提醒时间与周几也可配。

**排期时机（2026-12-08 改）**：一轮多题时不再每题重排。每题只记分数，等这一轮的题**全部答完**，按这一轮的平均分算一次间隔：

```
平均分 ≥2.5 → 3 分档   1.5–2.5 → 2 分档   <1.5 → 1 分档
topic.round 记录当前轮次；答齐后 +1，下一轮重新计数
答到一半退出不排期，界面显示「本轮 2/4 题，答完统一排期」
单题话题（或其他轮次只有一题）照旧：答完立刻排期
```

以前是每题都排一次，最后由最后一题决定间隔——三题全对也可能被最后一题打回「明天」。现在间隔只受整轮表现影响。

### 4.4 评分

- 交卷后由 `glm-5.3` 对照参考答案判 0–3 分，返回：分数、结论、漏掉的点、纠正内容。
- rubric 版本写死为 `v1`，记进每条 review，便于日后对齐。
- 模型不可用时前端自动切换到自评（1 没想起来 / 2 有卡顿 / 3 顺畅），自评会覆盖 15 分钟内同题的自动评分（记 `override`）。
- 评分超时 30 秒，生成超时 120 秒，并发 2。

### 4.5 质检（critic）

- 生成完自动跑一遍，用 `glm-5.3` 独立审，只标问题不改结构：`pass` 或 `revise`。
- `revise` 时自动修订一轮，旧版本存进 `edits[]`，界面上可「修订记录」回溯与回滚。
- 质检默认开、异步执行，不阻塞阅读。

### 4.6 疑点

四个来源：模型自述 `unsure`、质检标 `fact/vague`、自测 ≤1 分、手动添加。

```
open → investigating → resolved / accepted / dropped
```

- `resolved` 必须填写结论，否则接口返回 400。
- 未决疑点（`open` / `investigating`）阻断「已掌握」。
- 首页有「未决疑点」卡，闭环条外另有红色计数。

### 4.7 体系（课程层）

- 课程 = 概念 DAG：节点 8–16 个，带 `deps` 依赖边，按 rank 分 7 层左右。
- 每个概念可挂一个话题（`topicId`），学完即从灰变蓝。
- 生成讲解时会带体系上下文（「在《TCP/IP 体系》里学『分层模型』这个环节…」）。
- 点未学节点可以直接现生成，并自动回链。
- 界面上方有一条 `sysline`：体系名 · 第 n / N 个概念 · 进度条 · 移出体系。

### 4.8 文风自检

规则改编自 `KKKKhazix/human-writing`（MIT），按中文讲解文调整。扫描五类痕迹：

1. 翻案腔（「不是 A，而是 B」及变体）
2. 破折号
3. 路标词与黑话
4. 提示性冒号
5. 三项排比

命中 ≥4 处自动重写一圈（只改 `detail`，不动结构），结果记进 `spec.style{hits, before, fixed, pages, rewrittenPages, unfixedPages, passes}`。也可手动点「润色」调 `/api/restyle`。

**2026-12-08 改**：只把**命中的那几页**发给模型，且只跑**一轮**。旧实现是把全部页重发、命中未清零还会再来一轮（两次全量调用）。另外旧实现会在「命中全在标题/摘要/自测答案里」时白跑——那些字段本来就不在重写范围内，重写正文永远清不掉，实测这种情况现在 0 次调用（旧逻辑 1–2 次）。

### 4.9 定时任务（daemon）

| 任务 | 时间 | 作用 |
|---|---|---|
| 探活与重启 | 每 20 秒 | 子进程死了按退避重启（1/2/5/10/30 秒）；`/healthz` 连续 3 次失败判定卡死，杀掉重起 |
| `daily_sweep` | 每日 03:00 | 补排期、校对 `nextReviewAt`、清理过期缓存 |
| `weekly_organize` | 每周日 04:00 | 概念卡整理、同术语异说检测（`organize.last` 有 6 天守卫） |
| 到期提醒 | 按 `plan.remindAt`（默认 08:30），每轮探活检查一次 | Windows 气泡通知，遵守 `remindDays`；当天只提醒一次（`reminded_day` 内存去重，进程重启会重置） |
| 疑点复检 | 随探活 | 未决疑点定期让模型复核，结论写回 `investigating` |

### 4.10 数据与恢复

```
data/
├── topics/     话题（权威数据）
├── courses/    课程 DAG
├── notes/      沉淀的 Markdown + concepts/ 概念卡 + INDEX.md / CONCEPTS.md
├── backups/    手动备份 zip（vibe-YYYYMMDD-HHMMSS.zip）
├── trash/      回收站（删除的话题可恢复）
├── logs/       daemon-*.log / server-*.log（按天）
├── corrupt/    读不动的 JSON 挪到这里，不静默丢弃
├── reports/    周报 week-YYYY-MM-DD.md
├── settings.json
└── sweep.json
```

- 删除 → 进回收站，可恢复或彻底删除；彻底删除会连带清掉概念卡与笔记。
- 备份命名带时间戳，恢复只覆盖同名文件，不删除多余（避免旧备份误伤新内容）。
- 备份接口对文件名做白名单校验，拒绝 `..` 路径穿越。

### 4.11 两个窗口：画新的 / 追问（2026-12-08）

界面上分成两个物理输入区，一个输入框只负责一件事：

| 窗口 | 位置 | 职责 | 请求 |
|---|---|---|---|
| **画新的** | 左栏顶部 `#q` + 「画给我看」 | 永远开一篇新话题，不碰当前打开的 | `{question, mode:"new"}`，不带 `topicId` |
| **追问** | 左栏「画新的」下方 `#fq` + 「追问」 | 只对当前这篇；Enter 发送、Shift+Enter 换行；没有当前话题时禁用并提示「先画一篇」 | `{question, topicId}`（`mode` 缺省 = 自动） |

两边各有自己的状态：绘制成功后左框清空、追问窗清空、标题换成新篇；点开历史话题时追问窗清空、`#turns` 时间线接管历史。

**追问窗遇到越界**：气泡里直接给两个按钮——「去左边画新的」（把这句搬进左框并聚焦，不动当前篇）、「就要文字回答」（带 `mode:"follow"` 重发，模型不许再说越界，只能给文字）。旧版是弹窗 + 只清空输入框，用户还得再按一次。

**为什么不再用前缀猜意图**：`重新画：…` / `追问：…` 这套前缀是给「一个输入框」补的补丁，现在两个窗口天然分开，前缀就是多余的心智负担；服务端仍保留 `mode` 参数和 `split_intent()`，脚本和 curl 直接调 API 时还能用。

---

## 5. 接口地图（42 个路径字符串，含通配前缀）

| 分组 | 路径 |
|---|---|
| 话题 | `/api/ask` `/api/topic/<id>` `/api/topic/meta` `/api/topics` `/api/delete` `/api/purge` `/api/search` `/api/tags` `/api/backfill-tags` |
| 编辑 | `/api/edit` `/api/edits/<id>` `/api/rollback` `/api/expand` `/api/restyle` |
| 评分 | `/api/review` `/api/schedule` `/api/due` `/api/stats` |
| 质检 | `/api/quality/<id>` |
| 笔记 | `/api/note/<id>` `/api/mynote` `/api/notes/list` `/api/notes/index` `/api/notes/export` |
| 疑点 | `/api/doubt` `/api/doubts` `/api/doubt/auto` `/api/doubt/update` |
| 体系 | `/api/courses` `/api/course/<id>` `/api/course/learn` `/api/course/link` `/api/unlink` `/api/term/<t>` |
| 数据 | `/api/backup` `/api/restore` `/api/trash` `/api/settings` `/api/plan` `/api/report` `/api/sweep` |

约定：新接口必须同时登记三处——POST 白名单、`do_POST` 分支、`do_GET` 分支。漏一处就是 404，这个坑已经踩过三次。

`/api/ask` 的请求体：`question`（必填）、`topicId`（有就是追问）、`mode`（`new` 重新画 / `follow` 强制追问 / 缺省自动）。响应里带回 `mode` 与 `kind`。

---

## 6. 关键实现约束（都是踩出来的）

1. **新接口三处登记**：白名单 + POST 分支 + GET 分支。
2. **daemon 新增的 `self.xxx_day` 必须在 `__init__` 初始化**，否则启动 20 秒后抛 AttributeError，异常冲出循环、`finally` 把子进程一起杀掉，表现为「每 20 秒死一次」。
3. **`pythonw` 下 `sys.stderr` 是 `None`**，任何写入都会炸。入口需兜底写文件。
4. **补丁改 HTML 后要验证 `<style>` 闭合**。曾因替换丢失 `</style>`，浏览器把整个 `<body>` 当 CSS 文本，页面全白。selfcheck 里已有结构守卫。
5. **flex 子块要显式 `width:100%`**，否则按内容收缩（SVG 会退回 300px）。断点 1600 / 1100 两处必须对齐。
6. **复盘后必须重读 `cur`**：`/api/review` 只改服务端，前端内存里的 `reviews / nextReviewAt` 不会自己变。`refreshCur()` 已在四处调用（自动评分后、自评后、整轮结束、改期后）。
7. 浏览器调试通道不稳，截图常超时。**以 DOM 测量为准**：`getBoundingClientRect`、`scrollHeight`、`innerText`。

---

## 7. 变更记录

### 2026-12-08（四项：排期时机 / 文风成本 / 话题边界 / 到期提醒复核）

- **轮末排期**（待办 1 关闭）：`handle_review` 不再每题重排，改为这一轮答齐后按平均分排一次；`topic.round` 记轮次，`policy` 里留 `avg / avgScore / answers`。实测三题（1、3、1 分）→ 只最后一题返回 `scheduled=true`，均分 1.67 落在 2 分档 → 3 天；前三题返回 `scheduled=false` 且有 `answered/total` 进度。单题话题仍是答完即排（回归用例）。
- **文风重写**（待办 2 的成本问题）：只发命中页、只跑一轮。实测 cost 数据见下；另修掉一个白跑路径——命中全在标题/摘要/自测答案里时旧逻辑仍会调用 1–2 次，现在 0 次。
- **两个窗口**（新需求，第二轮改对）：左栏「画新的」永远开新篇（`mode:"new"`），左栏下方新开「追问」窗只对当前这篇（带 `topicId`，Enter 发送、无话题时禁用）。越界时在气泡里给「去左边画新的 / 就要文字回答」两个真动作。第一版做成了「一个输入框 + 前缀猜意图 + 重新画按钮」，方向错了，已删（服务端仍保留 `mode` 与 `split_intent` 供脚本用）。
- **实测**（生产实例 8770，deepseek-v4.1-flash）：
  - 首次生成 46.2 秒（3 页 / 3 题），追问 patch 56.8 秒；
  - 强制追问遇到「改动超过一半」时返回 `kind=chat` + 完整文字答案（48.5 秒），不再把问题丢回界面；
  - `mode=new` 在已有话题上开新篇 96.4 秒，旧话题未被改动；
  - 单次文风重写 4.7–8.6 秒（页数少并不必然更快，延迟主要来自模型往返）；**这次 8 处命中重写后仍是 8 处**，收益不可靠，下一次评估优先考虑「异步/手动」，暂缓继续优化页数。
- **回归**：`python selfcheck.py` → **168 passed, 0 failed**（新增 28 项：两个窗口结构与接线 3、话题边界 10、轮末排期 9、文风分页 6）。生产实例重启后 `/healthz` ok，建/删/彻底删一遍来回，话题数与改动前一致。前端在 1600×1000 与 700px 两种宽度下用 DOM 实测：追问窗完整落在视口内（高 170px、输入框 229px、按钮 32px），横向溢出 0；Enter 发送、绘制清空追问窗、越界二选一都用 fetch 打桩实测过。
- **待办 2（把 `remindAt` 提醒实测一遍）已在 12-07 19:18 关闭**，本轮只做复核，见 §8。

### 2026-12-07（19:10 起：回归测试与文档纠偏）

- **全量回归**：自检 140/140；GET 侧 25 条路径（含 `/js/*`、`vendor/*`）；写入侧评分 / 笔记 / 编辑 / 回滚 / 排期 / 疑点 / 标签 / 备份 / 导出 / 润色；体系图生成；到期提醒。逐条实测，每条结论都来自实际请求结果。
- **依赖复核**（自检完全不覆盖这块）：Node v24.12.0（`C:\Users\33992\.trae-cn\binaries\node\versions\24.12.0`，属于 Trae 自带）、pi 1.8.0（全局包，`pi` 已在 PATH，`node_modules/@earendil-works/pi-coding-agent`）、`OPENCODE_API_KEY`（HKCU 用户变量，51 字符，shell 里没有也能被 VBS 起的进程读到）、vendor 24 个文件 656 KB。缺任一项的表现都是「自检全绿、点生成没反应」。
- **计时**（deepseek-v4.1-flash）：单次生成 64.5 秒（4 页 / 7 节点 / 3 题）；命中 4 处文风规则、重写一轮后 111 秒；评分 4.8 秒（错答）到 9.4 秒（对答），空答案 0 秒不调模型；critic 在 ask 返回后约 7 秒完成；体系图 18.8 秒。
- **文档纠偏**（改前留 `README.md / USAGE.md / DEVLOG.md` 的 `.2026-12-07.bak`）：15–25 秒的耗时承诺、`index.single.html.bak` 的存在性、前端文件体积、自检项数 111→140、「无导出 / 无检索 / 无追问」三条已过期的限制、`daemon` 健康检查 30 秒→20 秒、USAGE 的「删除没有回收站」与「换模型提速」示例、DEVLOG 的「无 git」和 pid/数据快照。
- **两个未修的观察**（不动代码，等定方向）：① `POST /api/doubt` 传一个不存在的 `topicId` 返回 `{"ok":true,"duplicated":true}`，语义应该是 404；② 自动评分把「说清地轴倾斜与高度角、但没提公转」的答案判 1 分，rubric 可能偏严，要多几个样本才好校准。

### 2026-12-07

- **修复：复盘完成后界面状态不刷新。**
  - 现象：答完题，闭环条仍显示「已答 0/4」「今天该复习」。
  - 根因：`nextQuestion()` 只调 `loadDue()`，从未重新读取 `cur`。
  - 改动：`js/app.js` 新增 `refreshCur()`，在自动评分后、自评后、整轮结束、改期后四处调用；从首页进入的复盘结束后补 `renderHome()`。
  - 实测：`0/4 → 1/4 → 2/4 → 3/4 → 4/4`，`复` 从「今天该复习」变为「3 天后 / 明天」；首页到期数同步递减。
- **数据清空**：全部话题、课程、笔记、回收站、日志、设置重置；备份按要求彻底删除。

### 2026-12-06

- 检查 `GeographChangeV1_UI`（外部 Unity WebGL 包），产出检查报告，未改动对方文件。与本研究工作台无代码关系。

### 12-04 至 12-05

- 增删改查与分页（20 条/页）、回收站、今日推荐 `stats.focus`。
- 搜索按篇聚合、页码直达。
- 备份/恢复（`BACKUP_DIR`、zip-slip 防护）。
- 前端拆模块：`core` / `tour` / `app`，`server.py` 增加 `/js/` 静态路由。
- 使用向导 8 步、体系行、闭环条、专注模式（`F` 键）。
- 文风自检上线，三篇旧稿重写。

### 12-03 及更早

- v2 数据迁移（`turns / edits / reviews / course / doubts / style / myNote / quality`）。
- 疑点一等对象、概念整理、周报、学习计划自选。

---

## 8. 已知不足 / 待办

| # | 问题 | 影响 | 建议 |
|---|---|---|---|
| 1 | ~~一轮多题，每题都重排间隔，最终由最后一题决定~~ **已关闭（2026-12-08）** | — | 已改为轮末按均分排一次，见 §4.3 |
| 2 | ~~定时提醒是否按 `remindAt` 真正弹过~~ **已关闭（2026-12-07 19:18 实测）** | — | 手动把一篇改成当天到期、`remindAt` 设为 00:00、重启 daemon → 27 秒后日志出现「已提醒复习 1 篇」。气泡是否可见仍取决于 Windows 通知设置 |
| 3 | ~~无 git，改动无历史~~ **已关闭（仓库已建，3 个 commit）** | — | 仍无远端；要异地留底得自己加 |
| 4 | 移动端未适配 | 手机上布局挤压 | 明确不做，或做「仅阅读」模式 |
| 5 | 群桥接跨租户 @ 不渲染 | 群里只能纯文本点名 | 权限问题，非本项目能解 |
| 6 | 模型不可用时只能自评 | 评分标准漂移 | 已记录 `override`，可用于后续校准 |
| 7 | 开机自启快捷方式指向 `start.bat`，与预期的 `启动 Vibe-Learning.vbs` 不符 | 开机起来的那个实例没有守护进程：到期提醒、每日复检、周报、崩溃重启全都不跑 | 改 `启用开机自启.bat` 里的 `TARGET` 一行即可（需用户决定是否改行为） |
| 8 | `stop.bat` 只杀 8770 上的 server，不杀 daemon | 停不干净：20 秒后 daemon 又把 server 拉起来 | 文档已改成 `python daemon.py --stop`；`stop.bat` 要不要一并改，等用户定 |
| 9 | 文风重写的收益不稳定 | 实测 8 处命中重写后仍是 8 处（另一次 4→0）；每次白烧 5–9 秒 | 考虑挪出关键路径（异步像 critic 那样）或只留手动「润色」；未动，等定 |

---

## 9. 维护守则

1. 改完必跑 `python selfcheck.py`（要求 `225 passed, 0 failed`）；动后端再加 `python tools/parity.py`、`tools/parity_misc.py`、`tools/parity_round2.py`（均须 0 差异）。
2. 前端改动后让浏览器 `Ctrl+F5`，普通刷新会命中模块缓存。
3. 不引入打包器、不引入框架、不改回环绑定、不动端口 8770。
4. 删数据可以，但先确认用户是否要备份；备份文件本身也要问过再删。
5. 任何「删 / 覆盖」操作前，先读一遍目标，再动手。

---

## 10. 2026-12-14 自主迭代（对照 GitHub 竞品）

回滚点：`rollback-before-autoloop`（bfb747d）。之后每块单独提交、单独打标签。

| 提交 | 标签 | 做了什么 |
|---|---|---|
| f9f54cc | `fsrs` | 排期从 SM-2 换 FSRS-4.5：新增 `fsrs.py`，存 S/D/遗忘次数，间隔按目标记住率反解；SM-2 留开关 |
| 07302a0 | `autoloop-2` | 设置页加算法与目标记住率；遗忘 4 次标 `leech`；`/api/concept/suggest` 建议连线；`/api/export` 两路导出 |
| de41d37 | `autoloop-3` | 自测前先自由回忆（engram），`/api/recall` 落库，同日只问一次 |
| 400342a | `autoloop-4` | 「换个说法」：`/api/rewrite` 只改当前页，旧稿进 edits |

竞品依据写在 `archive/design/COMPETITORS.md` 第六节。

### 踩过的坑

- `views.js` 里 `const lb` 重复声明，整包模块加载失败，页面退化成「还没有内容」。以后加变量前先 grep 同名。
- 给 `topic.js` 插入函数时把 `export` 前缀吃掉，`setFocus` 丢失导出，`app.js` 直接不执行。**改完必须 `import()` 逐个模块试一遍**，只跑 `node --check` 不够。
- 老的 SM-2 用例在换算法后全红。做法是给这些用例显式锁 `algorithm=sm2`，不改期望值，避免把回归测试改成「跟着实现走」。
- `/api/rewrite` 第一次调用碰上模型超时（TimeoutExpired），已把超时放宽到 180s 起。

---

## 11. 2026-12-15 后端迁到 Go 并切换

8770 现在由 `bin/vibe-learning.exe` 监听。`daemon.py` 默认拉起 Go（`VIBE_LEARNING_ENGINE=python` 回退 `server.py`），`start.bat` 同步改过；守护、每日复检、到期提醒仍由 `daemon.py` 负责。

| 刀 | 内容 | 对拍 |
|---|---|---|
| 1–2 | store 与读接口（topics / concepts / courses / stats / settings / due） | `tools/parity.py` 0 |
| 3 | settings / stats / due；默认值用 Python 导出的快照 `go:embed` | 同上 |
| 4 | 复习排期：FSRS-4.5 平移、原子写、`/api/review` 自评分支 | `tools/review_parity.py` 0 |
| 5 | 生成链路：流式 llm 客户端、`extract_json`/`validate` 平移、`/api/ask` | 实测 50 秒 4 页 |
| 6 | 静态文件服务、设置写入、连线/建议/删除、节点注释、改写、回忆、导出 | 浏览器实测 |
| 7 | 疑点、回收站、手改回滚、排期、搜索、术语、备份 | `tools/parity_misc.py` 0 |
| 8 | 按 `archive/plan/SPEC-go-remaining.md` 收尾：自动评分、追问、备份恢复、体系生成、clarify/expand/restyle/doubt-auto/quality/report/sweep/tags/backfill-tags、笔记三件套、meta、plan | `tools/parity_round2.py` 0 |
| 切换 | daemon 默认引擎改 Go；Go 默认端口 8770；补 `GET /api/sweep` 给守护进程用 | `tools/functest_go.py` 51/51 |

提示词不重写：`SYSTEM`、`NODE_SYS`、`REWRITE_SYS`、`GRADE_SYSTEM`、`FOLLOWUP_SYSTEM`、`COURSE_SYSTEM`、`CLARIFY_SYS`、`DOUBT_RESOLVER`、`CRITIC_SYSTEM`、`REVISE_SYSTEM`、`STYLE_FIX_SYSTEM` 全部从 Python 导出成 `go/internal/generate/prompts.json` 再 `go:embed`，两边同源。

### 踩过的坑

- Go 的 `regexp` 是 RE2，**不支持环视**。`得(?=…)` 让进程启动即 panic；改成逐个「得」看后一个字分流。
- `http.Client.Timeout` 会掐整条流式响应（4 分钟报「模型返回空内容」）。改用 `Transport.ResponseHeaderTimeout`，响应开始后靠逐块读取保活。
- `settings.json` 里的数值是字符串（`"120"`、`"0.9"`），Go 侧读值必须走 `floatOf/intOf`。
- 备份 zip 只收 `topics/courses/notes` 的顶层文件；递归进子目录会多出 60 多个文件。
- 笔记与索引在 Windows 上由 Python 文本模式写出 CRLF；Go 若写 LF，`/api/notes/index` 正文比对不一致。
- `/api/edits/{id}` 只认 GET；`/api/backup` 的 GET 是清单、POST 才创建。
- `auto` 字段在 review 记录里是字典，覆盖判定要按真值判断，不能按 bool 断言。

### 回归

- `python selfcheck.py` → 225 passed
- `python tools/parity.py` / `parity_misc.py` / `parity_round2.py` → 均 0 差异
- `python tools/functest_go.py` → 51 通过 / 0 失败（读接口、生成、追问、节点、自测、疑点、体系、备份、设置夹取、回收站）
- 浏览器 1440×900：首页 9 卡、概念页、节点卡、体系页，`window.__errs` 为空

---

## 12. 2026-12-16 更名 Vibe-Learning（去掉 Pi）

仓库已改名 `eryieryiya/Vibe-Learning`（GitHub 网页改名，本地 remote 同步为新地址，`ls-remote` 与本地 `main` 一致）。项目内名称一并替换：

| 位置 | 旧 | 新 |
|---|---|---|
| 界面标题与品牌（`index.html`） | Vibe-Pi | Vibe-Learning |
| 后端二进制 | `bin/vibepi-go.exe` | `bin/vibe-learning.exe` |
| Go 模块与命令目录 | `module vibepi` / `go/cmd/vibepi` | `module vibe-learning` / `go/cmd/vibe-learning` |
| 环境变量 | `VIBE_PI_*` | `VIBE_LEARNING_*`（旧名保留回退） |
| 启动脚本 | `启动 Vibe-Pi.vbs` | `启动 Vibe-Learning.vbs` |
| 导出与笔记页脚 | 由 Vibe-Pi 生成 | 由 Vibe-Learning 生成 |
| 启动项快捷方式名 | `Vibe-Pi.lnk` | `Vibe-Learning.lnk` |

兼容处理：Go 的 `env()` 对 `VIBE_LEARNING_X` 找不到时回退 `VIBE_PI_X`；`server.py` / `daemon.py` / `llm.py` / `organize.py` / `report.py` 同法。已验证只设 `VIBE_PI_HOME` 也能启动并读对数据目录。

验证：`selfcheck.py` 225 passed；`parity_misc.py` / `parity_round2.py` / `review_parity.py` 均 0 差异；8770 由 `vibe-learning.exe` 监听，页面标题 `Vibe-Learning · 边讲边画`，首页 9 卡、`errs` 为空。

注意：已导出的旧笔记正文与旧 INDEX.md 页脚仍是 "Vibe-Pi"，重新导出全部笔记即可刷新。

---

## 13. 2026-12-16 目录整理

根目录只留运行要用的文件与三份手册（`README.md` / `GUIDE.md` / `USAGE.md`）加 `DEVLOG.md`。

| 处置 | 对象 |
|---|---|
| 归档到 `archive/design/` | `DESIGN-*.md` 七份、`COMPETITORS.md` |
| 归档到 `archive/plan/` | `PLAN-depi-go.md`、`SPEC-go-remaining.md`（原 `docs/`） |
| 删除截图 | `preview-*.png` 三十余张、`ui-*.png`、`v4-*.png`、`turns-fix.png`（均在 `.gitignore` 内或已不再需要） |
| 删除草稿与日志 | `last.json`、`last_id.txt`、`_split_map.json`、`index.single.html.bak`、`*.log` |
| 删除缓存 | `__pycache__/`、`_geo/`（11 MB，外部审计中间产物） |

保留：`_notify.ps1`（`report.py` 的通知脚本）、`migrate_v2.py`（旧数据升 v2 的一次性脚本）、`bin/`、`data/`、`vendor/`。

`archive/README.md` 说明了两类归档的内容；`DEVLOG` 与 `archive/plan/` 内相互引用的路径已同步。

---

## 14. 2026-12-16 Go 侧补齐请求闸门

切换到 Go 后端时，`server.py` 里的三道安全措施没有一起搬过去，README 的「安全」一节描述的仍是 Python 版行为。本次补齐，规则与 Python 版逐条一致：

| 措施 | 规则 | 实现 |
|---|---|---|
| Content-Type | 非 GET / HEAD / OPTIONS 的请求只接受 `application/json`，其余 415 | `go/internal/api/security.go` 的 `ctIsJSON` |
| Origin | 只放行 `127.0.0.1` / `localhost` / `::1`，无 Origin 放行，其余 403 | 同文件 `originOK` |
| 响应头 | 所有响应带 `X-Frame-Options: DENY`、`nosniff`、`no-referrer`；HTML 另带 CSP（`frame-ancestors 'none'`） | `gate` 中间件与 `static.go` |

闸门挂在 `Routes()` 最外层，覆盖全部路由，各个 handler 不用自己判断。

实测（新二进制临时跑在 8771，8770 上的实例不动）：

- `text/plain` 或无 Content-Type 的 `POST /api/ask` → 415；`Origin: http://evil.example` 与 `Origin: null` → 403
- `Origin: http://127.0.0.1:8771`、`http://localhost:8771`、无 Origin → 放行，进入 handler
- 浏览器打开首页并点开一篇话题，控制台无 CSP 违规，脚本与样式加载正常

`tools/functest_go.py` 新增第 0 组打这三个口子（空问题，不触发模型）。注意：8770 上正在跑的实例还是旧二进制，重新 `go build` 并重启守护进程后闸门才生效。

---

## 15. 2026-12-17 前端迁移到 React（Vite + React 19 + TypeScript + Tailwind + shadcn/ui）

旧原生前端（9 个 ES 模块约 4,500 行脚本、1,700 行 CSS，状态散落、无类型约束）整体重写为 `web/` 下的 React 工程，构建产物 `web/dist` 由 Go 后端在 `/` 服务并带 SPA 回退；旧页面整体挂到 `/legacy`（HTML 绝对资源路径改写成 `/legacy/...`），迁移期保留对照与回退能力；`web/dist` 缺失时根路径自动回退旧 `index.html`。后端接口契约（路径、请求体、返回体）一字未改。

### 做了什么

| 层 | 内容 |
|---|---|
| 设计系统 | 纸色底、墨色文字、墨绿 `#2f6f61`、细线、8px 栅格、圆角 10px；CSS 变量定义深浅两套主题并持久化；Noto Serif SC 600 只保留 woff2 子集（约 3.1 MB，低于 6 MB 预算），IBM Plex Mono、KaTeX 与图标全部打包离线可用 |
| 基础组件与壳 | Button / Input / Textarea / Dialog / DropdownMenu / Tabs / ScrollArea / Tooltip / Toast / Command / Badge / Skeleton；三栏 `Workbench`（宽屏 ≥1600px 三栏独立滚动、窄屏单列整页滚动）；顶栏、导航、`Ctrl+K` 命令面板 |
| 类型化 API 客户端 | 覆盖全部 GET / POST，统一 `ApiError` 分类：`upstream_unavailable`、网络失败、HTTP 业务错误、解析失败；非 GET 一律带 `Content-Type: application/json`，保持请求闸门 |
| 画布 | `js/render.js` 的布局与绘制平移为 `lib/layout` 纯函数（分层、列宽、节点尺寸、连线绕行、箭头裁边、标签避让）；SVG 渐进显影、全图、追问焦点、翻页 / 专注快捷键、2 倍 PNG / SVG / 竖拼长图导出；标签候选位扩成沿曲线两侧 11×8 组，避免密图里压框 |
| 讲解与编辑 | Markdown + LaTeX（先抽公式再进 Markdown，DOMPurify 净化，KaTeX 本地渲染）；编辑、修订记录与回滚、润色、补详解、换个说法；质量核查徽章 3 秒轮询上限 1 分钟并显示「核查超时」；追问时间线 Q1/Q2/Q3 高亮 |
| 提问与追问 | 「画新的」`Ctrl+Enter` 生成中耗时提示可继续浏览可重试；「追问」`Enter` 发送 / `Shift+Enter` 换行；处理 `patch` / `chat_only` / `out_of_scope` / `too_big` 四类返回 |
| 自测、疑点、笔记 | 自由回忆 → 逐题作答 → 自动评分或自评覆盖 → 重排与改期；疑点四类来源、状态机、关闭必须写结论；单篇笔记预览 / 下载 / 我的理解 / 导出全部 / 索引；概念卡出现位置、连线建议、断开与删除 |
| 体系、看板、设置 | 体系依赖图分层配色、建议下一步、未学现生成并回链、已学直接打开、绑定 / 解绑；看板统计与质检 / 标签分布、周报、复检、批量补标签、备份恢复、回收站；五组设置保存 / 恢复默认 / 越界夹回提示；8 步使用向导首次自动播放可跳过可重看；主题切换入口 |

### 取舍

- **分阶段交付 + `/legacy` 回退**：不一次性删除旧前端，Go 侧静态服务改动很小；出问题时用户可切 `/legacy`，后续再单独立项清理旧文件。
- **模型不碰坐标**：布局与绘制继续由本地纯函数决定，React 只负责把模型画成 SVG；同构同图、翻页不跳版式。界面与导出共用同一份模型。
- **测试聚焦纯逻辑**：Vitest 覆盖布局（同构同图、不重叠、连线不穿框、标签不压框、渐进显影集合、导出命名）、请求闸门、Markdown 净化、搜索聚合、排期与外壳路由，共 107 项；后端契约与三道安全闸门继续由 `python tools/functest_go.py` 验证。
- **字体体积控制**：`@fontsource` 同时给 woff2 与 woff 两套源，构建插件只保留 woff2，避免标题字体从约 3 MB 涨到约 7 MB 超预算。
- **文档同步**：README、USAGE、GUIDE 的「原生 ES Modules、无构建」表述已改为 React 工程构建说明，并注明运行不需要 Node、旧版在 `/legacy`。

---

## 16. 2026-12-17 使用向导改为聚光灯位置高亮

旧版使用向导是居中的 8 页纯文字弹窗，缺少位置指向；第一次进入还没打开话题时，画布、讲解、追问、自测这些步骤也无法对应真实界面。本次改为聚光灯引导。

### 做了什么

| 项 | 实现 |
|---|---|
| 高亮与定位 | 用 Radix Dialog 原语保留焦点陷阱、Esc 关闭、aria-modal 与标题/描述关联；自定义镂空高亮层用 2px 描边加 `box-shadow` 暗化外部，高亮框为目标元素外扩 8px；提示卡优先放在目标下方，空间不足翻到上方，左右夹回视口；监听 resize、捕获阶段 scroll 与 `ResizeObserver` 实时重算；`prefers-reduced-motion` 下关闭过渡 |
| 8 步步骤 | `tour-steps.ts` 定义每步的路由、`data-tour` 锚点、标题、说明与「你可以」动作提示；覆盖首页「画新的」、示例话题画布、讲解区、追问框、自测按钮、疑点按钮、体系新建区、看板统计区 |
| 示例话题 | 前端内置离线示例话题 `__tour_sample__`（「为什么天空是蓝的」：6 个节点、6 条连线、4 页正文与要点、2 道自测题），通过 `stores/topic.ts` 的 `loadSample` 同步写入状态，不请求 `/api/topic/*`，不写后端，不进入话题列表 |
| 降级与恢复 | 目标 1.5 秒内未出现时显示居中文字卡并提示「当前页面没有找到对应位置」；打开前记录路由与窗口滚动位置，关闭/跳过/完成写回 `vibe-tour-done=1` 并恢复原路由与滚动位置；设置页的入口改为使用全局 UI store，避免切页时向导被卸载 |
| 测试 | 新增 `tour-layout.test.ts`（8 项，下方/上方翻转、左右夹回、贴边裁剪、过小视口）、`tour-steps.test.ts`（5 项，步骤配置与示例话题一致性）、`TourDialog.test.tsx`（5 项，首次自动播放、切步跳路由、关闭恢复起点、高亮定位、缺失降级与完成）；Vitest 共 125 项通过 |

### 浏览器验收

真实浏览器清空 `localStorage` 后重载：向导自动打开在第 1 步，首页高亮框精确框住提问区（目标四边各外扩 8px）；点下一步跳到 `/topic/__tour_sample__` 并高亮画布；第 3 至第 6 步分别高亮讲解区、追问框、自测按钮、疑点按钮；第 7 步跳到 `/systems` 并高亮「新建体系」区域；点跳过回到起始页、移除对话框并写入完成标记，刷新后不再自动弹出，全程控制台无错误。

---

## 17. 2026-12-17 按评估修正（断点、画布文字、质检数据、lint）

| 项 | 改法 | 验证 |
|---|---|---|
| 三栏断点 1600 → 1280 | `index.css` 的 `--breakpoint-wide: 1280px`、`use-media-query.ts` 的 `WIDE_BREAKPOINT = 1280`；`--workbench-left: clamp(17rem, 22vw, 20rem)`、`--workbench-right: clamp(19rem, 25vw, 26rem)` | 1440×900 实测三栏 `316.8 / 763.2 / 360`（原来塌成单列 743px）；1720 仍是 `320 / 984 / 416`；首页输入框随左栏收窄到 269px |
| 画布节点说明超框 | `nodeBox()` 宽度取 max(标签宽, plain 宽)：`plainW = 28 + plain.length × 12.5`，上限 260 → 320；同步注释与 `layout.test.ts` | 1440 实测三条 plain 左右余量 13–19px（原来左溢出 26–33px）；edge-label 与节点框重叠 0 |
| 质检 8 篇 `failed` | 先 `POST /api/backup` 留档（vibe-20261217-154639.zip），剥掉 8 篇旧 `quality`（旧 pi 通道 `getaddrinfo ENOTFOUND` 遗留），跑 `POST /api/sweep {limit:9}` 重算；1 篇 critic 超时（`critic unavailable`）单独重跑一次成功 | 9 篇全部有结果：`pass 4 / revise 5`，5 篇自动修订落盘（对照备份字幅相近），看板不再显示「核查失败」 |
| 旧标题残留的笔记文件 | `POST /api/notes/export` 重新导出全部 9 篇，删掉 3 个旧 slug（`树结构-9ec6.md` 等） | `data/notes/` 顶层 11 个 md：9 篇 + `INDEX.md` + `CONCEPTS.md`，页脚均为 Vibe-Learning |
| ESLint 4 条 warning | 把非组件导出挪出组件文件：`ask-store.ts`（`ASK_INPUT_ID`、`useAskStore`）、`explain/readable-error.ts`（`readableError`）、`tour-storage.ts`（`shouldAutoPlayTour`、`markTourDone`）；引用方改导入路径 | `npm run lint` 0 error 0 warning |

回归：`npm run typecheck` 通过；`npm test` 12 files / 125 passed；`npm run build` 通过（`assets/index-Dg6rQWgQ.js`）；`python selfcheck.py` 225 passed；8770 由 Go 继续服务 `web/dist`，页面 `window.__errs` 为空。

---

## 18. 2026-12-17 修复向导第 7、8 步提示卡越出视口

| 项 | 改法 | 验证 |
|---|---|---|
| 第 7、8 步提示卡底部越出视口，底部的「跳过 / 上一步 / 开始用」被裁掉 | 原因：`TourDialog` 量卡片高度的 effect 依赖 `[]`，只在 `TourSession` 首次挂载时跑一次；Radix `Portal` 晚一帧才把 `Content` 挂到 document.body，此时 `cardRef.current` 为 `null`，测量直接返回，`cardSize` 一直停在初始估计 380×240。按 240px 夹 `top` 时，真实 356px 的卡片底部就会掉出屏幕。改法：卡片节点改用回调 ref 存进 state（`const [cardEl, setCardEl] = useState<HTMLDivElement \| null>(null)`，`ref={setCardEl}`），测量 effect 依赖 `[cardEl]`，挂上后立即同步量一次并用 `ResizeObserver` 持续跟踪 | 1426×914：第 7 步 `12–345`、第 8 步 `546–902`（vh−12）；默认小窗口 426 高：8 步全部 `bottom ≤ 414`，每步「跳过 / 上一步 / 下一步 / 开始用」全部在视口内；点「开始用」后弹窗消失、写入 `vibe-tour-done=1`、回到起始页 |
| 回归测试 | `TourDialog.test.tsx` 原用例把同尺寸 `rect`（200×100）套给所有元素，改为只给目标元素；新增用例模拟卡片真实高度 356px，断言 `top=400px` 且底边正好等于 `innerHeight−12` | `npm test` 12 files / 126 passed；`npm run typecheck` 通过；`npm run lint` 0/0；`npm run build` 通过（`assets/index-CTDA3WSi.js`） |


---

## 19. 2026-12-18 线上版改造：五条理念落地

依据 `docs/PLAN-online-loop.md`，把「提问定位 / 闭卷重建 / 清晰反馈 / 讲出来 / 固定时段」落进 Go + React，并补上线上模式的最小账号层。

| 项 | 改动 | 验证 |
|---|---|---|
| 提问前定位 | `POST /api/ask` 接受 `knowns`、`stuck`，`generate.RunWithExtra` 把背景带进提示词；`AskBox` 展开区可从概念卡多选「我已知道」并填「我最卡」 | 真实生成：`knowns ["光的色散"]`、`stuck` 落盘；系统提示词新增 `nextQuestions`，4 页话题返回 3 条「接着问」 |
| 闭卷重建 | `POST /api/rebuild` 按页并行调用评分（参考=要点，上下文=正文），≤1 分写入疑点（source=rebuild）；`RebuildDialog` 逐页作答、结果可「回看第 N 页」 | 冒烟：2 页作答 → 2 页低分，合计 2/6，记录 `rebuilds`；疑点落盘 2 条 |
| 每页 checkpoint | `POST /api/checkpoint` 评分并记 `checkpoints`；`POST /api/reteach` 按漏点复用 `rewriteDetails` 重写该页；`CheckpointPanel` 嵌入讲解区 | 真实评分 1 分→列出 3 条漏点、纠正 1 段；浏览器提交得到「2 分 · 部分」并出现「按漏点重讲这页」 |
| 讲一遍 | `POST /api/lecture` 新提示词 `lecture_sys`（模型扮听众）；缺口最多 3 条写入疑点（source=lecture）；`LectureDialog` | 真实调用：2 个追问 + 3 个缺口，全部写入疑点 |
| 自学时段 | `GET/POST /api/slots`（校验星期 0–6、HH:MM、10–120 分）；`GET /api/today`（下一时段/到期/前沿问题）；`GET /api/calendar.ics`（每周 RRULE）；设置页 `SlotSettings`、首页 `TodayCard` | 保存 2 个时段；today 返回 `next 周六 09:30` 与 `newQuestion`；ics 2 个 VEVENT |
| 线上模式 | `VIBE_LEARNING_AUTH=1` 时：`/api/auth/{me,guest,register,login,logout}`、按 `uid` 的 Store 切换（`Routes` 分发 + 按需构建 mux）、游客 3 次/日、用户 20 次/日、`429`；`daemon.py` / `start.bat` 默认开；关闭时行为不变 | 冒烟：未登录 `/api/topics` 401；游客注册认领后 1 篇话题、额度 3→20；登录另一会话同用户可见、全新游客 0 篇；额度 0 时 `/api/ask` 立即 429；auth 关时 `/api/auth/me` → `auth:false` |
| 举报/导入/PWA | `POST /api/feedback` 追加 `reports.jsonl`；`POST /api/import` 安全解压备份 zip；`manifest.webmanifest`、`sw.js`、图标 192/512/180；`index.html` theme-color 与 manifest；设置页 `AccountCard`、`ImportCard` | 反馈 200；375px 宽首页/话题/设置 `scrollWidth=375`；`window.__errs=[]` |
| 回归 | 前端 typecheck、lint 0 error、vitest 12 文件 126 项、build（`index-H87VZ4CK.js`）；Go build/vet；`python selfcheck.py` 225 passed | 见运行日志 |


---

## 20. 2026-12-18 管理员账号与后台管理面板

需求：需要一个管理员账号和后台面板，并先看业界通常做法。调研后的取舍：管理员不通过公开注册产生（参考 Discourse 的 `ADMIN_EMAIL` 引导、GitLab 的 initial_root_password 文件思路、Django 的 `createsuperuser`），角色检查必须在服务端，所有写操作留审计（SaaS 管理员与客服访问的通行做法；模仿/另见双身份审计原则），首任管理员用一次性初始口令文件 + 强制尽快更换。

| 项 | 改动 | 验证 |
|---|---|---|
| 角色与口令 | `authUser` 增加 `admin`、`disabled`；口令哈希升级 PBKDF2-HMAC-SHA256（12 万次，`pbkdf2$120000$hex`，旧哈希仍可校验）；停用账号登录被拒且现有会话失效 | 单测 `TestPBKDF2SHA256KnownVector`（RFC 测试向量）与 `TestPasswordHashAndVerify` 通过 |
| 引导管理员 | `-create-admin` 命令行（邮箱/口令走环境变量，不打印口令；重设口令并踢掉旧会话）；`BootstrapAdmin` + 启动时环境变量只提升不改口令；`tools/admin.py create/list/reset-password`（getpass 交互）；本次已在 `data/` 创建 `admin@vibe.local`，一次性口令写 `data/admin-initial-password.txt`（0600，未进入对话与日志） | 临时数据目录冒烟：CLI 建号 → 哈希前缀 `pbkdf2$120000$` → 登录返回 `admin:true` |
| 后台接口 | `/api/admin/overview`（账号/角色/停用、话题数、今日生成与活跃、举报数、7 日用量）、`/api/admin/users`（GET 搜索列表；POST disable/enable/promote/demote/delete）、`/api/admin/reports`、`/api/admin/usage`、`/api/admin/audit`；全部服务端校验管理员，账号模式关闭返回 403 | 冒烟：非管理员 403；未登录 401；停用后对方会话 401；自我停用/降级/删除 400；最后一名管理员保护；删号后数据目录不存在；审计 4 条；auth 关闭时 403 |
| 保护与审计 | 不能对自己做停用/降级/删除；至少保留一名启用中的管理员；停用即删会话；删号连 `data/u/<id>` 一起删并清用量；动作写 `data/admin-audit.jsonl` | 同上 |
| 后台面板 | `AdminPage`（`/admin`）：概览、账号（搜索、停用/启用、设/取消管理员、删除两段确认）、举报、用量 14 天、审计；顶栏「管理」只对管理员显示；非管理员/本地模式显示无权提示 | 浏览器：管理员登录 → 顶栏出现「管理」→ 后台显示账号总数 2、账号页 2 行含「（你）」；UI 按钮停用游客成功，行内变「已停用」、审计出现 disable；375px 宽无横向溢出、`window.__errs` 为空 |
| 回归 | `go build/vet ./...` 通过；`go test ./internal/api` 通过；前端 typecheck/lint/0 error；vitest 12 文件 126 项；build（`index-CXQIihyK.js`） | 见上 |


---

## 21. 2026-12-18 上线准备（第 1 周）：容器部署、IP 限速与全站上限、工程外壳

| 项 | 改动 | 验证 |
|---|---|---|
| 防刷与成本护栏 | `ratelimit.go`：按 IP 限游客创建（`VIBE_LEARNING_GUEST_PER_IP`，默认 3）与生成次数（`VIBE_LEARNING_GEN_PER_IP`，默认 10），全站每日上限（`VIBE_LEARNING_DAILY_CAP`）；`X-Forwarded-For` 仅在来自回环时信任；计数存 `data/ipusage.json`；仅账号模式生效 | Go 单测（IP 计数与重读、env 解析、clientIP 转发头）通过；`go build/vet` 通过 |
| 容器部署 | `Dockerfile`（node 构建前端 + Go 构建二进制 + alpine 运行，非 root、healthcheck）、`docker-compose.yml`（app + caddy、`./data` 卷、`no-new-privileges`）、`Caddyfile`（自动 HTTPS、HSTS、50MB 请求体）、`.env.example`、`docs/DEPLOY.md`、`tools/backup-data.sh` | 配置文件与脚本落盘；本机 Docker Desktop 守护进程未运行，容器构建未在本地执行（部署时在服务器验证） |
| 工程外壳 | `LICENSE`（MIT）、`.github/workflows/ci.yml`（Go vet/build/test + web typecheck/lint/test/build）、`.dockerignore`、`.gitignore` 增加 `.env` 与 `*.tar.gz`；清理 `stderr.log`、`.trae/`、`__pycache__/`、空 `.screenshots/` | 工作区干净，CI 文件语法人工核对 |
| README 首屏 | 徽章、定位一句话、四格能力表、规模、架构图、部署文档入口 | — |


---

## 22. 2026-12-21 上线到 测试服务器:8081

| 项 | 内容 |
|---|---|
| 服务器 | 测试服务器（Ubuntu 24.04，2 vCPU，1.6 GB 内存，2 GB swap；无 Docker，nginx 已占 80 与 8080，防火墙放行 8081） |
| 形态 | 本机交叉编译 Linux 静态二进制（7.6 MB）+ `web/dist` 上传到 `/opt/vibe-learning`；未用 Docker（构建会吃满 1.6 GB 内存） |
| 进程 | systemd `vibe-learning.service`：专用用户 `vibe`、`EnvironmentFile=.env`（600）、`ProtectSystem=full`、`ProtectHome=true`、`ReadWritePaths=/opt/vibe-learning/data`、`Restart=always`；常驻 RSS 约 7 MB |
| 配置 | `GO_ADDR=0.0.0.0:8081`、`VIBE_LEARNING_AUTH=1`、游客 3 次/日、每 IP 游客 2 个与生成 6 次/日、全站 200 次/日、`TZ=Asia/Shanghai`；API key 只写在服务器 600 的 `.env` |
| 管理员 | 管理员口令重置为随机值，存在服务器上 600 权限文件；`tools/admin.py` 已上传；登录接口返回 200 |
| 实测 | 外网 `http://203.0.113.10:8081/` 返回 1499 字节首页；`/healthz` ok；游客提问「为什么天空是蓝色的？」52 秒生成 4 页话题（title 天空为什么是蓝色的，标签 物理/大气光学/散射）；1440×900 浏览器三栏正常、`__errs` 为空 |
| 待办 | 绑定域名并上 HTTPS（当前 HTTP + 端口）；给游客提供预置示例话题（新游客看到的是空列表） |


---

## 23. 2026-12-21 示例与指引、仓库清理、SQLite 事件库、学习顾问、完整 CI/CD

| 项 | 改动 | 验证 |
|---|---|---|
| 初始示例 | `seed/topics` 两篇（天空为什么是蓝色的 4 页、飞机为什么能飞 5 页）+ 对应 concepts；`api.SeedDir`（`VIBE_LEARNING_SEED`，缺省 `../seed`）；`seedGuest` 在游客创建与新注册且 topics 为空时复制，不覆盖已有内容 | Go 单测 `TestSeedGuestCopiesOnce`；临时服务游客创建后 `/api/topics` 返回 2 篇 |
| 初始指引 | 向导 8 → 9 步：新增「合上讲义，重建一遍」（锚点 `data-tour="loop-bar"`，讲 学/验/测/记/复 与 重建/讲一遍）；首页加「第一次使用，按这三步走」提示卡（localStorage 记住「知道了」） | vitest 126 通过（tour-steps 9 步、TourDialog 文案 1/9） |
| 仓库清理 | 删除旧原生前端 `js/ css/ vendor/ index.html`、Python 回退与守护（`server.py llm.py fsrs.py selfcheck.py migrate_v2.py organize.py report.py daemon.py start.bat stop.bat _notify.ps1` 及 .vbs/.bat）、`archive/`、`USAGE.md`、`GUIDE.md`、`docs/PLAN-online-loop.md`、`tools/{parity*,review_parity,functest_go}.py`；`static.go` 去掉 `/legacy` 与 `/usage`；顶栏与命令面板去掉「旧版」，404 只留回首页 | 受控文件 293 → 225；go build/vet/test、web typecheck/lint/test/build 全绿 |
| SQLite 事件库 | `go/internal/db`：modernc.org/sqlite（纯 Go），WAL、`schema_migrations`、`events(id,day,uid,kind,topic_id,meta,created_at)` + 3 个索引；`api.Routes` 用 `statusRecorder` 对白名单 POST 且 <400 记事件；`/api/admin/db` 与后台概览「事件库（SQLite）」卡片 | `go test ./internal/db`；临时服务 agent 调用后 `vibe.db` 出现 `agent` 事件；`docs/DATABASE.md` |
| Agent 应用 | `POST /api/agent/plan`：模型 JSON 决定工具（due_list / topic_list / stats / search，全部只读），Go 执行回填，最多 4 次工具、5 轮；返回 answer + steps + elapsedMs；首页「学习顾问」卡片展示建议与工具轨迹 | 本地账号模式实测：11 秒、调用 due_list → topic_list → stats，输出中文排程建议；`docs/AGENT.md` |
| CI/CD | `release.yml`（tag v*：构建 linux/amd64 静态二进制 + 前端 → tar.gz + sha256 → GitHub Release；另构建并推送 ghcr.io 镜像）；`uptime.yml`（每 30 分钟探 `/healthz`）；`docs/CICD.md`；服务器 `deploy.sh` + `vibe-deploy.service/timer`（拉取式 CD，校验、替换、健康检查、失败回滚）+ `vibe-backup.service/timer`（每日 03:17） | 定时器已启用；tag v0.5.0 触发 release 后由服务器自动拉取验证（见下一节） |
| 版本 | `/healthz` version 0.5-go | — |


---

## 24. 2026-12-21 线上验证与 v0.5.1

| 项 | 结果 |
|---|---|
| v0.5.0 → 服务器 | 服务器到 GitHub 下载被 300 秒超时截断（3.9/9.5 MB）；改为本地构建离线包上传后执行 `VIBE_TARBALL=... VIBE_TAG=v0.5.0 deploy.sh`，成功：`VERSION=v0.5.0`、`/healthz` version `0.5-go`、`seed/topics` 两篇、`data/vibe.db` 已建、原账号数据保留 |
| 线上功能 | 新游客 `uf3e4d309802c` 创建即得到两篇示例（飞机为什么能飞、天空为什么是蓝色的）；`/api/agent/plan` 10.4 秒返回，调用 `due_list → topic_list → stats`；管理员 `/api/admin/db`：SQLite 3.46.0、schema v1、事件 1 条（agent） |
| v0.5.1 Release | 修复 GHCR 镜像名为小写；`release` workflow（assets + docker 镜像推送）成功；服务器自动拉取因 GitHub 下载过慢断流（约 13 KB/s，重试仍失败），改用离线包 `VIBE_TARBALL=/tmp/vibe-rel-051.tar.gz VIBE_TAG=v0.5.1 deploy.sh` 安装成功：`VERSION=v0.5.1`、`/healthz` version 0.5-go；线上 1440 浏览器复查：9 步向导、首次提示卡、学习顾问卡片、两篇示例话题均在，`__errs` 为空 |


---

## 25. 2026-12-21 P1：业务库进 SQLite、Agent 提案确认与评测

| 项 | 改动 | 验证 |
|---|---|---|
| 服务器清理 | 测试服务器杀掉全部 Trae 远程服务进程（node/agent-t 等 8 个，此前占约 700 MB）；内存 from 1.24 GB used → 363 MB used / 868 MB available | `pgrep -af trae` 为空；`free -m` |
| 数据库 v2 | `internal/db`：`SchemaVersion=2`，新增 `users / sessions(外键) / usage / ip_usage / audit` 表与索引；`importLegacy` 在 users 为空时导入旧 JSON 与审计 jsonl，孤立会话按外键丢弃，旧文件改名 `.migrated`；`authStore / usageStore / ipStore / appendAudit / recentAudit / purge / admin.py` 改读写 SQLite（`dbshared.go` 每根一个句柄） | `go test ./internal/db`（含 `TestImportLegacyJSONOnce`）；拷贝本地 data 跑新二进制：管理员登录 200、概览 `db.counts` users=1 sessions=4 audit=2、旧文件全部改名 |
| Agent | `agent.go` 拆出可注入的 `agentRun`；新增 `propose_slots`（只生成提案，不写盘）与 `/api/agent/apply`（仅 `set_slots`，`normSlots` 再校验）；`/api/agent/plan` 接入每日额度与 IP 限速；前端「学习顾问」显示提案与「应用时段」按钮；system prompt 更新 | `agent_test.go` 4 项（工具→提案→final、未知工具/非 JSON/模型错误、apply 白名单与非法时段、评测集 20 条）；vitest 126、typecheck/lint 通过 |
| 评测 | `cmd/agent-eval` + `testdata/agent_goals.json`（20 条）；本地实测：成功 20/20、工具命中 20/20、平均工具数 2.4、平均 9.18 秒、p95 12.78 秒；`docs/EVAL.md` 记录口径与局限 | 结果 json 在 scratch/agent_eval.json |
| 未做 | P1 第三项「流式」尚未开始；P2 资料/出处锚点、可观测性未开始 | — |


---

## 26. 2026-12-22 P1-3 流式生成 + 可观测性

| 项 | 改动 | 验证 |
|---|---|---|
| 两段式生成 | `prompts.json` 新增 `outline_sys` / `page_sys`；`generate/stream.go`：`Outline`（结构+分页大纲，detail 置空，失败重试一次）、`PageDetail`（按页补 detail+points，<60 字重试）；`stream_test.go` | `go test ./internal/generate` 通过 |
| 流式接口 | `POST /api/ask/stream`（SSE）：`outline`（立即返回骨架并生成 `generating:true` 草稿）→ 每页 `page`（落盘后推送）→ `done`（`generating:false`，写概念卡）；`page_error` 单页失败不中断；`statusRecorder` 增加 `Flush`；只支持新话题，追问仍走 `/api/ask`；计入每日额度 | 本地真实调用：outline 7.6s，page 13.4 / 25.0 / 28.1 / 31.4s，done 31.5s（单次旧流程约 52s）；落盘 4 页 detail 长度 155/202/151/114，`generating=false` |
| 前端 | `lib/api/ask.ts` 新增 `askNewStream`（fetch + SSE 解析，outline 即触发跳转）；`ask-store.submit` 改用流式，大纲返回后断流不算失败；`TopicPage` 在 `record.generating` 时每 1.5s 调 `refresh()` | typecheck / lint / vitest 126 / build 通过 |
| 可观测性 | `api/metrics.go`：最外层 `metricsWrap` 记录 class/method/status 计数与 sum/count；`GET /metrics`（Prometheus 文本：uptime、topics、请求、耗时、db 大小、events 按 kind）；`docs/OBSERVABILITY.md`；`uptime.yml` 走 `vars.UPTIME_URL` | `/metrics` 实测输出正常（含 ask_stream 请求与耗时） |
| 版本 | `0.7-go` | — |
| 未做 | 资料导入与出处锚点（P2 业务重点）、请求级结构化日志/直方图/告警 | — |


---

## 27. 2026-12-22 浏览器实测流式 + 全新数据目录修复

- 浏览器（1440）实走：输入「为什么天空是蓝色的？」点击「画给我看」。
  - 导航到 `/topic/<id>`：28.3 秒（当次模型较慢，接口直测曾为 7.6 秒）；此时 `generating=true`、四页 detail 长度全为 0 —— 骨架先出、正文尚未开始。
  - 第 1 页正文出现在 DOM：38.8 秒（页面轮询自动刷新，未手动刷新）。
  - 四页 detail 落盘顺序：164 → 158 → 161 → 133 字；57.6 秒 `generating=false`；`__errs` 为 0。
- 发现并修复：全新数据目录没有 `topics/` 等子目录，`/api/topics` 报 500（前端显示「后端处理失败」）→ `store.New` 启动时自动 `MkdirAll` 建 `topics / concepts / courses / notes / trash`。
- 局限：首图耗时随模型波动（7.6–28.3 秒），降方差需要缩短 outline 输出或并行预热，留待后续。


---

## 28. 2026-12-22 资料导入与出处锚点（P2）

| 项 | 改动 | 验证 |
|---|---|---|
| 资料库 | `api/sources.go`：`data/<root>/sources/<id>.json`；`POST/GET /api/sources`、`GET/DELETE /api/sources/<id>`；50–20000 字；URL 抓取（http/https、15s、400KB、拒绝内网与 file://、正则去标签转文本） | `sources_test.go`：CRUD、进提示词、URL 拒绝 127.0.0.1 / 169.254.169.254 / file:// |
| 提示词与锚点 | 提问带 `sourceIds`（最多 3 份，合计 12000 字预算）；extra 追加【参考资料】与 anchor 输出要求；`verifyAnchors` 归一（空白/全半角/智能引号/省略号/小写）后做原文子串校验；失败 `verified:false + reason` 进 warnings；`sourceId` 写错按 quote 反查；话题落 `sources / sourceIds / anchorStats` | 单测：归一、编造/过短拒绝、反查、统计；端到端（真实模型+135 字资料）：outline 11.5s、`anchorStats 4/4 verified`、四页正文 180/170/166/192 字、31.0s done |
| 界面 | `SourcePicker.tsx`：资料多选（≤3）+ 粘贴/URL 弹窗新建；`ask-store.sourceIds`；`askNewStream/askNew` 带 sourceIds；`ExplainPane` 每页展示「出处 · 标题：「quote」」与已核对/未找到标记 | typecheck / lint / vitest 126 / build 通过（浏览器未再手点） |
| 文档 | `docs/SOURCES.md`；README 能力表新增「资料与出处」行与文档链接 | — |
| 版本 | `0.8-go` | — |
| 未做 | critic 复核引用是否支持论述；PDF/PPTX；批量锚点通过率评测 | — |


---

## 29. 2026-12-22 修正已有问题：深链被向导顶回首页、critic 复核引用相关性

| 问题 | 根因 | 修复 / 验证 |
|---|---|---|
| 直接打开或刷新 `/topic/<id>` 会回到首页 | 首次进入时 AppShell 无条件自动打开向导，向导第 1 步路由是 `/`，其 `navigate(current.route)` 把深链顶回去 | `AppShell` 仅在 `pathname === "/"` 时自动打开向导（手动从顶栏打开不受影响）；浏览器实测：清除 `vibe-tour-done` 后硬打开 `/topic/20261222-110012-3f61`，URL 保持、话题与出处块渲染、`__errs` 0 |
| 引用只校验了"是原文"，没有校验"是否支持本页论述" | `criticReview` 不带 sources / anchors | 有资料的话题在质检时把 sources 与 anchors 交给 critic，要求输出 `anchorChecks`；`normAnchorChecks` 归一后写回 `anchor.relevance/relevanceNote`，`unsupported` 记疑点；`quality.anchorChecks` 落库；讲解页显示相关性提示。实测 `POST /api/sweep {"limit":1}` 44 秒，`anchorChecks` 4/4 `support`，`quality.status=pass` |
| 缺批量口径与测试 | — | `TestNormAnchorChecks`、`TestAnchorBatchEval`（10 条原文引用 10/10 通过、10 条编造引用 10/10 拦截）；`docs/SOURCES.md` 更新 |
| 说明 | 曾尝试在生成后异步触发 qualityJob，实测 90 秒仍未返回；为不引入不确定延迟，移除自动触发，相关性检查跟随质检任务（sweep / 课程节点）执行 | — |


---

## 30. 2026-12-22 资料导入补齐：PDF / PPTX / 图片 OCR、网页正文提取 readability-v2、后台资料视图

| 项目 | 实现 | 验证 |
|---|---|---|
| 文件上传 | `POST /api/sources/upload`（multipart ≤8MB）：PDF 走 `ledongthuc/pdf` 取文本层，PPTX 用标准库 zip+xml 按页读 `<a:t>`，图片走 `llm.CompleteVision`（模型 `VIBE_LEARNING_VISION_MODEL`，缺省主模型），TXT/HTML 走整理与 readability | 本地 E2E：pptx 0.1s/144 字、txt 0.1s/83 字、pdf 0.1s/285 字、png OCR 2.7s/82 字（中英文三行全对） |
| 文本整理 | 新增 `internal/extract`：`Tidy`（去重、去页号、去模板行）、`FromHTML`（DOM 去噪声 + 打分选容器 + 按块输出） | `extract_test.go`：HTML 噪声 0 泄漏、Tidy 去重、PPTX 顺序、PDF 文本层；`TestSourceUploadTXT/PPTX/Unsupported` |
| 网页提取 | `fetchSourceURL` 改用 `extract.FromHTML`，保留 SSRF 限制与 400KB 上限 | 同上；粘贴文本入库前同样过 `Tidy` |
| 安全闸门 | `gate` 仅对 upload 放行 multipart；`originOK` 增加同 Host 放行 | 本地 curl 上传 200；其余接口仍 415 |
| 后台资料 | `GET /api/admin/sources`（跨用户扫描 + 汇总 + 搜索），`collectAdminSources` 可单测 | `TestCollectAdminSources`；浏览器实测管理员「资料」分区：统计卡、类型标签、前五用量、两条记录、375px 无溢出、错误 0 |
| 依赖与镜像 | 引入 `ledongthuc/pdf`、`golang.org/x/net/html`；`go.mod` → go 1.26；`Dockerfile` 基础镜像 `golang:1.26-alpine` | `go test ./...` 全过；CI 用 `go-version-file` 跟进 |
| 文档 | `docs/SOURCES.md` 增「文件导入」「网页正文提取」「后台资料视图」与局限；README 功能表更新 | — |


---

## 31. 2026-12-22 Push 式 CD、额度管理归管理员、请求准入原子预留

| 项目 | 实现 | 验证 |
|---|---|---|
| Push 式 CD | `release.yml` 新增 `deploy` 任务：下载 `server-bundle` artifact → 写临时 deploy key / known_hosts（严格校验）→ scp 到服务器 → `VIBE_TARBALL=... deploy.sh` → 校验 `/healthz` 与 `VERSION`。Secrets：`DEPLOY_HOST`、`DEPLOY_SSH_KEY`（必填），`DEPLOY_USER`/`DEPLOY_PORT`/`DEPLOY_KNOWN_HOSTS`（可选）；未配置时跳过并 warning。服务器 `vibe-deploy.timer` 已 `disable --now` 停止轮询 | 新增 `tools/push-deploy.sh`（本地等价推送），本轮发布 v0.11.0 由它实际完成 |
| 额度管理 | SQLite schema v3：`users.quota_limit`（个人覆盖）+ `settings` 表（`quota_guest/quota_user/quota_ip_gen/quota_daily_cap`）；`GET/POST /api/admin/quota`、`POST /api/admin/users action=quota`；后台新增「额度」分区（全局四项 + 今日用量 + 每用户覆盖输入），账号列表显示 `今日 used/limit`；修改写审计 `quota.update` / `user.quota` | `TestQuotaConfigAndOverride`；本地账号模式后台实测 |
| 最后一个请求不中断 | `quotaCheck` + 事后 `quotaNote` 改为 `reserveQuota`：准入时在互斥锁内一次性完成「检查用户额度 + IP 生成数 + 全站上限 → 占用 1 次」，返回 release 回调；请求一旦准入不再检查额度，失败/中断释放 1 次（`usage.n`、`ip_usage.gens` 回退）；`/api/ask`、`/api/ask/stream`、`/api/agent/plan` 全部接入 | `TestReserveQuotaLastSlotRefund`（占最后 1 次→第二个 429→退款→可再请求）、`TestReserveQuotaConcurrent`（12 并发抢 3 个名额只放行 3 个且 used=3） |
| 文档 | `docs/CICD.md` push 部署 + Secrets 表 + 本地脚本；`docs/DEPLOY.md` 额度说明；`docs/DATABASE.md` v3；README 更新 | — |
