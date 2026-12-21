"""管理员账号维护：创建/提升管理员、重设口令、列出账号。

账号与会话保存在 data/vibe.db（SQLite 的 users / sessions 表）。
用法：
  python tools/admin.py create [email]
  python tools/admin.py reset-password <email>
  python tools/admin.py list

口令可以走环境变量，避免交互：VIBE_LEARNING_ADMIN_PASSWORD=... python tools/admin.py reset-password <email>
改完口令后需要重启服务（内存里的账号缓存才会重新加载）。
数据目录：VIBE_LEARNING_HOME 或默认仓库 data/。
"""
import getpass
import hashlib
import json
import os
import secrets
import sqlite3
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.environ.get("VIBE_LEARNING_HOME") or os.environ.get("VIBE_PI_HOME") or os.path.join(ROOT, "data")
DB = os.path.join(DATA, "vibe.db")
ITER = 120000


def hash_password(password: str, salt: str) -> str:
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), ITER, 32)
    return "pbkdf2$%d$%s" % (ITER, dk.hex())


def connect():
    if not os.path.exists(DB):
        raise SystemExit("未找到数据库 %s；先启动一次 Vibe-Learning 以创建并迁移数据。" % DB)
    conn = sqlite3.connect(DB, timeout=5)
    conn.execute("PRAGMA busy_timeout=5000")
    return conn


def valid_email(e: str) -> bool:
    if "@" not in e or " " in e or e.startswith("@") or e.endswith("@"):
        return False
    left, _, right = e.partition("@")
    return bool(left) and "." in right and not right.startswith(".")


def ask_credentials(email=None, password=None):
    email = (email or os.environ.get("VIBE_LEARNING_ADMIN_EMAIL") or "").strip().lower()
    while not email:
        email = input("管理员邮箱: ").strip().lower()
        if not valid_email(email):
            print("邮箱格式不对")
            email = ""
    password = password or os.environ.get("VIBE_LEARNING_ADMIN_PASSWORD")
    if not password:
        p1 = getpass.getpass("管理员口令（至少 8 位，不回显）: ")
        p2 = getpass.getpass("再输一次: ")
        if p1 != p2:
            raise SystemExit("两次口令不一致")
        password = p1
    if len(password) < 8:
        raise SystemExit("口令至少 8 位")
    return email, password


def upsert_admin(email: str, password: str, reset: bool = True) -> dict:
    email = email.strip().lower()
    if not valid_email(email):
        raise SystemExit("邮箱格式不对")
    if len(password) < 8 or len(password) > 72:
        raise SystemExit("口令需要 8–72 位")
    conn = connect()
    try:
        row = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
        if row:
            uid = row[0]
            conn.execute("UPDATE users SET admin = 1, disabled = 0, guest = 0 WHERE id = ?", (uid,))
            created = False
            if reset:
                salt = secrets.token_hex(12)
                conn.execute("UPDATE users SET salt = ?, hash = ? WHERE id = ?", (salt, hash_password(password, salt), uid))
                conn.execute("DELETE FROM sessions WHERE uid = ?", (uid,))
        else:
            uid = "u" + secrets.token_hex(6)
            salt = secrets.token_hex(12)
            conn.execute(
                "INSERT INTO users(id, email, guest, admin, disabled, created_at, salt, hash) VALUES(?,?,?,?,?,?,?,?)",
                (uid, email, 0, 1, 0, time.time(), salt, hash_password(password, salt)),
            )
            created = True
        conn.commit()
    finally:
        conn.close()
    return {"ok": True, "id": uid, "email": email, "admin": True, "created": created, "passwordReset": True}


def cmd_create(args):
    email, password = ask_credentials(args[0] if args else None, None)
    print(json.dumps(upsert_admin(email, password, reset=True), ensure_ascii=False))


def cmd_reset(args):
    if not args:
        raise SystemExit("用法：python tools/admin.py reset-password <邮箱>")
    email, password = ask_credentials(args[0], None)
    print(json.dumps(upsert_admin(email, password, reset=True), ensure_ascii=False))


def cmd_list(_args):
    conn = connect()
    try:
        rows = conn.execute("SELECT id, email, guest, admin, disabled FROM users ORDER BY created_at DESC").fetchall()
    finally:
        conn.close()
    for uid, email, guest, admin, disabled in rows:
        flags = []
        if guest:
            flags.append("游客")
        if admin:
            flags.append("管理员")
        if disabled:
            flags.append("停用")
        print("%-14s %-28s %s" % (uid, email or "-", ",".join(flags) or "用户"))
    print("共 %d 个账号；数据目录 %s" % (len(rows), DATA))


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("create", "list", "reset-password"):
        print(__doc__)
        sys.exit(1)
    cmd = sys.argv[1]
    args = sys.argv[2:]
    {"create": cmd_create, "reset-password": cmd_reset, "list": cmd_list}[cmd](args)


if __name__ == "__main__":
    main()
