import type { CanvasSpec, CanvasView, CanvasVisibility, NodePos, ViewBox } from "@/types/topic";
import { toArr } from "./geometry";

/**
 * 渐进显影与 viewBox：从 js/render.js 的 render() 里平移。
 *
 * - 第 k 页只显示前 k 页 focus 过的节点与连线；
 * - 全图模式或追问焦点模式下显示全部节点，当前焦点决定谁高亮；
 * - viewBox 只框住本页可见的节点（带上下限），图才撑得开、字才够大。
 */

/** viewBox 常量：留白，以及「别太小」的宽高下限 */
export const VIEWBOX = { pad: 42, minW: 720, minH: 420 } as const;

/** 每个节点第一次被 focus 到的先后序号（1 起），用于节点角标 */
export function firstSeenOrder(spec: CanvasSpec): Record<string, number> {
  const firstSeen: Record<string, number> = {};
  let ord = 0;
  for (const st of spec.steps ?? []) {
    for (const id of toArr(st.focus)) {
      if (firstSeen[id] === undefined) firstSeen[id] = ++ord;
    }
  }
  return firstSeen;
}

/**
 * 算「谁可见」与「谁高亮」。
 * step 会被夹在页数范围内；steps 为空时 visible 为空集（画布只剩底板）。
 */
export function computeVisibility(spec: CanvasSpec, view: CanvasView): CanvasVisibility {
  const nodes = spec.nodes ?? [];
  const steps = spec.steps ?? [];
  const all = new Set(nodes.map((n) => n.id));
  const step = Math.max(0, Math.min(steps.length - 1, Math.floor(view.step) || 0));

  const cum = new Set<string>();
  for (let i = 0; i <= step; i++) {
    const st = steps[i];
    if (!st) continue;
    for (const id of toArr(st.focus)) cum.add(id);
  }

  let current = view.allMode ? new Set(all) : new Set(toArr(steps[step]?.focus));
  if (view.turnFocus) {
    const owned = nodes.filter((n) => n.origin === view.turnFocus).map((n) => n.id);
    if (owned.length) current = new Set(owned);
  }
  const visible = view.allMode || view.turnFocus ? new Set(all) : cum;

  return { visible, current, firstSeen: firstSeenOrder(spec) };
}

/**
 * 只框住本页可见的节点；太小就放大到下限（字太小看不清，字太大会像玩具）。
 */
export function computeViewBox(
  pos: Record<string, NodePos>,
  visible: Set<string>,
  W: number,
  H: number,
): ViewBox {
  let bx0 = Infinity;
  let by0 = Infinity;
  let bx1 = -Infinity;
  let by1 = -Infinity;
  for (const [id, p] of Object.entries(pos)) {
    if (!visible.has(id)) continue;
    bx0 = Math.min(bx0, p.cx - p.w / 2);
    by0 = Math.min(by0, p.cy - p.h / 2);
    bx1 = Math.max(bx1, p.cx + p.w / 2);
    by1 = Math.max(by1, p.cy + p.h / 2);
  }
  if (!Number.isFinite(bx0)) {
    bx0 = 0;
    by0 = 0;
    bx1 = W;
    by1 = H;
  }

  const PAD = 42;
  let vx = Math.max(0, bx0 - PAD);
  let vy = Math.max(0, by0 - PAD);
  let vw = Math.min(W - vx, bx1 - bx0 + PAD * 2);
  let vh = Math.min(H - vy, by1 - by0 + PAD * 2);

  const MINW = 720;
  const MINH = 420;
  if (vw < MINW) {
    const cx0 = vx + vw / 2;
    vx = Math.max(0, Math.min(W - MINW, cx0 - MINW / 2));
    vw = Math.min(MINW, W);
  }
  if (vh < MINH) {
    const cy0 = vy + vh / 2;
    vy = Math.max(0, Math.min(H - MINH, cy0 - MINH / 2));
    vh = Math.min(MINH, H);
  }

  // 旧代码用 toFixed(0) 写 viewBox；这里直接取整，模型与属性一致
  return { x: Math.round(vx), y: Math.round(vy), w: Math.round(vw), h: Math.round(vh) };
}
