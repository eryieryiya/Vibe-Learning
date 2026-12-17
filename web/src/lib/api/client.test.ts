import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiGet, apiGetText, apiPost, isApiError } from "@/lib/api/client";

function response(status: number, body: string, statusText = ""): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    text: async () => body,
  } as unknown as Response;
}

function stubFetch(impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  const spy = vi.fn(impl);
  vi.stubGlobal("fetch", spy);
  return spy;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("期望抛错，但请求成功了");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("请求闸门", () => {
  it("非 GET 请求一定带 Content-Type: application/json", async () => {
    const spy = stubFetch(async () => response(200, JSON.stringify({ ok: true })));

    await apiPost("/api/tags", { id: "t1", tags: ["物理"] });

    const init = spy.mock.calls[0]?.[1];
    const headers = init?.headers as Record<string, string> | undefined;
    expect(headers?.["Content-Type"]).toBe("application/json");
    expect(init?.body).toBe(JSON.stringify({ id: "t1", tags: ["物理"] }));
  });

  it("GET 不带请求体，也不带 Content-Type", async () => {
    const spy = stubFetch(async () => response(200, JSON.stringify({ topics: [], total: 0 })));

    await apiGet("/api/topics");

    const init = spy.mock.calls[0]?.[1];
    const headers = init?.headers as Record<string, string> | undefined;
    expect(init?.method).toBe("GET");
    expect(init?.body).toBeUndefined();
    expect(headers?.["Content-Type"]).toBeUndefined();
  });
});

describe("错误规范化", () => {
  it("415（闸门一）→ kind: http，保留后端的 error 与 message", async () => {
    stubFetch(async () =>
      response(415, JSON.stringify({ error: "unsupported_media_type", message: "只接受 application/json" })),
    );

    const error = await rejection(apiPost("/api/ask", { question: "x" }));

    expect(error).toBeInstanceOf(ApiError);
    expect(isApiError(error)).toBe(true);
    expect((error as ApiError).kind).toBe("http");
    expect((error as ApiError).status).toBe(415);
    expect((error as ApiError).code).toBe("unsupported_media_type");
    expect((error as ApiError).message).toBe("只接受 application/json");
  });

  it("403（闸门二）→ kind: http", async () => {
    stubFetch(async () =>
      response(403, JSON.stringify({ error: "forbidden_origin", message: "跨站请求被拒绝" })),
    );

    const error = (await rejection(apiPost("/api/delete", { id: "t1" }))) as ApiError;

    expect(error.kind).toBe("http");
    expect(error.status).toBe(403);
    expect(error.code).toBe("forbidden_origin");
    expect(error.message).toBe("跨站请求被拒绝");
  });

  it("模型没给出可用结果（200 + upstream_unavailable）→ kind: upstream_unavailable", async () => {
    stubFetch(async () =>
      response(
        200,
        JSON.stringify({ error: "upstream_unavailable", message: "模型没给出可用结果：超时" }),
      ),
    );

    const error = (await rejection(apiPost("/api/ask", { question: "为什么" }))) as ApiError;

    expect(error.kind).toBe("upstream_unavailable");
    expect(error.status).toBe(200);
    expect(error.code).toBe("upstream_unavailable");
    expect(error.message).toBe("模型没给出可用结果：超时");
  });

  it("网络失败 → kind: network，status 为 0", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });

    const error = (await rejection(apiGet("/api/topics"))) as ApiError;

    expect(error.kind).toBe("network");
    expect(error.status).toBe(0);
    expect(error.code).toBe("");
    expect(error.message).toContain("连不上本地服务");
  });

  it("模型不可用与网络失败可以区分", async () => {
    stubFetch(async () => response(200, JSON.stringify({ error: "upstream_unavailable" })));
    const upstream = (await rejection(apiPost("/api/ask", {}))) as ApiError;

    vi.unstubAllGlobals();
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    const network = (await rejection(apiPost("/api/ask", {}))) as ApiError;

    expect(upstream.kind).not.toBe(network.kind);
    expect(upstream.kind).toBe("upstream_unavailable");
    expect(network.kind).toBe("network");
  });

  it("响应无法解析为 JSON → kind: parse", async () => {
    stubFetch(async () => response(200, "<html>502</html>"));

    const error = (await rejection(apiGet("/api/stats"))) as ApiError;

    expect(error.kind).toBe("parse");
    expect(error.status).toBe(200);
    expect(error.message).toContain("无法解析为 JSON");
  });

  it("2xx 里带其它 error 码（expand_failed）也抛错，kind: http", async () => {
    stubFetch(async () =>
      response(200, JSON.stringify({ error: "expand_failed", message: "补详解失败了，再试一次" })),
    );

    const error = (await rejection(apiPost("/api/expand", { id: "t1" }))) as ApiError;

    expect(error.kind).toBe("http");
    expect(error.status).toBe(200);
    expect(error.code).toBe("expand_failed");
  });

  it("4xx 但响应体无法解析为 JSON 时，用状态码给可读文案", async () => {
    stubFetch(async () => response(404, "not found", "Not Found"));

    const error = (await rejection(apiGet("/api/topic/none"))) as ApiError;

    expect(error.kind).toBe("http");
    expect(error.status).toBe(404);
    expect(error.code).toBe("");
    expect(error.message).toBe("找不到对应的内容");
  });

  it("带 ok:false 的软失败原样返回，不抛错", async () => {
    stubFetch(async () =>
      response(200, JSON.stringify({ ok: false, source: "self", message: "自动评分不可用，请自评" })),
    );

    const result = await apiPost<{ ok: boolean; message: string }>("/api/review", {});

    expect(result.ok).toBe(false);
    expect(result.message).toBe("自动评分不可用，请自评");
  });

  it("请求被取消时原样抛出，不包装成 ApiError", async () => {
    stubFetch(async () => {
      throw new DOMException("aborted", "AbortError");
    });

    const error = await rejection(apiGet("/api/topics"));

    expect(isApiError(error)).toBe(false);
    expect((error as DOMException).name).toBe("AbortError");
  });
});

describe("正常响应", () => {
  it("GET 返回解析后的 JSON", async () => {
    stubFetch(async () => response(200, JSON.stringify({ topics: [{ id: "t1" }], total: 1 })));

    const data = await apiGet<{ total: number }>("/api/topics");

    expect(data.total).toBe(1);
  });

  it("查询参数被拼到 URL 上，空值跳过", async () => {
    const spy = stubFetch(async () => response(200, JSON.stringify({ q: "天空", results: [] })));

    await apiGet("/api/search", { query: { q: "天空", status: "" } });

    expect(spy.mock.calls[0]?.[0]).toBe("/api/search?q=%E5%A4%A9%E7%A9%BA");
  });

  it("文本接口原样返回字符串", async () => {
    stubFetch(async () => response(200, "# 笔记索引\n"));

    const text = await apiGetText("/api/notes/index");

    expect(text).toBe("# 笔记索引\n");
  });
});
