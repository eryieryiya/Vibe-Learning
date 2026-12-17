import DOMPurify from "dompurify";
import katex from "katex";
import { marked } from "marked";

/**
 * Markdown + LaTeX 渲染（与旧 js/render.js 的 renderDetailMd 行为对等）：
 * 1. 先护住代码块；
 * 2. 再抽公式（$$...$$ 与 $...$），公式里的下划线不会被当成斜体；
 * 3. 交给 marked 转 HTML；
 * 4. DOMPurify 净化模型产出（移除 img / iframe / style / form 等危险标签与事件属性）；
 * 5. 把占位符换回代码块或 KaTeX 结果（KaTeX 由本地生成，trust: false）。
 */

const PLACEHOLDER = "VLMDPLACEHOLDER";
const PH_RE = /VLMDPLACEHOLDER(\d+)END/g;

type StashItem =
  | { type: "code"; body: string }
  | { type: "display"; body: string }
  | { type: "inline"; body: string };

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function token(index: number): string {
  return `${PLACEHOLDER}${index}END`;
}

function renderMath(item: StashItem): string {
  try {
    return katex.renderToString(item.body, {
      displayMode: item.type === "display",
      throwOnError: false,
      trust: false,
    });
  } catch {
    return `<code>${escapeHtml(item.body)}</code>`;
  }
}

function renderCode(body: string): string {
  const inner = body.replace(/^```[^\n]*\n?/, "").replace(/\n?```$/, "");
  return `<pre><code>${escapeHtml(inner)}</code></pre>`;
}

const FORBID_TAGS = ["img", "iframe", "style", "form", "input", "button", "object", "embed", "svg"];
const FORBID_ATTR = ["style", "onerror", "onload", "onclick"];

/** 模型返回的 Markdown/LaTeX → 净化后的安全 HTML 字符串（供 dangerouslySetInnerHTML 使用） */
export function renderMarkdown(text: string): string {
  if (!text) return "";
  const stash: StashItem[] = [];
  let source = String(text);

  source = source.replace(/```[\s\S]*?```/g, (match) => {
    stash.push({ type: "code", body: match });
    return token(stash.length - 1);
  });
  source = source.replace(/\$\$([\s\S]+?)\$\$/g, (_match, body: string) => {
    stash.push({ type: "display", body });
    return token(stash.length - 1);
  });
  source = source.replace(/\$([^$\n]+?)\$/g, (_match, body: string) => {
    stash.push({ type: "inline", body });
    return token(stash.length - 1);
  });

  let html: string;
  try {
    html = String(marked.parse(source, { breaks: true, gfm: true }));
  } catch {
    return `<p>${escapeHtml(text)}</p>`;
  }

  html = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS,
    FORBID_ATTR,
  });

  return html.replace(PH_RE, (_match, index: string) => {
    const item = stash[Number(index)];
    if (!item) return "";
    if (item.type === "code") return renderCode(item.body);
    return renderMath(item);
  });
}

/** 只看文本是否含有公式（测试与调试用） */
export function hasMath(text: string): boolean {
  return /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/.test(text);
}
