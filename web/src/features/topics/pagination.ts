/**
 * 话题列表的分页计算：每页 20 条，页码内部从 0 起，展示时 +1。
 * 规则与旧版 js/views.js 的 renderPage 一致。
 */

export const PAGE_SIZE = 20;

function step(pageSize: number): number {
  return Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : PAGE_SIZE;
}

function count(total: number): number {
  return Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
}

/** 总页数；空列表也算 1 页 */
export function pageCount(total: number, pageSize: number = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(count(total) / step(pageSize)));
}

/** 把页码夹回 [0, 总页数 - 1]：删掉末页最后一条后自动退回上一页 */
export function clampPage(page: number, total: number, pageSize: number = PAGE_SIZE): number {
  const last = pageCount(total, pageSize) - 1;
  const wanted = Number.isFinite(page) ? Math.floor(page) : 0;
  return Math.min(Math.max(wanted, 0), last);
}

/** 取某一页的切片 */
export function pageSlice<T>(
  items: readonly T[],
  page: number,
  pageSize: number = PAGE_SIZE,
): T[] {
  const size = step(pageSize);
  const start = clampPage(page, items.length, size) * size;
  return items.slice(start, start + size);
}

/** 列表底部的分页文案：`1 / 3 · 共 45 条` */
export function pageLabel(page: number, total: number, pageSize: number = PAGE_SIZE): string {
  const current = clampPage(page, total, pageSize) + 1;
  return `${current} / ${pageCount(total, pageSize)} · 共 ${count(total)} 条`;
}
