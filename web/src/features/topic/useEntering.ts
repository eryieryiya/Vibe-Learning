import type { CanvasModel, CanvasSpec, CanvasView } from "@/types/topic";
import { toArr } from "@/lib/layout/geometry";

/**
 * 哪些节点是「这一页才显影」的：给它们加 150ms 淡入上浮。
 * 纯计算，不存跨渲染状态：第 k 页新出现的节点 = 本页 focus 且前 k 页都没 focus 过的节点。
 * 全图模式与追问焦点模式不做显影动画。
 */
export function useEntering(
  model: CanvasModel | null,
  spec: CanvasSpec | null,
  view: CanvasView,
): Set<string> {
  const entering = new Set<string>();
  if (!model || !spec || view.allMode || view.turnFocus) return entering;
  const steps = spec.steps ?? [];
  const step = Math.max(0, Math.min(steps.length - 1, Math.floor(view.step) || 0));
  const seen = new Set<string>();
  for (let i = 0; i < step; i++) {
    for (const id of toArr(steps[i]?.focus)) seen.add(id);
  }
  for (const id of toArr(steps[step]?.focus)) {
    if (!seen.has(id)) entering.add(id);
  }
  return entering;
}
