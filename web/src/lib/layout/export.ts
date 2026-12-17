import type { CanvasPalette, CanvasSpec, CanvasView, LongShot } from "@/types/topic";
import { buildCanvasModel } from "./model";
import { svgMarkup } from "./svg";

/**
 * 导出相关的纯逻辑：文件名与竖拼长图的素材。
 * 真正的下载、栅格化（canvas / blob: URL）在 features/topic/export.ts 里做。
 */

/** 文件名里不能出现的字符换成下划线，再截到 40 字 */
export function sanitizeFileBase(raw: string): string {
  const base = typeof raw === "string" ? raw : "";
  return (base || "vibe-learning").replace(/[\\/:*?"<>|]/g, "_").slice(0, 40);
}

/** 单页导出文件名：标题 + 页码（全图时是 all） */
export function exportFileName(base: string, view: CanvasView, ext: "png" | "svg"): string {
  const suffix = view.allMode ? "all" : `p${Math.max(0, Math.floor(view.step) || 0) + 1}`;
  return `${sanitizeFileBase(base)}-${suffix}.${ext}`;
}

/** 竖拼长图文件名 */
export function longFileName(base: string): string {
  return `${sanitizeFileBase(base)}-全篇.png`;
}

/** 逐页生成素材：每页都是「只显示前 i 页讲过的节点」的那张图 */
export function buildLongShots(spec: CanvasSpec, palette: CanvasPalette, title: string): LongShot[] {
  const steps = spec.steps ?? [];
  const shots: LongShot[] = [];
  for (let i = 0; i < steps.length; i++) {
    const model = buildCanvasModel(spec, { step: i, allMode: false, turnFocus: null });
    const { w, h } = model.viewBox;
    shots.push({
      markup: svgMarkup(model, palette, {
        width: w,
        height: h,
        title: `${title} · 第 ${i + 1} 页`,
      }),
      w,
      h,
      caption: steps[i].caption || `第 ${i + 1} 页`,
    });
  }
  return shots;
}
