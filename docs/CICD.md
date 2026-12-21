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
- 产物：`vibe-learning-<tag>-linux-amd64.tar.gz`（含二进制、`web/dist`、`seed/`、`tools/admin.py`、`tools/backup-data.sh`、`DEPLOY.md`、`Caddyfile`、`.env.example`）与 `.sha256`。
- 镜像：`ghcr.io/eryieryiya/vibe-learning:<tag>` 与 `:latest`（Dockerfile 多阶段：node 构建前端 → Go 构建二进制 → alpine 运行时，UID 1000、healthcheck）。
- 发布说明由 GitHub 自动生成。

发版步骤：

```bash
git tag v0.5.0
git push origin v0.5.0
# 等 Actions release 完成，再确认服务器是否已自动更新：
ssh <服务器别名> 'cat /opt/vibe-learning/VERSION; systemctl status vibe-deploy.timer --no-pager | head -5'
```

## 服务器端 CD（拉取式）

- 脚本：`/opt/vibe-learning/deploy.sh`（systemd 单元 `vibe-deploy.service` 调用）。
- 定时器：`vibe-deploy.timer`，开机 3 分钟后首次、之后每 5 分钟检查一次 `releases/latest`。
- 流程：tag 与 `/opt/vibe-learning/VERSION` 相同 → 直接退出；否则下载 tar.gz → `sha256sum -c` → 解包 → 停服务 → 备份旧二进制为 `vibe-learning.prev` → 替换二进制、`web/dist`、`seed`、`tools` → 启动 → `curl /healthz` 验证 → 成功写 `VERSION`；健康检查失败自动回滚旧二进制并退出非零（`journalctl -u vibe-deploy` 可查）。
- 数据目录 `data/` 与 `.env` 不在发布包内，升级不触碰。
- 立即触发一次：`ssh <服务器别名> 'systemctl start vibe-deploy.service && journalctl -u vibe-deploy -n 20 --no-pager'`。
- 关闭自动更新（改回手动）：`systemctl disable --now vibe-deploy.timer`，之后手动 `systemctl start vibe-deploy.service` 或按 `docs/DEPLOY.md` 上传。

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
