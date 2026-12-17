import type { CanvasNode, CanvasSpec, LayoutResult, NodeBox, NodePos, Point } from "@/types/topic";

/**
 * 分层布局：从 js/render.js 的 nodeBox / computeRanks / toArr / layout / anchor 平移。
 * 模型只给「第几层、层内第几个」（rank / order），坐标、框宽、列宽全部在这里算，
 * 所以同一份 spec 重复算出来的结果逐位相同。
 */

/** 布局常量：边距、列间距、行间距、画布最小尺寸 */
export const LAYOUT = { pad: 46, gapX: 92, gapY: 36, minW: 880, minH: 520 } as const;

/** focus 允许写成 "a" 或 ["a"]；模型偶尔不给数组，这里统一兜住 */
export function toArr(value: string | string[] | null | undefined): string[] {
  if (Array.isArray(value)) return value;
  return value === undefined || value === null || value === "" ? [] : [value];
}

/**
 * 节点尺寸：宽度取「标签宽」与「plain 宽」的较大者（都按字数估），plain 有值时多一行。
 * 字号与 canvas.css 一致：label 16px、plain 12.5px，左右各留 14px 内边距。
 * 上限 320：更长的 plain 交给模型侧约束（提示词要求 plain ≤ 14 字），这里兜底不撑爆画布。
 */
export function nodeBox(node: Pick<CanvasNode, "label" | "plain">): NodeBox {
  const label = typeof node.label === "string" ? node.label : String(node.label ?? "");
  const plain = typeof node.plain === "string" ? node.plain : String(node.plain ?? "");
  const labelW = 44 + label.length * 16;
  const plainW = plain ? 28 + plain.length * 12.5 : 0;
  const w = Math.min(320, Math.max(120, labelW, plainW));
  return { w, h: plain ? 62 : 46 };
}

/**
 * 层级：模型给了 rank 就直接用（夹在 0-7）；
 * 没给就按最长路径分层，环上的节点保持已有层级，孤立节点放到最后一层。
 */
export function computeRanks(spec: CanvasSpec): Record<string, number> {
  const nodes = spec.nodes ?? [];
  const edges = spec.edges ?? [];
  const ids = nodes.map((n) => n.id);
  const r: Record<string, number> = {};

  if (nodes.some((n) => Number.isFinite(n.rank))) {
    for (const n of nodes) {
      r[n.id] = Math.max(0, Math.min(7, Math.round(n.rank || 0)));
    }
    return r;
  }

  const out: Record<string, string[]> = {};
  const indeg: Record<string, number> = {};
  for (const id of ids) {
    out[id] = [];
    indeg[id] = 0;
  }
  for (const e of edges) {
    // 指向不存在的节点时 indeg 变成 NaN：它永远进不了队列，和旧代码一样不会炸
    if (out[e.from] && e.from !== e.to && !out[e.from].includes(e.to)) {
      out[e.from].push(e.to);
      indeg[e.to]++;
    }
  }
  for (const id of ids) r[id] = 0;

  const queue = ids.filter((id) => indeg[id] === 0);
  const seen = new Set(queue);
  while (queue.length) {
    const u = queue.shift() as string;
    for (const v of out[u]) {
      r[v] = Math.max(r[v], r[u] + 1);
      if (--indeg[v] === 0 && !seen.has(v)) {
        seen.add(v);
        queue.push(v);
      }
    }
  }

  const maxr = Math.max(0, ...ids.map((id) => r[id]));
  const linked = new Set<string>();
  for (const e of edges) {
    linked.add(e.from);
    linked.add(e.to);
  }
  for (const id of ids) if (!seen.has(id)) r[id] = maxr; // 环
  for (const id of ids) if (!linked.has(id)) r[id] = maxr + 1; // 孤立
  return r;
}

/**
 * 分层布局：每一列的宽度取该列最宽的节点，同列统一高度（纵向节奏才齐），
 * 每列整体垂直居中。返回每个节点的中心点与尺寸，以及画布的逻辑宽高。
 */
export function layout(spec: CanvasSpec): LayoutResult {
  const { pad, gapX, gapY, minW, minH } = LAYOUT;

  const nodes = spec.nodes ?? [];
  const steps = spec.steps ?? [];
  const rank = computeRanks(spec);

  // 没有 order 的节点按「第一次被讲到」的先后排
  const seenAt: Record<string, number> = {};
  let k = 0;
  for (const st of steps) {
    for (const id of toArr(st.focus)) {
      if (seenAt[id] === undefined) seenAt[id] = ++k;
    }
  }

  const cols: Record<number, Array<{ n: CanvasNode; i: number }>> = {};
  nodes.forEach((n, i) => {
    const r = rank[n.id];
    (cols[r] ??= []).push({ n, i });
  });
  const ranks = Object.keys(cols)
    .map(Number)
    .sort((a, b) => a - b);
  for (const r of ranks) {
    cols[r].sort((a, b) => {
      const oa = Number.isFinite(a.n.order) ? (a.n.order as number) : seenAt[a.n.id] || 50;
      const ob = Number.isFinite(b.n.order) ? (b.n.order as number) : seenAt[b.n.id] || 50;
      return oa - ob || a.i - b.i;
    });
  }

  const box: Record<string, NodeBox> = {};
  for (const n of nodes) box[n.id] = nodeBox(n);

  const colW: Record<number, number> = {};
  const colH: Record<number, number> = {};
  const colBox: Record<number, number> = {};
  for (const r of ranks) {
    colW[r] = Math.max(...cols[r].map((c) => box[c.n.id].w));
    colBox[r] = Math.max(...cols[r].map((c) => box[c.n.id].h));
    const hs = cols[r].map(() => colBox[r]);
    colH[r] = hs.reduce((a, b) => a + b, 0) + gapY * (hs.length - 1);
  }

  const needW = ranks.reduce((a, r) => a + colW[r], 0) + gapX * (ranks.length - 1) + pad * 2;
  const needH = Math.max(...ranks.map((r) => colH[r])) + pad * 2;
  const W = Math.max(minW, Math.round(needW));
  const H = Math.max(minH, Math.round(needH));

  const pos: Record<string, NodePos> = {};
  let x = pad;
  for (const r of ranks) {
    const cx = x + colW[r] / 2;
    let y = (H - colH[r]) / 2;
    for (const c of cols[r]) {
      const h = colBox[r];
      pos[c.n.id] = { cx, cy: y + h / 2, w: colW[r], h };
      y += h + gapY;
    }
    x += colW[r] + gapX;
  }
  return { pos, W, H };
}

/** 从矩形 p 朝 (tx, ty) 方向射出，落在边框上的那个点 */
export function anchor(p: NodePos, tx: number, ty: number): Point {
  const dx = tx - p.cx;
  const dy = ty - p.cy;
  if (!dx && !dy) return [p.cx, p.cy];
  const sx = dx ? p.w / 2 / Math.abs(dx) : Infinity;
  const sy = dy ? p.h / 2 / Math.abs(dy) : Infinity;
  const t = Math.min(sx, sy);
  return [p.cx + dx * t, p.cy + dy * t];
}
