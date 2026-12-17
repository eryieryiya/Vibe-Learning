import { describe, expect, it } from "vitest";
import {
  PAGE_SIZE,
  clampPage,
  pageCount,
  pageLabel,
  pageSlice,
} from "@/features/topics/pagination";

describe("分页计算", () => {
  it("每页 20 条", () => {
    expect(PAGE_SIZE).toBe(20);
  });

  it("总页数向上取整，空列表也算 1 页", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(1)).toBe(1);
    expect(pageCount(20)).toBe(1);
    expect(pageCount(21)).toBe(2);
    expect(pageCount(45)).toBe(3);
  });

  it("页码越界时夹回有效范围", () => {
    expect(clampPage(-3, 45)).toBe(0);
    expect(clampPage(0, 45)).toBe(0);
    expect(clampPage(2, 45)).toBe(2);
    expect(clampPage(7, 45)).toBe(2);
    expect(clampPage(0, 0)).toBe(0);
  });

  it("删掉末页最后一条后自动退回上一页", () => {
    // 41 条共 3 页，末页只有 1 条；删掉后剩 40 条共 2 页
    expect(clampPage(2, 41)).toBe(2);
    expect(clampPage(2, 40)).toBe(1);
  });

  it("切片只取当前页", () => {
    const items = Array.from({ length: 45 }, (_, index) => index);

    expect(pageSlice(items, 0)).toEqual(items.slice(0, 20));
    expect(pageSlice(items, 1)).toEqual(items.slice(20, 40));
    expect(pageSlice(items, 2)).toEqual([40, 41, 42, 43, 44]);
    expect(pageSlice([], 0)).toEqual([]);
  });

  it("底部文案是 `1 / N · 共 M 条`", () => {
    expect(pageLabel(0, 45)).toBe("1 / 3 · 共 45 条");
    expect(pageLabel(1, 45)).toBe("2 / 3 · 共 45 条");
    expect(pageLabel(2, 45)).toBe("3 / 3 · 共 45 条");
    expect(pageLabel(5, 45)).toBe("3 / 3 · 共 45 条");
    expect(pageLabel(0, 0)).toBe("1 / 1 · 共 0 条");
  });
});
