#!/usr/bin/env python3
"""管理员账号维护：创建/提升管理员、重设口令、列出账号。

用法（在项目根目录）：
  python tools/admin.py create            # 交互输入邮箱与口令（口令不回显）
  python tools/admin.py list
  python tools/admin.py reset-password admin@example.com

口令也可以走环境变量，避免交互：
  VIBE_LEARNING_ADMIN_EMAIL=a@b.c VIBE_LEARNING_ADMIN_PASSWORD='***' python tools/admin.py create

直接改 data/users.json / data/sessions.json（与 Go 端 authStore 的格式一致）；
Go 服务侧有内存缓存，改完请重启服务（python daemon.py --stop && python daemon.py）。
"""
import getpass
import hashlib
import json
import os
import re
import secrets
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.environ.get("VIBE_LEARNING_HOME") or os.environ.get("VIBE_PI_HOME") or os.path.join(ROOT, "data")
USERS = os.path.join(DATA, "users.json")
SESSIONS = os.path.join(DATA, "sessions.json")
ITER = 120000


def hash_password(password: str, salt: str) -> str:
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), ITER, 32)
    return "pbkdf2$%d$%s" % (ITER, dk.hex())


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def save_json(path, obj, private=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    if private:
        try:
            os.chmod(tmp, 0o600)
        except Exception:
            pass
    os.replace(tmp, path)


def valid_email(e: str) -> bool:
    return bool(re.fullmatch(r"[^\s@]+@[^\s@]+\.[^@\s]+", e)) and len(e) <= 120


def ask_credentials(email=None, password=None):
    email = (email or os.environ.get("VIBE_LEARNING_ADMIN_EMAIL") or "").strip().lower()
    if not email:
        email = input("管理员邮箱: ").strip().lower()
    if not valid_email(email):
        raise SystemExit("邮箱格式不对")
    password = password or os.environ.get("VIBE_LEARNING_ADMIN_PASSWORD")
    if not password:
        p1 = getpass.getpass("管理员口令（至少 8 位，不回显）: ")
        p2 = getpass.getpass("再输一次: ")
        if p1 != p2:
            raise SystemExit("两次口令不一致")
        password = p1
    if len(password) < 8 or len(password) > 72:
        raise SystemExit("管理员口令需要 8–72 位")
    return email, password


def upsert_admin(email, password, reset=True):
    d = load_json(USERS, {"users": {}, "emails": {}})
    users = d.setdefault("users", {})
    emails = d.setdefault("emails", {})
    now = time.time()
    if email in emails and emails[email] in users:
        uid = emails[email]
        u = users[uid]
        u["admin"] = True
        u["disabled"] = False
        u.pop("guest", None)
        u["guest"] = False
        created = False
    else:
        uid = "u" + secrets.token_hex(6)
        salt = secrets.token_hex(12)
        u = {"id": uid, "email": email, "salt": salt, "hash": hash_password(password, salt),
             "guest": False, "admin": True, "disabled": False, "createdAt": now}
        users[uid] = u
        emails[email] = uid
        created = True
    if reset or "hash" not in u:
        salt = secrets.token_hex(12)
        u["salt"] = salt
        u["hash"] = hash_password(password, salt)
        ss = load_json(SESSIONS, {})
        if isinstance(ss, dict):
            changed = False
            for sid in [k for k, v in ss.items() if isinstance(v, dict) and v.get("uid") == uid]:
                del ss[sid]
                changed = True
            if changed:
                save_json(SESSIONS, ss, private=True)
    save_json(USERS, d, private=True)
    return {"ok": True, "id": uid, "email": email, "admin": True, "created": created, "passwordReset": True}


def cmd_create(args):
    email = args[0] if args else None
    password = None
    if email is None:
        pass
    email, password = ask_credentials(email, None)
    res = upsert_admin(email, password, reset=True)
    print(json.dumps(res, ensure_ascii=False))


def cmd_reset(args):
    if not args:
        raise SystemExit("用法：python tools/admin.py reset-password <邮箱>")
    email, password = ask_credentials(args[0], None)
    print(json.dumps(upsert_admin(email, password, reset=True), ensure_ascii=False))


def cmd_list(_args):
    d = load_json(USERS, {"users": {}, "emails": {}})
    for uid, u in sorted(d.get("users", {}).items(), key=lambda kv: kv[1].get("createdAt", 0), reverse=True):
        flags = []
        if u.get("guest"):
            flags.append("游客")
        if u.get("admin"):
            flags.append("管理员")
        if u.get("disabled"):
            flags.append("停用")
        print("%-14s %-28s %s" % (uid, u.get("email") or "-", ",".join(flags) or "用户"))
    print("共 %d 个账号；数据目录 %s" % (len(d.get("users", {})), DATA))


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("create", "list", "reset-password"):
        print(__doc__)
        sys.exit(1)
    cmd = sys.argv[1]
    args = sys.argv[2:]
    {"create": cmd_create, "reset-password": cmd_reset, "list": cmd_list}[cmd](args)


if __name__ == "__main__":
    main()
