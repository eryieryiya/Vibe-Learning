"""llm.py · 模型调用层

两个后端：
- http（默认）：直接 POST OpenAI 兼容接口，不依赖 pi。
- pi：老路子，起 node 子进程调 pi CLI，留作兜底。

密钥优先级：
1. 环境变量 VIBE_LEARNING_API_KEY / OPENCODE_GO_API_KEY
2. <data>/config.json 里的 api_key
3. ~/.pi/agent/auth.json 的 opencode-go.key（只读兼容，方便从旧配置过渡）
"""

import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
import uuid

DEFAULT_BASE = "https://opencode.ai/zen/go/v1"


class LLMError(RuntimeError):
    """模型层错误。消息会原样进日志与前端提示。"""


def api_key(root=None):
    """返回 (key, 来源说明)。取不到就 (None, None)。"""
    for env in ("VIBE_LEARNING_API_KEY", "VIBE_PI_API_KEY", "OPENCODE_GO_API_KEY"):
        v = os.environ.get(env)
        if v and v.strip():
            return v.strip(), "env:" + env
    if root:
        p = os.path.join(root, "config.json")
        if os.path.isfile(p):
            try:
                with open(p, encoding="utf-8") as f:
                    d = json.load(f)
                for k in ("api_key", "apiKey", "key"):
                    if d.get(k):
                        return str(d[k]).strip(), p
            except Exception:
                pass
    legacy = os.path.expanduser(os.path.join("~", ".pi", "agent", "auth.json"))
    if os.path.isfile(legacy):
        try:
            with open(legacy, encoding="utf-8") as f:
                d = json.load(f)
            k = (d.get("opencode-go") or {}).get("key")
            if k:
                return str(k).strip(), legacy
        except Exception:
            pass
    return None, None


def _model_id(model):
    """'opencode-go/deepseek-v4.1-flash' → 'deepseek-v4.1-flash'"""
    m = str(model or "").strip()
    return m.split("/")[-1] if "/" in m else m


def _via_http(prompt, system, model, timeout, base_url, root):
    key, _src = api_key(root)
    if not key:
        raise LLMError("没有可用的 API key：设置 VIBE_LEARNING_API_KEY，或写 data/config.json")
    url = (base_url or DEFAULT_BASE).rstrip("/") + "/chat/completions"
    # 流式：长回答时连接一直有数据，不会因为「一段静默」被判读超时
    body = json.dumps({
        "model": _model_id(model),
        "messages": [{"role": "system", "content": system or ""},
                     {"role": "user", "content": prompt}],
        "stream": True,
    }).encode("utf-8")
    req = urllib.request.Request(url, data=body, method="POST", headers={
        "Content-Type": "application/json",
        "Authorization": "Bearer " + key,
        "x-opencode-session": str(uuid.uuid4()),
        "Accept": "text/event-stream",
        "User-Agent": "vibe-learning/0.3",
    })
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        r = opener.open(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        raw = b""
        try:
            raw = e.read()[:400]
        except Exception:
            pass
        msg = raw.decode("utf-8", "replace")
        if e.code in (401, 403):
            raise LLMError("密钥被拒（HTTP %d）：检查 API key 是否过期" % e.code)
        if e.code == 429:
            raise LLMError("被限流（HTTP 429），稍后再试")
        raise LLMError("接口返回 HTTP %d：%s" % (e.code, msg[:200]))
    except urllib.error.URLError as e:
        raise LLMError("连不上模型服务：%s" % str(getattr(e, "reason", e))[:160])
    except Exception as e:
        raise LLMError("调用失败：%s" % str(e)[:160])

    with r:
        ctype = (r.headers.get("Content-Type") or "").lower()
        if "event-stream" not in ctype:
            data = json.loads(r.read().decode("utf-8", "replace"))
            choices = data.get("choices") or []
            if not choices:
                raise LLMError("接口没返回 choices：%s" % json.dumps(data)[:200])
            m = choices[0].get("message") or {}
            text = (m.get("content") or m.get("reasoning_content") or "").strip()
            if not text:
                raise LLMError("模型返回空内容")
            return text

        out = []
        try:
            for raw in r:
                line = raw.decode("utf-8", "replace").strip()
                if not line or not line.startswith("data:"):
                    continue
                payload = line[5:].strip()
                if payload in ("[DONE]", "DONE"):
                    break
                try:
                    ev = json.loads(payload)
                except Exception:
                    continue
                choices = ev.get("choices") or []
                if not choices:
                    continue
                delta = choices[0].get("delta") or {}
                piece = delta.get("content") or ""
                if piece:
                    out.append(piece)
        except Exception as e:
            if not out:
                raise LLMError("读取流失败：%s" % str(e)[:160])

    text = "".join(out).strip()
    if not text:
        raise LLMError("模型返回空内容")
    return text


def pi_cli():
    cands = []
    if os.environ.get("PI_CLI"):
        cands.append(os.environ["PI_CLI"])
    npm = shutil.which("npm") or shutil.which("npm.cmd")
    if npm:
        try:
            prefix = subprocess.run([npm, "prefix", "-g"], capture_output=True,
                                    text=True, timeout=8).stdout.strip()
            if prefix:
                cands.append(os.path.join(prefix, "node_modules", "@earendil-works",
                                          "pi-coding-agent", "dist", "bundle", "cli.js"))
        except Exception:
            pass
    node = shutil.which("node")
    if node:
        cands.append(os.path.join(os.path.dirname(node), "node_modules", "@earendil-works",
                                  "pi-coding-agent", "dist", "bundle", "cli.js"))
    for c in cands:
        if c and os.path.isfile(c):
            return c
    return cands[0] if cands else "pi"


def _via_pi(prompt, system, model, timeout, provider):
    """老路子：起 pi CLI 要一次回答。只在 PI_BACKEND=pi 时用。"""
    args = [shutil.which("node") or "node", pi_cli(), "-p",
            "--provider", provider, "--model", model,
            "--mode", "json", "--no-tools", "--no-extensions", "--no-skills",
            "--no-context-files", "--no-prompt-templates", "--thinking", "off",
            "--no-session", "--system-prompt", system or "", "--", prompt]
    try:
        p = subprocess.run(args, capture_output=True, text=True, encoding="utf-8",
                           errors="replace", timeout=timeout)
    except FileNotFoundError:
        raise LLMError("找不到 pi CLI，也没有 node。改用 PI_BACKEND=http。")
    except subprocess.TimeoutExpired:
        raise LLMError("pi 调用超时（%.0fs）" % timeout)
    text, err = "", None
    for line in (p.stdout or "").splitlines():
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            ev = json.loads(line)
        except Exception:
            continue
        if ev.get("type") == "message_end":
            m = ev.get("message", {})
            if m.get("role") == "assistant":
                if m.get("errorMessage"):
                    err = m["errorMessage"]
                for c in (m.get("content") or []):
                    if c.get("type") == "text":
                        text += c.get("text", "")
    if not text:
        raise LLMError((err or (p.stderr or "")[:400] or "empty reply").strip())
    return text


def complete(prompt, system="", model="", timeout=120, backend="http",
             base_url=DEFAULT_BASE, provider="opencode-go", root=None):
    backend = (backend or "http").strip().lower()
    if backend == "pi":
        return _via_pi(prompt, system, model, timeout, provider)
    return _via_http(prompt, system, model, timeout, base_url, root)
