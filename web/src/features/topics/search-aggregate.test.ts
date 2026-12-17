import { describe, expect, it } from "vitest";
import {
  aggregateSearchResults,
  hitPagesOfSpec,
  mergePages,
} from "@/features/topics/search-aggregate";
import type { TopicSpec } from "@/types/common";
import type { SearchResult } from "@/types/search";

function row(overrides: Partial<SearchResult> & { id: string }): SearchResult {
  return {
    title: "",
    tags: [],
    snippet: "",
    page: 0,
    score: 0,
    ...overrides,
  };
}

function spec(steps: Array<{ caption: string; detail: string }>): TopicSpec {
  return {
    title: "",
    summary: "",
    tags: [],
    nodes: [],
    edges: [],
    steps: steps.map((step) => ({ ...step, focus: [], points: [] })),
    quiz: [],
  };
}

describe("搜索结果按篇聚合", () => {
  it("同一篇的多行合并成一条，页码去重升序", () => {
    const groups = aggregateSearchResults([
      row({ id: "a", title: "天空为什么是蓝的", page: 3, snippet: "瑞利散射", score: 12 }),
      row({ id: "a", page: 1, score: 4 }),
      row({ id: "a", page: 3 }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      id: "a",
      title: "天空为什么是蓝的",
      snippet: "瑞利散射",
      pages: [1, 3],
      hits: 3,
      score: 12,
    });
  });

  it("只命中标题或摘要的行不产生页码", () => {
    const groups = aggregateSearchResults([row({ id: "b", title: "熵", page: 0 })]);

    expect(groups[0]?.pages).toEqual([]);
    expect(groups[0]?.hits).toBe(1);
  });

  it("保持后端给出的相关度顺序", () => {
    const groups = aggregateSearchResults([
      row({ id: "first", score: 30 }),
      row({ id: "second", score: 20 }),
      row({ id: "first", score: 10 }),
      row({ id: "third", score: 5 }),
    ]);

    expect(groups.map((group) => group.id)).toEqual(["first", "second", "third"]);
  });

  it("多篇各取自己的命中页", () => {
    const groups = aggregateSearchResults([
      row({ id: "a", page: 2 }),
      row({ id: "b", page: 5 }),
      row({ id: "b", page: 4 }),
    ]);

    expect(groups.map((group) => [group.id, group.pages])).toEqual([
      ["a", [2]],
      ["b", [4, 5]],
    ]);
  });

  it("忽略没有 id 的脏数据", () => {
    const groups = aggregateSearchResults([
      row({ id: "" }),
      row({ id: "ok", page: 1 }),
      undefined as unknown as SearchResult,
    ]);

    expect(groups.map((group) => group.id)).toEqual(["ok"]);
  });

  it("合并页码时丢掉非法值", () => {
    expect(mergePages([3, 1], [1, 0, -2, 2.5, 4])).toEqual([1, 3, 4]);
  });
});

describe("一篇里的命中页", () => {
  const steps = [
    { caption: "开场", detail: "先说结论" },
    { caption: "散射", detail: "短波更容易被空气分子散射" },
    { caption: "为什么不是紫色", detail: "人眼对紫光不敏感" },
    { caption: "小结", detail: "短波更容易被散射，所以天空偏蓝" },
  ];

  it("detail 或 caption 含查询词的页都算命中，页码从 1 起", () => {
    expect(hitPagesOfSpec(spec(steps), "散射")).toEqual([2, 4]);
    expect(hitPagesOfSpec(spec(steps), "为什么不是紫色")).toEqual([3]);
  });

  it("没有命中、查询为空或没有 spec 时返回空数组", () => {
    expect(hitPagesOfSpec(spec(steps), "量子")).toEqual([]);
    expect(hitPagesOfSpec(spec(steps), "")).toEqual([]);
    expect(hitPagesOfSpec(null, "散射")).toEqual([]);
    expect(hitPagesOfSpec(undefined, "散射")).toEqual([]);
  });
});
