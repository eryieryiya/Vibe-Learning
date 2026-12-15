#!/usr/bin/env python3
"""双栈契约对比：拿同一批请求分别打 Python(8770) 与 Go(8771)，逐字段比。

用法：python tools/parity.py
退出码非 0 表示存在结构差异（数值 1 与 1.0 视为相同）。
"""
import json
import sys
import urllib.request

PY = "http://127.0.0.1:8770"
GO = "http://127.0.0.1:8771"
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def get(base, path):
    with OPENER.open(base + path, timeout=20) as r:
        return json.loads(r.read())


def diff(a, b, path=""):
    out = []
    if isinstance(a, bool) != isinstance(b, bool):
        return ["%s 布尔与非布尔" % path]
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a:
                out.append("%s.%s 只在 go" % (path, k))
            elif k not in b:
                out.append("%s.%s 只在 py" % (path, k))
            else:
                out += diff(a[k], b[k], path + "." + k)
        return out
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return ["%s 长度 py=%d go=%d" % (path, len(a), len(b))]
        for i, (x, y) in enumerate(zip(a, b)):
            out += diff(x, y, "%s[%d]" % (path, i))
        return out
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        if abs(float(a) - float(b)) > 1e-6:
            out.append("%s 值 %s != %s" % (path, a, b))
        return out
    if a != b:
        out.append("%s 值 %r != %r" % (path, a, b))
    return out


def main():
    problems = 0
    for path in ("/api/topics", "/api/concepts", "/api/courses", "/api/stats", "/api/settings", "/api/due"):
        a, b = get(PY, path), get(GO, path)
        d = diff(a, b, path)
        print("%-16s 差异 %d" % (path, len(d)))
        for line in d[:8]:
            print("   ", line)
        problems += len(d)

    for tid in [t["id"] for t in get(PY, "/api/topics")["topics"]][:5]:
        d = diff(get(PY, "/api/topic/" + tid), get(GO, "/api/topic/" + tid), "/api/topic")
        problems += len(d)
        if d:
            print("/api/topic/%s 差异 %d" % (tid, len(d)))
            for line in d[:5]:
                print("   ", line)

    for cid0 in [c["id"] for c in get(PY, "/api/courses")["courses"]][:3]:
        d = diff(get(PY, "/api/course/" + cid0), get(GO, "/api/course/" + cid0), "/api/course")
        problems += len(d)
        if d:
            print("/api/course/%s 差异 %d" % (cid0, len(d)))
            for line in d[:5]:
                print("   ", line)

    for cid in [c["id"] for c in get(PY, "/api/concepts")["concepts"]][:5]:
        d = diff(get(PY, "/api/concept/" + cid), get(GO, "/api/concept/" + cid), "/api/concept")
        problems += len(d)
        if d:
            print("/api/concept/%s 差异 %d" % (cid, len(d)))
            for line in d[:5]:
                print("   ", line)

    print("\n合计差异:", problems)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
