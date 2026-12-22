# CI/CD 与自动化运维

## 流水线总览

```
push / PR ──▶ ci.yml        go: vet → build → test
                            web: npm ci → typecheck → lint → test → build

push tag v* ──▶ release.yml
                ├─ assets: 构建前端 + Linux 静态二进制 → 打包 → GitHub Release（tar.gz + sha256）
                └─ docker: 构建镜像 → ghcr.io/eryieryiya/vibe-learning:<tag> 与 :latest

每 30 分钟 ──▶ uptime.yml    curl $UPTIME_URL/healthz（Settings → Variables 里的仓库变量；未配置则跳过），失败则 Action 红灯

服务器（拉取式 CD）──▶ vibe-deploy.timer 每 5 分钟执行 /opt/vibe-learning/deploy.sh
                       GitHub releases/latest → tag 与 VERSION 不同 → 下载、校验、替换、重启、健康检查
```

三个 workflow 都只用仓库自带的 `GITHUB_TOKEN`（release 需要 `contents: write`、docker 需要 `packages: write`），**不需要在仓库里配置任何服务器密钥**。

## CI（`.github/workflows/ci.yml`）

- 触发：所有 push 与 PR。
- `go` job：`go vet ./...`、`go build ./...`、`go test ./...`。
- `web` job：`npm ci`、`npm run typecheck`、`npm run lint`（0 warning 门槛）、`npm test`、`npm run build`。
- 任一失败即红；合并前必须绿。

## Release（`.github/workflows/release.yml`）

- 触发：推送 `v*` tag，或手动 `workflow_dispatch`。
- 任务：`assets`（构建并发布 Release 资产 + 上传 `server-bundle` artifact）→ `docker`（镜像）→ **`deploy`（push 式 CD）**。
- 产物：`vibe-learning-<tag>-linux-amd64.tar.gz`（含二进制、`web/dist`、`seed/`、`tools/admin.py`、`tools/backup-data.sh`、`DEPLOY.md`、`Caddyfile`、`.env.example`）与 `.sha256`。
- 镜像：`ghcr.io/eryieryiya/vibe-learning:<tag>` 与 `:latest`（Dockerfile 多阶段：node 构建前端 → Go 构建二进制 → alpine 运行时，UID 1000、healthcheck）。
- 发布说明由 GitHub 自动生成。

发版步骤：

```bash
git tag v0.11.0
git push origin v0.11.0
# release 工作流里的 deploy 任务会 SSH 推送 tar 包到服务器并执行 deploy.sh，最后校验 /healthz
ssh <服务器别名> 'cat /opt/vibe-learning/VERSION; systemctl is-active vibe-learning'
```

## Push 式 CD（`.github/workflows/release.yml` 的 `deploy` 任务）

触发条件：推送 `v*` tag，且 `assets` 任务成功。Actions 构建出 `vibe-learning-<tag>-linux-amd64.tar.gz` 后，**由 Actions 主动 SSH 到服务器推送并部署**，服务器不再轮询 GitHub。

需要的仓库 Secrets（Settings → Secrets and variables → Actions → New repository secret）：

| Secret | 必填 | 说明 |
|---|---|---|
| `DEPLOY_HOST` | 是 | 服务器地址（作为 Secret 保存，不写进仓库，避免在公开仓库暴露 IP） |
| `DEPLOY_SSH_KEY` | 是 | 部署专用 SSH 私钥全文（ed25519，建议只给这台服务器 root 用） |
| `DEPLOY_USER` | 否 | 默认 `root`（需要能写 `/opt/vibe-learning` 与 `systemctl`） |
| `DEPLOY_PORT` | 否 | 默认 `22` |
| `DEPLOY_KNOWN_HOSTS` | 否 | `ssh-keyscan` 输出；未配置时 Actions 现场 `ssh-keyscan` 并记录指纹 |

可用的专用密钥已在本地生成并放到 `.deploy/gh_deploy`（未入库、已 gitignore），对应公钥已写入服务器 `/root/.ssh/authorized_keys`；用你的终端把文件内容贴进 GitHub Secret 即可（不要贴到聊天里）：

