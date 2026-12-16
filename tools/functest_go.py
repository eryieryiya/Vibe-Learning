"""8770（Go）全量功能测试：闸门 → 读接口 → 写接口 → 模型类 → 清理。

用法：python tools/functest_go.py
注意：会新建一条话题与一门课程用于测试，结束时清除。
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BASE = "http://127.0.0.1:8770"
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OK, BAD = 0, 0


def call(path, body=None, method=None, raw=False, timeout=300):
    url = BASE + path
    if body is None and method in (None, "GET"):
        req = urllib.request.Request(url)
    else:
        req = urllib.request.Request(url, data=json.dumps(body or {}).encode("utf-8"),
                                     method=method or "POST",
                                     headers={"Content-Type": "application/json"})
    try:
        r = OPENER.open(req, timeout=timeout)
        txt = r.read().decode("utf-8")
        return r.status, (txt if raw else json.loads(txt))
    except urllib.error.HTTPError as e:
        return e.code, {"__http": e.code, "body": e.read().decode("utf-8", "replace")[:200]}
    except Exception as e:
        return 0, {"__err": str(e)[:160]}


def probe(path, ctype=None, origin=None, body=b'{"question":""}', method="POST"):
    """带原始请求头打接口，返回（状态码，响应头，文本）。"""
    headers = {}
    if ctype:
        headers["Content-Type"] = ctype
    if origin:
        headers["Origin"] = origin
    req = urllib.request.Request(BASE + path, data=body, method=method, headers=headers)
    try:
        r = OPENER.open(req, timeout=20)
        return r.status, dict(r.headers), r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode("utf-8", "replace")
    except Exception as e:
        return 0, {}, str(e)[:160]


def check(name, cond, detail=""):
    global OK, BAD
    if cond:
        OK += 1
        print("  PASS  %-34s %s" % (name, detail[:70]))
    else:
        BAD += 1
        print("  FAIL  %-34s %s" % (name, detail[:140]))


def main():
    t0 = time.time()
    print("== 0. 请求闸门（空问题，不触发模型）")
    st, _, txt = probe("/api/ask", ctype="text/plain")
    check("闸门 415", st == 415 and "unsupported_media_type" in txt, txt[:70])
    st, _, txt = probe("/api/ask", ctype="application/json", origin="http://evil.example")
    check("闸门 403", st == 403 and "forbidden_origin" in txt, txt[:70])
    st, _, txt = probe("/api/ask", ctype="application/json", origin="http://127.0.0.1:8770")
    check("本机 Origin 放行", st == 400 and "empty question" in txt, txt[:70])
    st, hd, _ = probe("/", method="GET", body=None)
    check("页面安全头", st == 200 and hd.get("X-Frame-Options") == "DENY"
          and "frame-ancestors 'none'" in (hd.get("Content-Security-Policy") or ""),
          "XFO=%s nosniff=%s ref=%s" % (hd.get("X-Frame-Options"),
                                        hd.get("X-Content-Type-Options"), hd.get("Referrer-Policy")))

    print("== 1. 读接口")
    st, h = call("/healthz")
    check("healthz", st == 200 and h.get("ok") and h.get("backend") == "go", str(h)[:80])
    st, topics = call("/api/topics")
    check("/api/topics", st == 200 and len(topics.get("topics") or []) > 0, "共 %d 篇" % len(topics.get("topics") or []))
    st, concepts = call("/api/concepts")
    check("/api/concepts", st == 200 and len(concepts.get("concepts") or []) > 0, "共 %d 张" % len(concepts.get("concepts") or []))
    st, courses = call("/api/courses")
    check("/api/courses", st == 200 and "courses" in courses, "共 %d 门" % len(courses.get("courses") or []))
    st, stats = call("/api/stats")
    check("/api/stats", st == 200 and "topics" in stats, str({k: stats.get(k) for k in ("topics", "due")}))
    st, settings = call("/api/settings")
    check("/api/settings", st == 200 and "settings" in settings and "defaults" in settings)
    st, due = call("/api/due")
    check("/api/due", st == 200 and isinstance(due.get("due"), list), "到期 %d" % len(due.get("due") or []))
    st, plan = call("/api/plan")
    check("/api/plan", st == 200 and "plan" in plan)
    st, doubts = call("/api/doubts")
    check("/api/doubts", st == 200 and "doubts" in doubts, "open=%s" % doubts.get("open"))
    st, trash = call("/api/trash")
    check("/api/trash", st == 200 and isinstance(trash.get("items"), list))
    st, notes = call("/api/notes/list")
    check("/api/notes/list", st == 200 and isinstance(notes.get("files"), list), "%d 个" % len(notes.get("files") or []))
    st, sr = call("/api/search?q=" + urllib.parse.quote("堆"))
    check("/api/search", st == 200 and len(sr.get("results") or []) > 0, "命中 %d" % len(sr.get("results") or []))
    st, tm = call("/api/term/" + urllib.parse.quote("堆"))
    check("/api/term", st == 200 and "topics" in tm)
    st, bk = call("/api/backup")
    check("/api/backup (GET)", st == 200 and isinstance(bk.get("backups"), list), "%d 份" % len(bk.get("backups") or []))
    st, sw = call("/api/sweep")
    check("/api/sweep (GET)", st == 200 and "candidates" in sw, "候选 %d" % len(sw.get("candidates") or []))
    st, rep = call("/api/report", timeout=120)
    check("/api/report", st == 200 and rep.get("ok") and len(rep.get("markdown") or "") > 100)
    st, idx = call("/api/notes/index", raw=True)
    check("/api/notes/index", st == 200 and "Vibe-Learning 笔记索引" in idx)
    tid0 = (topics.get("topics") or [{}])[0].get("id", "")
    st, tmd = call("/api/note/" + tid0, raw=True)
    check("/api/note/{id}", st == 200 and tmd.startswith("#"))
    st, anki = call("/api/export?fmt=anki", raw=True)
    check("/api/export?fmt=anki", st == 200 and anki.startswith("#separator:tab"))
    st, q = call("/api/quality/" + tid0)
    check("/api/quality/{id}", st == 200 and "quality" in q)

    print("== 2. 新建一篇（模型，约 1 分钟）")
    t1 = time.time()
    st, ask = call("/api/ask", {"question": "什么是红黑树"}, timeout=400)
    new_id = ask.get("id", "")
    check("POST /api/ask", st == 200 and bool(new_id) and len((ask.get("spec") or {}).get("steps") or []) >= 2,
          "%.0fs, id=%s, 页=%d" % (time.time() - t1, new_id, len((ask.get("spec") or {}).get("steps") or [])))
    if not new_id:
        print("新建失败，后续跳过。响应：", str(ask)[:300])
        return 1

    st, cl = call("/api/clarify", {"question": "什么是B+树"}, timeout=120)
    check("POST /api/clarify", st == 200 and cl.get("ok") and isinstance(cl.get("questions"), list),
          "问题数=%d，降级=%s" % (len(cl.get("questions") or []), cl.get("degraded")))

    print("== 3. 追问（模型）")
    t1 = time.time()
    st, fu = call("/api/ask", {"topicId": new_id, "question": "追问：红黑树与AVL的区别"}, timeout=400)
    check("POST /api/ask 追问", st == 200 and fu.get("kind") in ("patch", "chat", "out_of_scope", "too_big"),
          "%.0fs, kind=%s" % (time.time() - t1, fu.get("kind")))

    print("== 4. 节点注释 / 改写 / 自由回忆 / 我的笔记")
    spec = (call("/api/topic/" + new_id)[1] or {}).get("spec") or {}
    nid = ((spec.get("nodes") or [{}])[0]).get("id", "")
    t1 = time.time()
    st, nn = call("/api/node", {"id": new_id, "nodeId": nid}, timeout=200)
    check("POST /api/node", st == 200 and nn.get("ok") and len((nn.get("node") or {}).get("note", {}).get("define", "")) > 10,
          "%.0fs" % (time.time() - t1))
    t1 = time.time()
    st, rw = call("/api/rewrite", {"id": new_id, "page": 0, "style": "simpler"}, timeout=200)
    check("POST /api/rewrite", st == 200 and rw.get("ok"), "%.0fs" % (time.time() - t1))
    st, rc = call("/api/recall", {"id": new_id, "text": "红黑树是自平衡二叉查找树，靠颜色约束维持近似平衡。"})
    check("POST /api/recall", st == 200 and rc.get("ok"))
    st, mn = call("/api/mynote", {"id": new_id, "text": "测试备注：旋转与变色是它的核心操作。"})
    check("POST /api/mynote", st == 200 and mn.get("ok"))
    st, tg = call("/api/tags", {"id": new_id, "tags": ["计算机", "数据结构"]})
    check("POST /api/tags", st == 200 and tg.get("tags") == ["计算机", "数据结构"])
    st, mt = call("/api/topic/meta", {"id": new_id, "title": "红黑树（测试）"})
    check("POST /api/topic/meta", st == 200 and mt.get("title") == "红黑树（测试）")
    st, ed = call("/api/edit", {"id": new_id, "index": 0, "detail": "手改正文用于测试回滚。"})
    check("POST /api/edit", st == 200 and ed.get("changed"))
    st, rb = call("/api/rollback", {"id": new_id, "index": 0})
    check("POST /api/rollback", st == 200 and rb.get("ok"))
    st, eg = call("/api/edits/" + new_id)
    check("GET /api/edits", st == 200 and len(eg.get("edits") or []) >= 2)
    st, sc = call("/api/schedule", {"id": new_id, "days": 3})
    check("POST /api/schedule", st == 200 and sc.get("ok") and sc.get("intervalDays") == 3)
    st, ex = call("/api/expand", {"id": new_id}, timeout=400)
    check("POST /api/expand", st == 200 and ex.get("ok"), "steps=%s quiz=%s" % (ex.get("steps"), ex.get("quiz")))

    print("== 5. 自测（自动评分 + 自评覆盖）")
    quiz = (call("/api/topic/" + new_id)[1] or {}).get("spec", {}).get("quiz") or []
    n_q = max(1, len(quiz))
    if quiz:
        t1 = time.time()
        st, rv = call("/api/review", {"id": new_id, "qIndex": 0, "answer": quiz[0].get("a", "") or "红黑树靠颜色约束保持平衡"},
                      timeout=200)
        check("POST /api/review 自动评分", st == 200 and rv.get("ok") and rv.get("source") == "auto",
              "%.0fs, score=%s, verdict=%s" % (time.time() - t1, rv.get("score"), rv.get("verdict")))
        st, ov = call("/api/review", {"id": new_id, "qIndex": 0, "selfScore": 2})
        check("POST /api/review 覆盖", st == 200 and ov.get("ok") and ov.get("override") in (True, False),
              "override=%s" % ov.get("override"))
        for i in range(1, n_q):
            call("/api/review", {"id": new_id, "qIndex": i, "selfScore": 3})
        st, rec = call("/api/topic/" + new_id)
        rr = (rec or {}).get("reviews") or []
        check("排期落盘", len(rr) >= n_q and rec.get("round", 1) >= 2, "reviews=%d round=%s interval=%s" % (len(rr), rec.get("round"), rec.get("intervalDays")))

    print("== 6. 疑点")
    st, dc = call("/api/doubt", {"topicId": new_id, "text": "红黑树插入后最多旋转几次？", "source": "user", "page": 1})
    check("POST /api/doubt", st == 200 and dc.get("ok"), str(dc)[:60])
    t1 = time.time()
    st, da = call("/api/doubt/auto", {"topicId": new_id, "limit": 1}, timeout=300)
    check("POST /api/doubt/auto", st == 200 and da.get("ok"), "%.0fs, checked=%s verdicts=%s" % (
        time.time() - t1, da.get("checked"), [r.get("verdict") for r in da.get("results") or []]))

    print("== 7. 体系（建课 / 学习 / 绑定 / 解绑）")
    t1 = time.time()
    st, co = call("/api/course", {"title": "测试用数据结构体系", "goal": "覆盖基本结构"}, timeout=300)
    course_id = (co.get("course") or {}).get("id", "")
    check("POST /api/course", st == 200 and co.get("ok") and bool(course_id), "%.0fs, 节点=%d" % (
        time.time() - t1, len((co.get("course") or {}).get("nodes") or [])))
    if course_id:
        nodes = (co.get("course") or {}).get("nodes") or []
        cnid = nodes[0].get("id", "") if nodes else ""
        t1 = time.time()
        st, ln = call("/api/course/learn", {"courseId": course_id, "nodeId": cnid}, timeout=400)
        check("POST /api/course/learn", st == 200 and ln.get("ok"), "%.0fs created=%s" % (time.time() - t1, ln.get("created")))
        st, lk = call("/api/course/link", {"courseId": course_id, "nodeId": cnid, "topicId": new_id})
        check("POST /api/course/link", st == 200 and lk.get("ok"))
        st, ul = call("/api/unlink", {"topicId": new_id})
        check("POST /api/unlink", st == 200 and ul.get("ok"))
        # 清理测试课程
        p = os.path.join(ROOT, "data", "courses", course_id + ".json")
        if os.path.isfile(p):
            os.remove(p)
        # 学习生成的测试话题也清掉
        if ln.get("topicId") and ln.get("created"):
            call("/api/delete", {"id": ln["topicId"]})
            call("/api/purge", {"id": ln["topicId"]})

    print("== 8. 备份与设置")
    st, b1 = call("/api/backup", {})
    check("POST /api/backup 创建", st == 200 and b1.get("ok"), b1.get("name", ""))
    if b1.get("name"):
        st, b2 = call("/api/backup", {"action": "restore", "name": b1.get("name")}, timeout=200)
        check("POST /api/backup 恢复", st == 200 and b2.get("ok") and b2.get("restored"),
              str(b2.get("restored")))
    st, ss = call("/api/settings", {"review": {"retention": 0.99}})
    check("POST /api/settings", st == 200 and ss.get("ok"), str(ss.get("notes"))[:60])
    st, ss2 = call("/api/settings", {"review": {"retention": 0.5}})
    check("POST /api/settings 夹取", st == 200 and abs(float(ss2.get("settings", {}).get("review", {}).get("retention", 0)) - 0.7) < 1e-6,
          "retention -> %s" % ss2.get("settings", {}).get("review", {}).get("retention"))

    print("== 9. 清理测试话题")
    st, dl = call("/api/delete", {"id": new_id})
    check("POST /api/delete", st == 200 and dl.get("ok"))
    st, rs = call("/api/restore", {"id": new_id})
    check("POST /api/restore", st == 200 and rs.get("ok"))
    st, dl2 = call("/api/delete", {"id": new_id})
    st, pg = call("/api/purge", {"id": new_id})
    check("POST /api/purge", st == 200 and pg.get("ok"))
    print("== 10. 复检（1 篇）")
    t1 = time.time()
    st, sw2 = call("/api/sweep", {"limit": 1}, timeout=400)
    check("POST /api/sweep", st == 200 and ("skipped" in sw2 or "checked" in sw2),
          "%.0fs, %s" % (time.time() - t1, {k: sw2.get(k) for k in ("skipped", "checked", "fixed", "issues")}))

    print("\n合计: %d 通过 / %d 失败，用时 %.0f 秒" % (OK, BAD, time.time() - t0))
    return 0 if BAD == 0 else 2


if __name__ == "__main__":
    sys.exit(main())
