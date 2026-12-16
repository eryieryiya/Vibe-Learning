"""第二轮对拍：写接口与模板类（不依赖模型输出的那些分支）。

用法：python tools/parity_round2.py
做法：data/ 复制两份，Python 起 8786、Go 起 8787；同一串写请求依次打过去，比返回与落盘。
模型类接口只比字段集合（文本不可复现），规则分支（空答案评分）全字段比。
"""
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PY_PORT, GO_PORT = 8786, 8787
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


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


def wait_up(port, timeout=30):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            OPENER.open("http://127.0.0.1:%d/healthz" % port, timeout=2).read()
            return True
        except Exception:
            time.sleep(0.4)
    return False


def call(port, path, body=None, method=None, raw=False):
    url = "http://127.0.0.1:%d%s" % (port, path)
    if body is None and method in (None, "GET"):
        req = urllib.request.Request(url)
    else:
        data = json.dumps(body or {}).encode("utf-8")
        req = urllib.request.Request(url, data=data, method=method or "POST",
                                     headers={"Content-Type": "application/json"})
    try:
        r = OPENER.open(req, timeout=200)
        txt = r.read().decode("utf-8")
        return r.status, (txt if raw else json.loads(txt))
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode("utf-8"))
        except Exception:
            return e.code, {"__http": e.code}
    except Exception as e:
        return 0, {"__err": str(e)[:120]}


def strip(obj, keys=("at", "updatedAt", "createdAt", "elapsed", "file", "dir", "expandedAt", "deletedAt",
                     "trash", "editedAt")):
    if isinstance(obj, dict):
        return {k: strip(v, keys) for k, v in obj.items() if k not in keys}
    if isinstance(obj, list):
        return [strip(x, keys) for x in obj]
    return obj


def diff(a, b, path=""):
    out = []
    if isinstance(a, bool) != isinstance(b, bool):
        return ["%s 布尔不一致" % path]
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a:
                out.append("%s.%s 只在 Go" % (path, k))
            elif k not in b:
                out.append("%s.%s 只在 Python" % (path, k))
            else:
                out += diff(a[k], b[k], "%s.%s" % (path, k))
        return out
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return ["%s 长度 py=%d go=%d" % (path, len(a), len(b))]
        for i, (x, y) in enumerate(zip(a, b)):
            out += diff(x, y, "%s[%d]" % (path, i))
        return out
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool):
        if abs(float(a) - float(b)) > 1e-6:
            out.append("%s 值 %s != %s" % (path, a, b))
        return out
    if a != b:
        out.append("%s 值 %r != %r" % (path, a, b))
    return out


