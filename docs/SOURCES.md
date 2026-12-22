# 资料导入与出处锚点

目标：让讲解**有资料依据、可核对原文**，而不是只靠模型记忆。P2 业务重点的第一版只做「粘贴文本 / 公开网页链接」，不支持 PDF、PPTX。

## 数据模型

每份资料存在 `data/<root>/sources/<id>.json`（账号模式下 root 是 `data/u/<uid>`）：

```json
{"id":"s8e0b637030","title":"大气散射讲义","kind":"text","text":"…原文…","chars":135,
 "sha256":"…","origin":"","createdAt":1797907812.0}
```

- `kind`：`text` 或 `url`；`origin` 是原始 URL（仅 URL 导入时）。
- 限额：正文 50–20,000 字（超长截断）；一次提问最多 3 份；进提示词的资料合计约 12,000 字，单份最多 6,000 字（超出截断并注明）。

## 接口

| 方法与路径 | 说明 |
|---|---|
| `POST /api/sources` | body：`{title?, text?, url?}`；`text` 与 `url` 二选一；返回 `{ok, source}` |
| `GET /api/sources` | 资料列表（新→旧） |
| `GET /api/sources/<id>` | 读全文 |
| `DELETE /api/sources/<id>` | 删除 |
| `/api/ask`、`/api/ask/stream` | 请求体加 `sourceIds: ["s…"]`（最多 3 个） |

URL 抓取（`fetchSourceURL`）的限制：

- 仅 `http/https`；15 秒超时；最多 3 次重定向；响应体只读 400 KB；
- 只接受 `text/html`、`text/plain`、`application/xhtml`；
- 解析域名后拒绝回环、私网、链路本地、未指定地址（含重定向目标），防 SSRF；
- 用正则去 `<script>/<style>` 等后转文本（不是完整 HTML 解析器，复杂页面可能残留导航文字）。

## 生成与锚点校验

提问带资料时，服务端把资料块追加到提示词：

```
【参考资料】请严格依据下面的资料讲解，不要编造资料里没有的事实；资料没覆盖的部分要明说。
每一页 step 必须增加 anchor 字段：{"sourceId":"<sourceId>","quote":"<资料中的连续原文，10–40 字，逐字抄写、不省略不改写>"}；某一页确实找不到可引用原文时不要给 anchor。
资料 1（sourceId: s…，标题：…）：
<<< … >>>
```

生成后由 `verifyAnchors` 逐页检查（`go/internal/api/sources.go`）：

1. 取 `anchor.quote`，去掉首尾引号；`normForMatch`：去掉所有空白、全角 ASCII 转半角、智能引号/破折号/省略号归一、英文转小写；
2. 归一后长度 6–80 字符，且在对应资料（按 `sourceId`）归一文本中作为**连续子串**出现 → `verified: true`；
3. `sourceId` 缺失或写错时，按 quote 在所选资料里反查，唯一命中则回填 `sourceId`；
4. 失败写 `verified: false` 与 `reason`（引用太短 / 引用过长 / 不是资料中的连续原文 / sourceId 不存在），并把「第 N 页的引用未在资料中找到」追加进响应 `warnings`。

落库字段：话题 `sources`（`[{id,title,kind,chars}]`）、`sourceIds`、`anchorStats`（`total / verified / missing / invalid`）；每个 step 的 `anchor` 保留 `quote / sourceId / verified`。流式接口在 `outline` 事件里就带回 `sources` 与 `anchorStats`。

## 界面

- 提问框新增「资料：先依据资料生成（可选）」：勾选已有资料（最多 3 份），或「＋ 粘贴资料 / 网页链接」弹窗新建（标题可选，文本与 URL 二选一）。
- 讲解页每页渲染完正文与要点后展示出处块：`出处 · <资料标题>：「<quote>」`，下一行 `✓ 已核对为资料原文` 或 `未在资料中找到（原因）`。

## 验证

- 单测 `go/internal/api/sources_test.go`：空白/全半角/智能引号归一、编造引用与过短引用拒绝、`sourceId` 反查、CRUD、进提示词、URL 拒绝内网与 file://；`TestAnchorBatchEval`：10 条原文引用 10/10 通过、10 条编造引用 10/10 拦截；`TestNormAnchorChecks`。
- 端到端（本地、真实模型，问题「为什么天空是蓝色的？」，资料 135 字）：
  - `outline` 11.5 秒，`anchorStats = {total: 4, verified: 4, missing: 0, invalid: 0}`；
  - 四页正文 180 / 170 / 166 / 192 字，`done` 31.0 秒，`generating=false`；
  - 四页 anchor 全部 `verified: true`，quote 均为资料原文片段。


## critic 复核引用是否支持论述

质检任务（`qualityJob`，由 `POST /api/sweep` 与课程节点触发）在有资料的话题上会多问一轮 critic：

- 请求体额外带上 `sources`（每份截断 4000 字）与 `anchors`（page / sourceId / quote / verified）；
- 要求 critic 返回 `anchorChecks: [{page, verdict: support|weak|unsupported, note}]`；
- Go 侧 `normAnchorChecks` 归一并写回每页 `anchor.relevance / anchor.relevanceNote`；
- `unsupported` 额外记一条疑点「引用不支持本页论述：…」（`source=critic`）；
- 质检结果 `quality.anchorChecks` 保留原始判定，讲解页在「出处」块下方显示「引用与本页论述关联较弱 / 引用不支持本页论述」。