```bash
cat .deploy/gh_deploy          # 填到 DEPLOY_SSH_KEY
cat .deploy/known_hosts        # 可选，填到 DEPLOY_KNOWN_HOSTS
```

流程：下载 `server-bundle` → 写临时 private key（0600）与 known_hosts（严格校验）→ `scp` 到 `/tmp/vibe-rel-<tag>.tar.gz` → `ssh` 执行 `VIBE_TARBALL=... VIBE_TAG=<tag> bash /opt/vibe-learning/deploy.sh` → `ssh` 校验 `/healthz` 与 `VERSION`。

- `deploy.sh` 负责：停服务 → 备份旧二进制为 `vibe-learning.prev` → 替换二进制、`web/dist`、`seed`、`tools` → 启动 → `curl /healthz`；失败自动回滚旧二进制并退出非零。
- 未配置 `DEPLOY_HOST` / `DEPLOY_SSH_KEY` 时，`deploy` 任务输出 warning 并跳过，不阻塞 CI（发版前请先配置）。
- 数据目录 `data/` 与 `.env` 不在发布包内，升级不触碰。
- 本地等价手动推送（开发机直接推，不依赖 Actions）：
  ```bash
  bash tools/push-deploy.sh <ssh-host>                         # 构建 + 打包 + scp + 远程 deploy.sh
  bash tools/push-deploy.sh <ssh-host> v0.11.0 --no-build      # 用已有 bin/vibe-learning-linux 与 web/dist
  ```

## 服务器端旧的拉取式（已停用，保留作兜底）

- `vibe-deploy.timer` / `vibe-deploy.service` 仍保留在服务器上，但已 `systemctl disable --now`，不再轮询 GitHub；`deploy.sh` 的 `VIBE_TARBALL` 离线入口仍被 push 式 CD 与本地脚本使用。
- 如需临时恢复拉取：`systemctl enable --now vibe-deploy.timer`；或手动 `systemctl start vibe-deploy.service`。

## 备份定时器

- `vibe-backup.timer`：每天 03:17 执行 `tools/backup-data.sh /opt/vibe-learning /root/vibe-backups 14`，打包 `data/`（排除 backups 与 logs，含 `vibe.db` 与 WAL），保留 14 天。
- 手动备份：`ssh <服务器别名> '/opt/vibe-learning/tools/backup-data.sh'`。
- 恢复：停服务 → 解包覆盖 `data/` → 启动（见 `docs/DEPLOY.md`）。

## 巡检与手动回滚

- `uptime.yml` 每 30 分钟探测线上 `/healthz`，失败时在 Actions 页面可见（GitHub 会向仓库 owner 发通知邮件）。
- 发布回滚：在服务器上 `cp /opt/vibe-learning/vibe-learning.prev /opt/vibe-learning/vibe-learning && systemctl restart vibe-learning`（升级时保留的上一版二进制）。
- 配置回滚：`data/` 从每日备份解包。

## 大陆网络下的发布下载

实测服务器到 GitHub Release 下载约 10–20 KB/s，9.5 MB 的包需要十几分钟。因此 `deploy.sh` 已加 `--retry/--retry-all-errors/-C -` 断点续传与 25 分钟超时，`vibe-deploy.service` 的 `TimeoutStartSec=1800`。

紧急或首次上线时用离线包（不访问 GitHub）：

```bash
# 本地下载或构建后上传到服务器 /tmp/vibe-rel.tar.gz，然后在服务器上：
VIBE_TARBALL=/tmp/vibe-rel.tar.gz VIBE_TAG=v0.5.1 bash /opt/vibe-learning/deploy.sh
```

## 本地等价的检查

```bash
cd go && go vet ./... && go test ./...
cd web && npm run typecheck && npm run lint && npm test && npm run build
docker compose config     # 校验 compose 文件
bash -n tools/backup-data.sh
```
