#!/usr/bin/env python3
"""复习排期的双栈对拍：同一份数据复制两份，同样三次评分，比结果。

Python 侧直接调 handle_review（不启服务），Go 侧起在 8782 走 HTTP。
比较：返回字段 + 落盘后的 intervalDays / round / policy / fsrs / pendingRound。
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def post(url, body):
    req = urllib.request.Request(url, data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    with OPENER.open(req, timeout=30) as r:
        return json.loads(r.read())


def pick_topic(data_dir):
    tdir = os.path.join(data_dir, "topics")
    for fn in sorted(os.listdir(tdir), reverse=True):
        if not fn.endswith(".json"):
            continue
        rec = json.load(open(os.path.join(tdir, fn), encoding="utf-8"))
        if (rec.get("spec") or {}).get("quiz"):
            return rec["id"], rec
    return None, None


PY_SCRIPT = r'''
import json, sys
import server as S
tid = sys.argv[1]
n = len((S.load_topic(tid).get("spec") or {}).get("quiz") or [])
pattern = [3, 3, 1, 2, 3, 2]
STEPS = [(i, pattern[i % len(pattern)]) for i in range(n)]
out = []
for qi, sc in STEPS:
    code, res = S.handle_review({"id": tid, "qIndex": qi, "selfScore": sc})
    out.append({"code": code, "res": res})
rec = S.load_topic(tid)
print(json.dumps({"steps": out, "snap": {
    "intervalDays": rec.get("intervalDays"), "round": rec.get("round"),
    "policy": rec.get("policy"), "fsrs": rec.get("fsrs"),
    "pendingRound": rec.get("pendingRound")}}, ensure_ascii=False))
'''


def main():
    base = tempfile.mkdtemp(prefix="vp-parity-")
    py_dir, go_dir = os.path.join(base, "py"), os.path.join(base, "go")
    shutil.copytree(os.path.join(ROOT, "data"), py_dir)
    shutil.copytree(os.path.join(ROOT, "data"), go_dir)
    tid, rec0 = pick_topic(py_dir)
    n = len(((rec0 or {}).get("spec") or {}).get("quiz") or [])
    pattern = [3, 3, 1, 2, 3, 2]
    STEPS = [(i, pattern[i % len(pattern)]) for i in range(n)]
    if not tid:
        print("没有带自测题的话题，跳过")
        return 0

    env = dict(os.environ, VIBE_LEARNING_HOME=py_dir)
    p = subprocess.run([sys.executable, "-c", PY_SCRIPT, tid], cwd=ROOT, env=env,
                       capture_output=True, text=True, encoding="utf-8", timeout=120)
    if p.returncode != 0:
        print("Python 侧失败:", p.stderr[-300:])
        return 1
    py_out = json.loads(p.stdout.strip().splitlines()[-1])

    go_env = dict(os.environ, VIBE_LEARNING_HOME=go_dir, GO_ADDR="127.0.0.1:8782")
    proc = subprocess.Popen([os.path.join(ROOT, "bin", "vibe-learning.exe")], env=go_env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(20):
            try:
                OPENER.open("http://127.0.0.1:8782/healthz", timeout=2).read()
                break
            except Exception:
                time.sleep(0.5)
        go_steps = []
        for qi, sc in STEPS:
            go_steps.append(post("http://127.0.0.1:8782/api/review",
                                 {"id": tid, "qIndex": qi, "selfScore": sc}))
        with OPENER.open("http://127.0.0.1:8782/api/topic/" + tid, timeout=10) as r:
            rec = json.loads(r.read())
        go_snap = {"intervalDays": rec.get("intervalDays"), "round": rec.get("round"),
                   "policy": rec.get("policy"), "fsrs": rec.get("fsrs"),
                   "pendingRound": rec.get("pendingRound")}
    finally:
        proc.terminate()

    def norm(x):
        if isinstance(x, dict):
            return {k: norm(v) for k, v in x.items() if k not in ("at", "last", "nextReviewAt")}
        if isinstance(x, list):
            return [norm(v) for v in x]
        if isinstance(x, (int, float)) and not isinstance(x, bool):
            return round(float(x), 4)
        return x

    problems = []
    for i, (a, b) in enumerate(zip(py_out["steps"], go_steps)):
        ra = norm(a["res"])
        rb = norm({k: v for k, v in b.items()})
        if ra != rb:
            ka, kb = set(ra), set(rb)
            for k in sorted(ka | kb):
                if ra.get(k) != rb.get(k):
                    problems.append("第 %d 次 %s: py=%r go=%r" % (i + 1, k, ra.get(k), rb.get(k)))
    if norm(py_out["snap"]) != norm(go_snap):
        for k in sorted(set(py_out["snap"]) | set(go_snap)):
            if norm(py_out["snap"].get(k)) != norm(go_snap.get(k)):
                problems.append("落盘 %s: py=%r go=%r" % (k, norm(py_out["snap"].get(k)), norm(go_snap.get(k))))

    print("话题:", tid)
    print("Python:", json.dumps(norm(py_out["snap"]), ensure_ascii=False)[:300])
    print("Go    :", json.dumps(norm(go_snap), ensure_ascii=False)[:300])
    print("差异:", len(problems))
    for x in problems[:8]:
        print("  ", x)
    shutil.rmtree(base, ignore_errors=True)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