实测（真实模型，135 字资料，4 页话题，`POST /api/sweep {"limit":1}`）：44 秒完成，`quality.anchorChecks` 4 条全部为 `support`，四页 `anchor.relevance` 均为 `support`，`quality.status = pass`。

说明：这条检查跟随质检任务执行，不会在每次生成时自动再调一次 critic（避免额外耗时与费用）；生成后需要复核时运行一次质检即可。


## 文件导入：PDF / PPTX / 图片 / TXT / HTML

入口 `POST /api/sources/upload`（multipart，字段 `file`，可选 `title`，≤8MB）。返回与文本导入相同的 `{ok, source}`，资料带 `kind` 与 `extractor`：

| 文件 | kind | extractor | 实现 |
|---|---|---|---|
| `.pdf` | pdf | pdf | `extract.FromPDF`：逐页 `GetPlainText` 取文本层；文字不足 10 字报「可能是扫描件」 |
| `.pptx` | pptx | pptx | `extract.FromPPTX`：按 `ppt/slides/slideN.xml` 数字序读 `<a:t>`，按页输出「【幻灯片 N】」；标题取 `docProps/core.xml` |
| `.png/.jpg/.jpeg/.webp` | image | ocr | 视觉模型多模态补全（`llm.CompleteVision`）：模型取 `VIBE_LEARNING_VISION_MODEL`，缺省同主模型；只输出图片文字 |
| `.txt/.md` | text | tidy | `extract.Tidy` 整理 |
| `.html/.htm` | html | readability-v2 | 与网页链接同一套正文提取 |

- 所有结果统一经过 `extract.Tidy`（去重、去页号码、去「登录后查看 / 版权所有」等模板行），再按原规则做 50 字下限、20000 字上限与 sha256。
- 实测（本地，`upload-data` 空目录，真实模型）：
  - `大气散射.pptx` 0.1 秒 → kind=pptx，144 字，两页文字按序提取；
  - `笔记.txt` 0.1 秒 → kind=text，83 字；
  - `Rayleigh.pdf` 0.1 秒 → kind=pdf，285 字，英文三行全部提取；
  - `ocr.png` 2.7 秒 → kind=image，82 字，中文与英文三行识别无误。
- 安全闸门：`gate` 只对 `/api/sources/upload` 放行 `multipart/form-data`（其余写接口仍要求 JSON）；同源校验允许本机与同 Host 来源。

## 网页正文提取（readability-v2）

`fetchSourceURL` 不再用正则去标签，改为 `golang.org/x/net/html` 解析 DOM 后走轻量 Readability：

1. 先取 `og:title` / `og:site_name` / `author`，`<title>` 与 `<h1>` 依次兜底；
2. 删除 `script/style/noscript/iframe/svg/form/nav/header/footer/aside` 以及 `role=navigation|complementary|banner|contentinfo`、`class/id` 命中 `sidebar/footer/comment/share/recommend/cookie/popup/qrcode…` 的节点；
3. 对 `div/section/article/main/td` 按段落字数打分（`article/main/role=main` 加分，≥20 字的 `p/li` 计入），选最高分容器；低于 80 分回退 `body`；
4. 按 `p/h1-h6/li/blockquote/pre/figcaption/td` 顺序输出，过 `Tidy`（去重、去页号码与模板行）。

实测单测 `TestFromHTMLReadability`：含导航/登录/注册/侧栏「相关推荐」/版权/脚本的页面，提取结果只保留 `<article>` 内标题与三段正文，噪声词 0 条；`TestTidyDedupAndPageNumbers` 验证重复段、`- 12 -`、`第 3 页`、模板行被清理。粘贴文本在入库前也会过 `Tidy`（实测 5 段含重复段 + 模板行的文本 → 2 段 53 字）。

补充：URL 抓取仍限单页、不执行 JS；纯文本响应按文本整理；内网地址与重定向仍拒绝。

## 后台资料视图

`GET /api/admin/sources?q=&limit=200`（管理员）：扫描 `data/sources` 与 `data/u/<uid>/sources`，返回：

- `sources`：id / uid / owner（邮箱，游客显示「游客 u…」）/ title / kind / chars / origin / extractor / createdAt / preview，最新在前；
- `summary`：`byKind`、总字数、来源账号数、类型数；`topUsers`：按字数前五。
- `q` 同时匹配标题、来源账号与类型。
- 前端后台新增「资料」分区：4 个统计卡（总数 / 总字数 / 来源账号 / 平均字数）、按来源类型标签、用量前五、资料列表与搜索；概览页新增「资料总数」卡片。
- 实测（本地账号模式 + 管理员 `admin@vibe.local`）：上传/新建两份资料后，后台显示「PPTX · 1、文本 · 1」「admin@vibe.local · 2 份 · 197 字」，列表两条记录正确；375px 无横向溢出，控制台错误 0。单测 `TestCollectAdminSources` 覆盖本机 + 两个用户、q 过滤与按用户汇总。

## 局限与下一步

- 资料只校验「被引用」，不检查讲解是否超出资料范围（可能仍有资料外的补充）。
- 评测目前为单样例，未做批量锚点通过率与伪造引用拦截率统计。
- PDF 只取文本层：扫描件需走图片 OCR；中文 PDF 若缺 ToUnicode 映射可能乱码（需实测样本）。PPTX 只取文字，不含图表/批注；图片 OCR 依赖主模型视觉能力与临时视觉模型配置。
- 网页提取不执行 JS，单页源站需可直连；动态渲染站点可能只抓到骨架。
