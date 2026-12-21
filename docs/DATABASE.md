# 数据库设计（SQLite）

## 为什么是 SQLite

单机小服务器（1.6 GB 内存）上不需要额外进程；`modernc.org/sqlite` 是纯 Go 驱动，交叉编译不需要 CGO，二进制可静态部署。写少读多，WAL + `busy_timeout(5000)` 足够。

## 两类存储，各司其职

| 存储 | 内容 | 理由 |
|---|---|---|
| SQLite `data/vibe.db` | 账号、会话、每日额度、IP 限流、管理员审计、行为事件 | 需要约束（唯一邮箱、会话外键）、事务、按天/类型聚合查询 |
| 文件（JSON / Markdown，原子写 + 手改历史 `edits`） | 话题正文、概念、课程、笔记、设置 | 一篇话题一个文件，导出/搬移/人工修复方便；`data/u/<uid>/` 天然隔离账号 |

## Schema（当前版本 2）

```sql
-- v1
CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, uid TEXT NOT NULL, kind TEXT NOT NULL,
  topic_id TEXT NOT NULL DEFAULT '', meta TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL);
CREATE INDEX idx_events_day ON events(day);
CREATE INDEX idx_events_kind_day ON events(kind, day);
CREATE INDEX idx_events_uid_day ON events(uid, day);

-- v2：业务库
CREATE TABLE users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL DEFAULT '', guest INTEGER NOT NULL DEFAULT 0,
  admin INTEGER NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0,
  created_at REAL NOT NULL DEFAULT 0, salt TEXT NOT NULL DEFAULT '', hash TEXT NOT NULL DEFAULT '');
CREATE UNIQUE INDEX idx_users_email ON users(email) WHERE email <> '';
CREATE TABLE sessions (
  sid TEXT PRIMARY KEY, uid TEXT NOT NULL, expires REAL NOT NULL,
  FOREIGN KEY(uid) REFERENCES users(id) ON DELETE CASCADE);
CREATE INDEX idx_sessions_uid ON sessions(uid);
CREATE TABLE usage (day TEXT NOT NULL, uid TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day, uid));
CREATE TABLE ip_usage (day TEXT NOT NULL, ip TEXT NOT NULL, guests INTEGER NOT NULL DEFAULT 0, gens INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(day, ip));
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL, admin TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL DEFAULT '', target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '');
CREATE INDEX idx_audit_at ON audit(at DESC);
```

## 迁移与运行参数

- 连接串：`file:...?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)`，`SetMaxOpenConns(1)`。
- 迁移：`schema_migrations` 记录版本，`migrate()` 在事务里逐个执行缺失版本（当前 `SchemaVersion = 2`）。
- 旧数据导入：`db.importLegacy(root)` 在 `users` 表为空时一次性读取旧的 `users.json`、`sessions.json`、`usage.json`、`ipusage.json`、`admin-audit.jsonl` 写入表，孤立的会话（用户不存在）按外键丢弃；成功后旧文件改名为 `*.migrated` 保留。
- 事件写入：`api.Routes()` 用 `statusRecorder` 只记 `POST` 且状态 `< 400` 的白名单路径（`events.go`）。
- 账号读写：`authStore` / `usageStore` / `ipStore` 内存态 + 事务写回（`saveLocked` 先清后插，账号量小，简单可靠）；`tools/admin.py` 直接写 SQLite。
- 运维：`tools/backup-data.sh` 打包整个 `data/`（含 `vibe.db` 与 WAL 文件）；恢复时停服务解包再启动。

## 查询示例

```sql
-- 今天各用户用了多少
SELECT uid, n FROM usage WHERE day = date('now') ORDER BY n DESC;
-- 各行为类型占比
SELECT kind, COUNT(*) c FROM events GROUP BY kind ORDER BY c DESC;
-- 最近 20 条管理操作
SELECT at, admin, action, target, detail FROM audit ORDER BY id DESC LIMIT 20;
```

后台接口：`GET /api/admin/db`（管理员）返回库大小、SQLite 版本、schema 版本、`counts`（events/users/sessions/usage/ip_usage/audit 行数）、事件按类型/按天、最近事件时间；后台概览「事件库（SQLite）」卡片展示这些数据。

## 测试

- `go test ./internal/db`：迁移幂等、事件聚合、旧 JSON 导入（含外键丢弃孤立会话、文件改名后不重复导入）、nil 安全。
- `go test ./internal/api`：IP 限流、PBKDF2、agent 循环等。