def main():
    tmp_py = os.path.join(os.environ.get("TEMP", "/tmp"), "vp_p2_py")
    tmp_go = os.path.join(os.environ.get("TEMP", "/tmp"), "vp_p2_go")
    copy_data(tmp_py)
    copy_data(tmp_go)
    env_py = dict(os.environ, VIBE_LEARNING_HOME=tmp_py, PORT=str(PY_PORT))
    py = subprocess.Popen([sys.executable, "server.py"], cwd=ROOT, env=env_py,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    env_go = dict(os.environ, VIBE_LEARNING_HOME=tmp_go, GO_ADDR="127.0.0.1:%d" % GO_PORT, VIBE_LEARNING_WEB=ROOT)
    go = subprocess.Popen([os.path.join(ROOT, "bin", "vibe-learning.exe")], cwd=ROOT, env=env_go,
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    total = 0
    try:
        if not (wait_up(PY_PORT) and wait_up(GO_PORT)):
            print("起服务失败")
            return 1

        def cmp_get(path, raw=False, label=None):
            nonlocal total
            sa, da = call(PY_PORT, path, raw=raw)
            sb, db = call(GO_PORT, path, raw=raw)
            if raw:
                d = [] if da == db else ["正文不同（长度 %d vs %d）" % (len(da), len(db))]
                if da != db:
                    for i, (x, y) in enumerate(zip(da.split("\n"), db.split("\n"))):
                        if x != y:
                            d.append("  首处差异 第%d行:\n   py=%r\n   go=%r" % (i + 1, x[:110], y[:110]))
                            break
            else:
                d = diff(strip(da), strip(db), path)
            print("%-34s 差异 %d" % (label or path, len(d)))
            for x in d[:6]:
                print("   ", x)
            total += len(d)

        def cmp_post(path, body, label=None, keys_only=False):
            nonlocal total
            sa, da = call(PY_PORT, path, body)
            sb, db = call(GO_PORT, path, body)
            if keys_only:
                d = diff(sorted(da.keys()) if isinstance(da, dict) else da,
                         sorted(db.keys()) if isinstance(db, dict) else db, path)
            else:
                d = diff(strip(da), strip(db), path)
            print("%-34s 差异 %d" % (label or ("POST " + path), len(d)))
            for x in d[:6]:
                print("   ", x)
            total += len(d)
            return da

        topics = call(PY_PORT, "/api/topics")[1]["topics"]
        tid = topics[0]["id"]
        tids = [t["id"] for t in topics]

        # 1) 只读类
        cmp_get("/api/plan")
        cmp_get("/api/quality/" + tid)
        cmp_get("/api/note/" + tid, raw=True, label="/api/note/{tid} (md 正文)")
        cmp_get("/api/notes/index", raw=True, label="/api/notes/index (md 正文)")

        # 2) 标题与标签
        cmp_post("/api/topic/meta", {"id": tid, "title": "改过的标题", "tags": "算法，排序 堆"})
        cmp_post("/api/tags", {"id": tid, "tags": ["a" * 20, "b", "", "c", "d", "e", "f", "g", "h", "i"]})
        cmp_post("/api/topic/meta", {"id": tid, "tags": ["一", "二", "三", "四", "五", "六", "七", "八"]})

        # 3) 手改与回滚
        cmp_post("/api/edit", {"id": tid, "index": 0, "detail": "手改后的第一页正文"})
        cmp_get("/api/edits/" + tid)
        cmp_post("/api/rollback", {"id": tid, "index": 0})
        cmp_post("/api/edit", {"id": tid, "index": 99, "detail": "越界"})

        # 4) 疑点
        da_, db_ = None, None
        sa, da = call(PY_PORT, "/api/doubt", {"topicId": tid, "text": "这条是测试疑点", "source": "user", "page": 1})
        sb, db = call(GO_PORT, "/api/doubt", {"topicId": tid, "text": "这条是测试疑点", "source": "user", "page": 1})
        d = diff(strip({k: v for k, v in da.items() if k != "doubt"}),
                 strip({k: v for k, v in db.items() if k != "doubt"}), "/api/doubt")
        d += diff(sorted(strip(da).get("doubt", {}).keys()), sorted(strip(db).get("doubt", {}).keys()),
                  "/api/doubt.doubt")
        print("%-34s 差异 %d" % ("POST /api/doubt (忽略随机 id)", len(d)))
        for x in d[:6]:
            print("   ", x)
        total += len(d)
        cmp_post("/api/doubt", {"topicId": tid, "text": "这条是测试疑点", "source": "user", "page": 1},
                 label="/api/doubt (重复去重)")
        cmp_post("/api/doubt/update", {"topicId": tid, "doubtId": "dxxxx", "status": "resolved",
                                       "resolution": "有结论"})
        sa, da = call(PY_PORT, "/api/doubts")
        sb, db = call(GO_PORT, "/api/doubts")
        for lst in (da.get("doubts") or [], db.get("doubts") or []):
            for it in lst:
                if isinstance(it, dict):
                    it["id"] = "<doubt-id>"
        d = diff(strip(da), strip(db), "/api/doubts")
        print("%-34s 差异 %d" % ("/api/doubts (忽略随机 id)", len(d)))
        for x in d[:6]:
            print("   ", x)
        total += len(d)

        # 5) 删除与恢复
        cmp_post("/api/delete", {"id": tids[-1]})
        cmp_get("/api/trash")
        cmp_post("/api/restore", {"id": tids[-1]})
        cmp_post("/api/delete", {"id": "不存在"})

        # 6) 笔记导出与单篇导出
        cmp_post("/api/notes/export", {})
        cmp_get("/api/notes/list")
        cmp_get("/api/note/" + tid + ".md", raw=True, label="/api/note/{tid}.md (带后缀)")

        # 7) 自动评分的规则分支：空答案
        cmp_post("/api/review", {"id": tid, "qIndex": 0, "answer": ""})
        cmp_post("/api/review", {"id": tid, "qIndex": 99, "answer": ""})
        cmp_post("/api/review", {"id": tid, "qIndex": 0, "selfScore": 3})
        cmp_post("/api/review", {"id": tid, "qIndex": 0, "selfScore": 9})

        # 8) 课程绑定与解绑
        courses = call(PY_PORT, "/api/courses")[1]["courses"]
        if courses:
            cid = courses[0]["id"]
            c = call(PY_PORT, "/api/course/" + cid)[1]["course"]
            nid = c["nodes"][0]["id"]
            cmp_post("/api/course/link", {"courseId": cid, "nodeId": nid, "topicId": tids[-1]})
            cmp_post("/api/unlink", {"topicId": tids[-1]})
            cmp_post("/api/course/link", {"courseId": cid, "nodeId": "nope", "topicId": tids[-1]})

        # 9) 周报
        sa, da = call(PY_PORT, "/api/report")
        sb, db = call(GO_PORT, "/api/report")
        d = diff(strip(da), strip(db), "/api/report")
        print("%-34s 差异 %d" % ("/api/report", len(d)))
        for x in d[:10]:
            print("   ", x)
        total += len(d)

        # 10) 备份创建与恢复
        sa, da = call(PY_PORT, "/api/backup", {})
        sb, db = call(GO_PORT, "/api/backup", {})
        d = diff({"ok": da.get("ok")}, {"ok": db.get("ok")}, "/api/backup")
        print("%-34s 差异 %d" % ("POST /api/backup (创建)", len(d)))
        total += len(d)
        cmp_post("/api/backup", {"action": "restore", "name": da.get("name", "")})
        cmp_post("/api/backup", {"action": "restore", "name": "../evil.zip"})

        # 11) 模型类只比字段集合
        # 这些要等模型，放在最后
        for path, body in (("/api/clarify", {"question": "什么是堆"}),
                           ("/api/expand", {"id": tid}),
                           ("/api/doubt/auto", {"topicId": tid, "limit": 1})):
            cmp_post(path, body, label="POST " + path + " (字段集合)", keys_only=True)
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
