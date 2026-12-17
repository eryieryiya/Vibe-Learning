import type { CanvasModel, CanvasSpec, CanvasView, EdgeShape, NodeShape } from "@/types/topic";
import { computeEdgeRoutes } from "./edges";
import { layout } from "./geometry";
import { toneOf } from "./tone";
import { computeViewBox, computeVisibility } from "./view";

/**
 * 一份 spec + 一个视图状态 → 画布模型。
 * 屏幕上的 SVG 组件与导出用的字符串都只读这个模型，保证两边画出来是同一张图。
 */
export function buildCanvasModel(spec: CanvasSpec, view: CanvasView): CanvasModel {
  const { pos, W, H } = layout(spec);
  const { visible, current, firstSeen } = computeVisibility(spec, view);
  const routes = computeEdgeRoutes(spec, pos, W, H);

  const edges: EdgeShape[] = [];
  for (const route of routes) {
    if (!visible.has(route.from) || !visible.has(route.to)) continue;
    edges.push({ ...route, hot: current.has(route.from) && current.has(route.to) });
  }

  const nodes: NodeShape[] = [];
  for (const n of spec.nodes ?? []) {
    const p = pos[n.id];
    if (!p || !visible.has(n.id)) continue;
    nodes.push({
      id: n.id,
      label: typeof n.label === "string" ? n.label : String(n.label ?? ""),
      plain: typeof n.plain === "string" ? n.plain : "",
      tone: toneOf(n),
      pending: Boolean(n.pending),
      hot: current.has(n.id),
      firstSeen: firstSeen[n.id],
      origin: n.origin,
      x: p.cx - p.w / 2,
      y: p.cy - p.h / 2,
      w: p.w,
      h: p.h,
      cx: p.cx,
      cy: p.cy,
    });
  }

  return {
    W,
    H,
    viewBox: computeViewBox(pos, visible, W, H),
    nodes,
    edges,
    firstSeen,
    pages: (spec.steps ?? []).length,
  };
}

/** 页码文案：全图时显示「全图」，否则「第 k / N 页」 */
export function pageLabel(view: CanvasView, pages: number): string {
  if (view.allMode) return "全图";
  if (pages <= 0) return "—";
  const step = Math.max(0, Math.min(pages - 1, Math.floor(view.step) || 0));
  return `第 ${step + 1} / ${pages} 页`;
}

/** 画布下方的一句话：全图给摘要，否则给当前页的 caption */
export function captionOf(spec: CanvasSpec, view: CanvasView): string {
  const steps = spec.steps ?? [];
  if (view.allMode) return spec.summary || "全图";
  const step = Math.max(0, Math.min(steps.length - 1, Math.floor(view.step) || 0));
  return steps[step]?.caption || "—";
}
