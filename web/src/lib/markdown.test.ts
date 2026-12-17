import { describe, expect, it } from "vitest";
import { hasMath, renderMarkdown } from "@/lib/markdown";

describe("Markdown + LaTeX 渲染", () => {
  it("行内公式与块级公式都交给 KaTeX，下划线不被当成斜体", () => {
    const html = renderMarkdown("散射强度 $1/\\lambda^4$ 反比。\n\n$$E = mc^2$$");
    expect(html).toContain("katex");
    expect(html).toContain("katex-display");
    // 下划线要么在公式文本里，要么被 KaTeX 拆成 tag；不能出现把 \lambda 当斜体的 <em>
    expect(html).not.toContain("<em>");
    expect(html).toContain("lambda");
  });

  it("危险标签被净化，不进入 DOM", () => {
    const html = renderMarkdown(
      '正常文字\n\n<img src=x onerror=alert(1)>\n\n<iframe src="https://evil.example"></iframe>\n\n<style>body{display:none}</style>\n\n<script>alert(1)</script>',
    );
    expect(html).toContain("正常文字");
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toMatch(/<iframe/i);
    expect(html).not.toMatch(/<style/i);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/onerror/i);
  });

  it("代码块里的公式符号不被解析，代码围栏正确渲染", () => {
    const html = renderMarkdown("```js\nconst a = $x_1$;\n```");
    expect(html).toContain("<pre><code>");
    expect(html).toContain("const a = $x_1$;");
    expect(html).not.toContain("katex");
  });

  it("普通 Markdown 照常渲染", () => {
    const html = renderMarkdown("**加粗**\n\n- 一\n- 二");
    expect(html).toContain("<strong>加粗</strong>");
    expect(html).toContain("<li>一</li>");
  });

  it("空文本返回空串；hasMath 能判断公式", () => {
    expect(renderMarkdown("")).toBe("");
    expect(hasMath("没有公式")).toBe(false);
    expect(hasMath("$a^2$")).toBe(true);
  });
});
