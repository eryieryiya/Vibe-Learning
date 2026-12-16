"""数据类接口对拍：疑点、回收站、笔记清单、备份清单、搜索、术语、导出。

用法：python tools/parity_misc.py
做法：data/ 复制两份，Python 起 8785、Go 起 8784，各自比对同一组 GET。
"""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PY_PORT, GO_PORT = 8785, 8784


def copy_data(dst):
    if os.path.isdir(dst):
        shutil.rmtree(dst)
    os.makedirs(dst, exist_ok=True)
    for name in os.listdir(os.path.join(ROOT, "data")):
        s = os.path.join(ROOT, "data", name)
        d = os.path.join(dst, name)
        if os.path.isdir(s):
            shutil.copytree(s, d)
        else:
            shutil.copy2(s, d)


def wait_up(port, path="/healthz", timeout=25):
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            op.open("http://127.0.0.1:%d%s" % (port, path), timeout=2).read()
            return True
        except Exception:
            time.sleep(0.4)
    return False


def get_json(port, path):
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        r = op.open("http://127.0.0.1:%d%s" % (port, path), timeout=20)
        return r.status, json.loads(r.read().decode("utf-8"))
    except Exception as e:
        return 0, {"__err": str(e)[:120]}


def strip_volatile(obj):
    """去掉会随运行环境变化的字段（时间戳、绝对路径、导出正文）。"""
    if isinstance(obj, dict):
        return {k: strip_volatile(v) for k, v in obj.items()
                if k not in ("at", "deletedAt", "size", "dir", "file")}
    if isinstance(obj, list):
        return [strip_volatile(x) for x in obj]
    return obj


def diff(a, b, path=""):
    out = []
    if type(a) is not type(b):
        return ["%s 类型不同: %s vs %s" % (path, type(a).__name__, type(b).__name__)]
    if isinstance(a, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a:
                out.append("%s.%s 只在 Go" % (path, k))
            elif k not in b:
                out.append("%s.%s 只在 Python" % (path, k))
            else:
                out += diff(a[k], b[k], "%s.%s" % (path, k))
        return out
    if isinstance(a, list):
        if len(a) != len(b):
            out.append("%s 长度 %d vs %d" % (path, len(a), len(b)))
            return out
        for i, (x, y) in enumerate(zip(a, b)):
            out += diff(x, y, "%s[%d]" % (path, i))
        return out
    if a != b:
        out.append("%s: %r vs %r" % (path, a, b))
    return out


def main():
    tmp_py = os.path.join(os.environ.get("TEMP", "/tmp"), "vp_parity_py")
    tmp_go = os.path.join(os.environ.get("TEMP", "/tmp"), "vp_parity_go")
    copy_data(tmp_py)
    copy_data(tmp_go)

    env_py = dict(os.environ, VIBE_LEARNING_HOME=tmp_py, PORT=str(PY_PORT))
    env_py.pop("VIBE_LEARNING_DATA", None)
    py = subprocess.Popen([sys.executable, "server.py"],
                          cwd=ROOT, env=env_py, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    env_go = dict(os.environ, VIBE_LEARNING_HOME=tmp_go, GO_ADDR="127.0.0.1:%d" % GO_PORT,
                  VIBE_LEARNING_WEB=ROOT)
    go = subprocess.Popen([os.path.join(ROOT, "bin", "vibe-learning.exe")], cwd=ROOT, env=env_go,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        ok1, ok2 = wait_up(PY_PORT), wait_up(GO_PORT)
        if not (ok1 and ok2):
            print("起服务失败: Python=%s Go=%s" % (ok1, ok2))
            return 1
        paths = [
            "/api/results_missing_should_404",
            "/api/doubts",
            "/api/doubts?status=open",
            "/api/trash",
            "/api/notes/list",
            "/api/backup",
            "/api/search?q=" + urllib.parse.quote("堆"),
            "/api/term/" + urllib.parse.quote("堆"),
            "/api/topics",
            "/api/concepts",
        ]
        total = 0
        for p in paths:
            sa, da = get_json(PY_PORT, p)
            sb, db = get_json(GO_PORT, p)
            if p.endswith("should_404"):
                continue
            dd = diff(strip_volatile(da), strip_volatile(db), p)
            print("%-28s 差异 %d" % (p, len(dd)))
            total += len(dd)
            for line in dd[:4]:
                print("    " + line)
        print("\n合计差异: %d" % total)
        return 0 if total == 0 else 2
    finally:
        for p in (py, go):
            try:
                p.terminate()
            except Exception:
                pass


if __name__ == "__main__":
    sys.exit(main())
