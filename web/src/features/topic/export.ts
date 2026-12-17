import {
  EXPORT_FONT_FAMILY,
  buildCanvasModel,
  buildLongShots,
  exportFileName,
  longFileName,
  paletteForTheme,
  svgDocument,
  svgMarkup,
} from "@/lib/layout";
import { getResolvedTheme } from "@/lib/theme";
import type { CanvasPalette, CanvasSpec, CanvasView } from "@/types/topic";

/**
 * 导出：2 倍 PNG、矢量 SVG、竖拼长图。
 * 图由 lib/layout 的纯函数生成（颜色取当前主题的实色表），这里只负责栅格化与下载。
 * 只用 canvas 与 blob: URL，不引外部资源，符合现行 CSP。
 */

const SVG_MIME = "image/svg+xml;charset=utf-8";

function saveHref(href: string, name: string): void {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function loadSvgImage(markup: string): Promise<{ image: HTMLImageElement; revoke: () => void }> {
  const url = URL.createObjectURL(new Blob([markup], { type: SVG_MIME }));
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("这张图没能画出来"));
      image.src = url;
    });
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  return { image, revoke: () => URL.revokeObjectURL(url) };
}

async function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("浏览器没能把图片存下来");
  return blob;
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  saveHref(url, name);
  // 下载是异步的：等一会儿再回收，浏览器才来得及读到
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("浏览器不支持导出图片");
  return ctx;
}

/** 存 SVG：矢量文件，打开就是当前主题下的那张图 */
export function exportSvgFile(spec: CanvasSpec, view: CanvasView, title: string): string {
  const palette = paletteForTheme(getResolvedTheme());
  const model = buildCanvasModel(spec, view);
  const { w, h } = model.viewBox;
  const markup = svgDocument(model, palette, { width: w, height: h, title });
  const name = exportFileName(title, view, "svg");
  downloadBlob(new Blob([markup], { type: SVG_MIME }), name);
  return name;
}

/** 存 PNG：按逻辑尺寸放大 2 倍 */
export async function exportPngFile(
  spec: CanvasSpec,
  view: CanvasView,
  title: string,
  scale = 2,
): Promise<string> {
  const palette = paletteForTheme(getResolvedTheme());
  const model = buildCanvasModel(spec, view);
  const { w, h } = model.viewBox;
  const markup = svgMarkup(model, palette, { width: w, height: h, title });
  const name = exportFileName(title, view, "png");

  const { image, revoke } = await loadSvgImage(markup);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = context2d(canvas);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    downloadBlob(await canvasToBlob(canvas), name);
    return name;
  } finally {
    revoke();
  }
}

/** 存长图：逐页竖拼，顶部是标题，每页下面是小结 */
export async function exportLongPngFile(spec: CanvasSpec, title: string): Promise<string> {
  const palette: CanvasPalette = paletteForTheme(getResolvedTheme());
  const shots = buildLongShots(spec, palette, title);
  if (!shots.length) throw new Error("这篇还没有可以拼的页");

  const scale = 1.6;
  const capH = 54;
  const gap = 18;
  const margin = 24;
  const W = Math.max(...shots.map((s) => s.w));
  const H = shots.reduce((a, s) => a + s.h * scale + capH + gap, margin * 2);

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale + margin * 2);
  canvas.height = Math.round(H);
  const ctx = context2d(canvas);
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = palette.labelInk;
  ctx.font = `600 20px ${EXPORT_FONT_FAMILY}`;
  ctx.fillText(title, margin, 34);

  let y = margin + 26;
  for (const shot of shots) {
    const { image, revoke } = await loadSvgImage(shot.markup);
    try {
      const dw = shot.w * scale;
      const dh = shot.h * scale;
      ctx.drawImage(image, margin, y, dw, dh);
      ctx.fillStyle = palette.plainInk;
      ctx.font = `13px ${EXPORT_FONT_FAMILY}`;
      ctx.fillText(shot.caption.slice(0, 60), margin, y + dh + 22);
      ctx.strokeStyle = palette.edge;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(margin, y + dh + 34);
      ctx.lineTo(margin + dw, y + dh + 34);
      ctx.stroke();
      y += dh + capH + gap;
    } finally {
      revoke();
    }
  }

  const name = longFileName(title);
  downloadBlob(await canvasToBlob(canvas), name);
  return name;
}
