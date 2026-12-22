# 部署到小服务器（Docker Compose + Caddy）

目标：1 vCPU / 1 GB 级别的小机器也能跑。Go 二进制常驻内存几十 MB，前端产物是静态文件，模型走外部 API，没有本地推理。

## 0. 需要准备

- 一台能 SSH 的 Linux 服务器（Ubuntu 22.04/24.04 均可），装好 Docker 与 Compose 插件；
- 一个域名，A 记录指向服务器公网 IP（Caddy 会自动申请 HTTPS 证书，80/443 必须可达）；
- 一个模型 API key（OpenAI 兼容接口，默认 opencode-go）；
- 服务器防火墙上只开 22 / 80 / 443。

> 服务器在中国大陆时，域名解析前需要完成 ICP 备案；备案时间不可控，演示阶段可以先用海外或香港机器。

## 1. 放置代码与配置

```bash
git clone https://github.com/eryieryiya/Vibe-Learning.git /opt/vibe-learning
cd /opt/vibe-learning
cp .env.example .env
# 编辑 .env：DOMAIN、VIBE_LEARNING_API_KEY、管理员邮箱与口令、各项额度
mkdir -p data && sudo chown -R 1000:1000 data   # 容器内以 UID 1000 运行，data 必须归它
```

`.env` 与 `data/` 都不要提交（已在 `.gitignore`）。

## 2. 启动

```bash
docker compose up -d --build
docker compose logs -f app        # 看 http://0.0.0.0:8770 是否起来
curl -s https://你的域名/healthz
```

- 首次启动时，若 `.env` 里设置了 `VIBE_LEARNING_ADMIN_EMAIL` 与 `VIBE_LEARNING_ADMIN_PASSWORD`，会自动创建该管理员；已存在则只提升为管理员、不覆盖口令。
- 登录后顶栏出现「管理」，进入 `/admin`。
- **登录后立刻更换口令**：`python tools/admin.py reset-password 你的邮箱`（在本机对 `./data` 操作），然后 `docker compose restart app`；把 `.env` 里的管理员口令删掉。
- 也可以不进 .env，事后手工创建：
  ```bash
  docker compose exec -e VIBE_LEARNING_ADMIN_EMAIL=a@b.c -e VIBE_LEARNING_ADMIN_PASSWORD='***' app /app/vibe-learning -create-admin
  docker compose restart app
  ```

## 3. 额度与防刷（小服务器的成本护栏）

> 额度已改由**管理员在后台「额度」分区**管理（`GET/POST /api/admin/quota`，个人额度走 `POST /api/admin/users {"action":"quota"}`，仅管理员权限）：游客/注册每日次数、每 IP 每日生成数、全站每日上限都可在页面修改并即时生效，修改写入审计。`.env` 里的 `VIBE_LEARNING_*_QUOTA` 等只作为后台尚未设置时的初始值/回退。请求在准入时原子占用 1 次额度并保证处理完；失败或中断会退回。


`.env` 里这几个变量控制成本（0 表示不限制）：

| 变量 | 默认 | 作用 |
|---|---|---|
| `VIBE_LEARNING_GUEST_QUOTA` | 3 | 每个游客账号每天可生成次数 |
| `VIBE_LEARNING_USER_QUOTA` | 20 | 每个注册账号每天可生成次数 |
| `VIBE_LEARNING_GUEST_PER_IP` | 3 | 每个 IP 每天最多新建几个游客 |
| `VIBE_LEARNING_GEN_PER_IP` | 10 | 每个 IP 每天最多触发几次生成 |
| `VIBE_LEARNING_DAILY_CAP` | 0 | 全站每天总生成上限（部署时建议设 200 左右） |

Caddy 在应用前面，应用会从 `X-Forwarded-For` 读真实来源 IP（仅当来自本机回环连接时）。

## 4. 备份与恢复

```bash
# 备份 data/（排除 backups 与 logs），可放进 cron：每天 03:17
17 3 * * * /opt/vibe-learning/tools/backup-data.sh /opt/vibe-learning /root/vibe-backups 14
# 恢复
docker compose down
tar xzf /root/vibe-backups/vibe-data-YYYYMMDD-HHMMSS.tar.gz -C /opt/vibe-learning
docker compose up -d
```

## 5. 升级

```bash
git pull
docker compose up -d --build
```

数据都在 `./data` 卷里，升级不会动它。

## 6. 观察与排错

- `docker compose logs -f app caddy`；应用日志也会写在 `data/logs/`（本机运行时的 daemon 日志）。
- 管理后台 → 概览看今日生成、账号数、举报数；用量 14 天；审计记录管理操作。
- 常见问题：
  - 打不开 HTTPS：检查域名解析、安全组 80/443、`docker compose logs caddy`；
  - 生成全部报「模型没给出可用结果」：检查 `VIBE_LEARNING_API_KEY` 与 `VIBE_LEARNING_BASE_URL`；
  - 429：看是账号额度、IP 限制还是全站上限，调 `.env` 后 `docker compose up -d`（env 变更会重建容器）。

## 7. 安全清单

- [ ] 管理员口令已更换，`.env` 中不再保留明文管理员口令
- [ ] `.env`、`data/` 没有被提交
- [ ] 防火墙只开 22/80/443，SSH 仅密钥
- [ ] `VIBE_LEARNING_DAILY_CAP` 已设置
- [ ] 备份脚本已跑过一次，并验证能解压
- [ ] 管理员账号不写进 README / 公开页面
