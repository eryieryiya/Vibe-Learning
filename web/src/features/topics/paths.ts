/** 话题页路径。带 `?page=<k>`（k 从 1 起）表示直接打开第 k 页，由话题页解析。 */
export function topicPath(id: string, page?: number | null): string {
  const base = `/topic/${encodeURIComponent(id)}`;
  if (typeof page !== "number" || !Number.isInteger(page) || page < 1) return base;
  return `${base}?page=${page}`;
}
