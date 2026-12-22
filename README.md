# Vibe-Learning

**问一句，AI 边讲边画；读完闭卷重建，再讲给别人听。**

[![ci](https://github.com/eryieryiya/Vibe-Learning/actions/workflows/ci.yml/badge.svg)](https://github.com/eryieryiya/Vibe-Learning/actions/workflows/ci.yml)
[![release](https://github.com/eryieryiya/Vibe-Learning/actions/workflows/release.yml/badge.svg)](https://github.com/eryieryiya/Vibe-Learning/actions/workflows/release.yml)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

暂不提供公开在线演示；按下方步骤自托管运行，部署说明见 [docs/DEPLOY.md](docs/DEPLOY.md)。

可自托管的 AI 学习工作台：把一个具体问题变成一张**逐页长出来的结构图**和逐页讲解，然后让你**闭卷重建**、**讲给外行听**，把缺口记成疑点，按你定好的每周时段回来看。

| | |
|---|---|
| 讲解 | 模型只产出结构（节点、连线、分页），坐标与排版由本地代码计算；`/api/ask/stream` 先返回骨架（SSE `outline`）再逐页推送正文（`page`），本地样例 7.6 秒出图、31.5 秒全文 |
| 记得住 | 每页随堂检验、闭卷重建（逐页评分报漏点）、讲一遍（模型扮听众追问并报缺口）；缺口自动变成疑点 |
| 资料与出处 | 粘贴文本 / 抓取网页（readability-v2 正文提取）/ 上传 PDF·PPTX·图片(OCR)·TXT·HTML → `/api/sources`、`/api/sources/upload`；后台资料列表与用量 → `/api/admin/sources`；提问带 `sourceIds`，每页必带 `anchor {sourceId, quote}`，服务端按去空白+全半角归一后核对原文，失败标 `verified:false` 并进 warnings；讲解页显示「出处」块 | `go/internal/api/sources.go`、`docs/SOURCES.md` |
| 学习顾问 | 只读 tool-calling：模型自己决定查「到期/话题/统计/搜索」，把工具轨迹与最终建议一起返回 |
| 数据归你 | 内容是可导出的 JSON + Markdown；账号事件进 SQLite；一个二进制 + `docker compose up -d --build` 即可上线 |

## 能力对应（求职岗位）

| 方向 | 项目里的落点 | 位置 |
|---|---|---|
| 前端全栈 | React 19 + TypeScript + Tailwind + shadcn/ui、三栏工作台与移动端、PWA、离线示例话题与 9 步向导 | `web/src/` |
| 后端全栈 | Go 标准库 HTTP 服务，80 个接口；账号/游客、PBKDF2 口令、会话、按账号隔离数据、每日额度（后台可改全局与个人额度、按请求预留失败退还）、IP 限速与全站上限、管理员后台与审计日志 | `go/internal/api/`、`go/cmd/` |
| 数据库管理 | SQLite（纯 Go 驱动、WAL、v3 迁移、外键、唯一索引）：账号、会话、额度与额度配置、IP 限流、审计、行为事件；旧 JSON 自动导入；内容仍为文件 + 原子写 | `go/internal/db/`、`docs/DATABASE.md` |
| Agent 应用 | `/api/agent/plan` 只读工具循环（due/topic/stats/search）+ `propose_slots` 提案，用户确认后走 `/api/agent/apply`；返回轨迹与提案；假模型单测 + 20 条评测：成功 20/20、工具命中 20/20、平均 9.2 秒 | `go/internal/api/agent.go`、`docs/AGENT.md`、`docs/EVAL.md` |
| 自动化运维 | GitHub Actions：lint/typecheck/测试/构建 + 打 tag 自动发 Release 与 GHCR 镜像；服务器 systemd 常驻、定时器自动拉取发布、每日备份；`/healthz` 巡检与 `/metrics`（Prometheus 文本：请求计数/耗时/事件） | `.github/workflows/`、`docs/CICD.md`、`docs/OBSERVABILITY.md` |
| 工程质量 | Go 单测（口令、限流、迁移、种子）、vitest 126 项、ESLint 0 warning、typecheck、CI 四道门 | `go/**/*_test.go`、`web/src/**/*.test.ts` |

规模：Go 约 10k 行、前端约 19.6k 行 TS/TSX。

## 架构

```
React 19 SPA (web/) ── /api ──▶ Caddy / nginx / systemd ──▶ Go :8770/:8081 ──▶ OpenAI 兼容模型（生成 / 评分 / critic / agent）
                                                                │
                      data/u/<uid>/{topics,concepts,courses,notes}   ← 每个账号一份（JSON + Markdown）
                      data/{users,sessions,usage,ipusage,admin-audit}.json|jsonl
                      data/vibe.db（SQLite, WAL）← 行为事件：ask / checkpoint / rebuild / lecture / agent ...
```

- 模型只出结构，坐标与分页由 Go 侧的确定性布局计算；前端用 SVG 渐进显影。
- 生成 → 随堂检验 → 闭卷重建 → 讲一遍 → 疑点 → 复习（FSRS 排期）构成闭环。
- 部署：`docs/DEPLOY.md`；CI/CD：`docs/CICD.md`；数据库：`docs/DATABASE.md`；Agent：`docs/AGENT.md`。

## 本机跑起来

需要 Go 1.25、Node 22。前端先构建一次，后端会直接服务 `web/dist`。

```bash
cd web && npm ci && npm run build && cd ..
cd go && go build -o ../bin/vibe-learning.exe ./cmd/vibe-learning && cd ..
# 本机单用户模式（不设 VIBE_LEARNING_AUTH 即为关闭）；模型 key 放环境变量或 data/config.json 的 api_key
VIBE_LEARNING_HOME=./data VIBE_LEARNING_API_KEY=*** ./bin/vibe-learning.exe
# 打开 http://127.0.0.1:8770 ，健康检查 /healthz
```

账号模式（游客/注册/额度/管理后台）：启动时加 `VIBE_LEARNING_AUTH=1`，第一个管理员用
`./bin/vibe-learning.exe -create-admin` 或在 `.env` 里给 `VIBE_LEARNING_ADMIN_EMAIL / PASSWORD`。
新游客会从 `seed/` 复制两篇示例话题（见 `go/internal/api/seed.go`）。

常用环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `VIBE_LEARNING_HOME` | `data` | 数据根目录 |
| `VIBE_LEARNING_API_KEY` / `OPENCODE_GO_API_KEY` | — | 模型 key；也可写 `data/config.json` 的 `api_key` |
| `VIBE_LEARNING_BASE_URL` | `https://opencode.ai/zen/go/v1` | OpenAI 兼容接口地址 |
| `VIBE_LEARNING_AUTH` | 关 | `1` 开启账号模式 |
| `VIBE_LEARNING_SEED` | `../seed`（存在时） | 新用户示例来源 |
| `VIBE_LEARNING_GUEST_QUOTA` / `USER_QUOTA` | 3 / 20 | 每个账号每天生成次数 |
| `VIBE_LEARNING_GUEST_PER_IP` / `GEN_PER_IP` / `DAILY_CAP` | 3 / 10 / 0 | 每 IP 每天建游客/生成次数、全站每日上限（0 不限） |

## 测试

```bash
cd go && go vet ./... && go test ./...
cd web && npm run typecheck && npm run lint && npm test && npm run build
```

## 目录

```
go/                 Go 后端：cmd/vibe-learning（入口）、internal/{api,db,store,generate,llm,fsrs,spec}
web/                React 前端：src/{pages,features,components,stores,lib,types}、public（PWA 图标与 sw）
seed/               新用户示例话题（topics + concepts）
docs/               DEPLOY.md / CICD.md / DATABASE.md / AGENT.md
tools/              admin.py（管理员维护）、backup-data.sh（备份）
.github/workflows/  ci.yml（测试与构建）、release.yml（Release + GHCR）、uptime.yml（定时巡检）
Dockerfile, docker-compose.yml, Caddyfile, .env.example
```

## 文档

- [docs/DEPLOY.md](docs/DEPLOY.md)：小服务器上线（Docker Compose + Caddy，或裸机 systemd）
- [docs/CICD.md](docs/CICD.md)：流水线、发布、回滚、服务器自动部署
- [docs/DATABASE.md](docs/DATABASE.md)：SQLite schema、迁移、索引、查询、备份
- [docs/AGENT.md](docs/AGENT.md)：学习顾问的工具循环、工具白名单、安全边界
- [docs/EVAL.md](docs/EVAL.md)：Agent 评测口径、结果与局限
- [docs/OBSERVABILITY.md](docs/OBSERVABILITY.md)：`/metrics`、healthz、事件表与运维日志
- [docs/SOURCES.md](docs/SOURCES.md)：资料导入、提示词约束、锚点校验规则与局限
- [DEVLOG.md](DEVLOG.md)：逐次改动与验证记录
