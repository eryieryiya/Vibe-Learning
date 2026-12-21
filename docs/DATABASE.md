# 数据库设计（SQLite）

## 为什么是 SQLite

单机小服务器（1.6 GB 内存）上不需要额外进程；`modernc.org/sqlite` 是纯 Go 驱动，交叉编译不需要 CGO，二进制可静态部署。写少读多，WAL 足够。

## 两类存储，各司其职

| 存储 | 内容 | 理由 |
|---|---|---|
| 文件（JSON / Markdown，原子写 + 手改历史 `edits`） | 话题正文、概念、课程、笔记、设置、账号与会话 | 一篇话题一个文件，导出/搬移/人工修复方便；`data/u/<uid>/` 天然隔离账号 |
| SQLite `data/vibe.db` | 行为事件 `events`、迁移记录 `schema_migrations` | 追加写、按天/类型/用户聚合，后台看板与运维排查用 SQL 一条查完 |

## Schema（版本 1）

```sql
CREATE TABLE schema_migrations (
  version    INTEGER PRIMARY KEY,
  applied_at INTEGER NOT NULL
);
CREATE TABLE events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  day        TEXT    NOT NULL,            -- 'YYYY-MM-DD'（本地时区）
  uid        TEXT    NOT NULL,            -- 账号/游客 uid；本地模式为 'local'
  kind       TEXT    NOT NULL,            -- ask / checkpoint / rebuild / lecture / reteach / review / import / course / clarify / agent
  topic_id   TEXT    NOT NULL DEFAULT '',
  meta       TEXT    NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_events_day      ON events(day);
CREATE INDEX idx_events_kind_day ON events(kind, day);
CREATE INDEX idx_events_uid_day  ON events(uid, day);
```

## 迁移与运行参数

- 连接串：`file:...?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)`，`SetMaxOpenConns(1)` 避免 SQLite 写竞争。
- 迁移：`schema_migrations` 记录已执行版本，`migrate()` 在事务里执行缺失版本；当前 `SchemaVersion = 1`。
- 事件写入：`api.Routes()` 统一包裹 `statusRecorder`，只记 `POST` 且状态 `< 400` 的白名单路径（`events.go` 的 `eventKinds`），不记正文与口令。
- 打开失败不阻塞服务：`srv.DB` 为 nil 时 `AddEvent` 无动作，`Summary()` 返回 `enabled:false`。

## 查询示例

```sql
-- 近 14 天每天的事件数
SELECT day, COUNT(*) FROM events WHERE day >= date('now','-14 day') GROUP BY day ORDER BY day;
-- 各行为类型占比
SELECT kind, COUNT(*) c FROM events GROUP BY kind ORDER BY c DESC;
-- 某个用户今天做了什么
SELECT kind, COUNT(*) FROM events WHERE uid = ? AND day = date('now') GROUP BY kind;
```

后台接口 `GET /api/admin/db`（管理员）返回：库文件大小、SQLite 版本、schema 版本、总事件数/今日数、按类型、按天、最近事件时间。

## 备份与恢复

`tools/backup-data.sh` 打包整个 `data/`（排除 `data/backups`、`data/logs`），包含 `vibe.db` 与 WAL 文件。恢复时停服务、解包、启动；SQLite 会在启动时回放 WAL。建议同时 `sqlite3 data/vibe.db ".backup"` 做逻辑备份（文档化步骤，未写进脚本）。

## 测试

`go test ./internal/db`：打开/迁移幂等/追加/重开保留/空 kind 跳过/nil 安全。
