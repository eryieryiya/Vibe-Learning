import type { CanvasModel, CanvasPalette } from "@/types/topic";
import {
  BADGE_OFFSET_X,
  BADGE_OFFSET_Y,
  BADGE_RADIUS,
  BADGE_SIZE,
  BADGE_TEXT_DY,
  BADGE_WEIGHT,
  EDGE_LABEL_SIZE,
  EDGE_LABEL_WEIGHT,
  EDGE_LABEL_WEIGHT_HOT,
  EDGE_OPACITY_DIM,
  EDGE_OPACITY_HOT,
  EDGE_WIDTH,
  EDGE_WIDTH_HOT,
  EXPORT_FONT_FAMILY,
  LABEL_HALO_WIDTH,
  MARKER_ID,
  MARKER_ID_HOT,
  NODE_LABEL_SIZE,
  NODE_LABEL_WEIGHT,
  NODE_OPACITY_DIM,
  NODE_OPACITY_HOT,
  NODE_PLAIN_SIZE,
  NODE_RADIUS,
  NODE_STROKE,
  NODE_STROKE_HOT,
  PENDING_DASH,
  nodeLabelY,
  nodePlainY,
} from "./metrics";

/**
 * 把画布模型画成一段独立的 SVG 字符串（导出用）。
 * 颜色全部来自传入的 palette（导出时是解析后的实色），样式全部内联，
 * 所以文件在任何地方打开都是同一张图，不依赖页面 CSS。
 */

export interface SvgMarkupOptions {
  /** 逻辑宽高；导出 PNG 时按它乘 2 倍 */
  width?: number;
  height?: number;
  /** 无障碍标题 */
  title?: string;
  /** 是否铺底色（导出需要，屏幕不需要） */
  background?: boolean;
}

export function escapeXml(text: string): string {
  return String(text).replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function marker(id: string, fill: string): string {
  return (
    `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9"` +
    ` orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${fill}"/></marker>`
  );
}

export function svgMarkup(
  model: CanvasModel,
  palette: CanvasPalette,
  options: SvgMarkupOptions = {},
): string {
  const { x, y, w, h } = model.viewBox;
  const size =
    options.width !== undefined && options.height !== undefined
      ? ` width="${options.width}" height="${options.height}"`
      : "";
  const aria = options.title ? ` aria-label="${escapeXml(options.title)}"` : "";

  let s =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}"${size} role="img"${aria}>` +
    `<defs>${marker(MARKER_ID, palette.arrow)}${marker(MARKER_ID_HOT, palette.arrowHot)}</defs>`;

  if (options.background !== false) {
    s += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${palette.background}"/>`;
  }

  for (const e of model.edges) {
    s +=
      `<g data-edge="${e.index}" data-from="${escapeXml(e.from)}" data-to="${escapeXml(e.to)}"` +
      ` opacity="${e.hot ? EDGE_OPACITY_HOT : EDGE_OPACITY_DIM}">` +
      `<path d="${e.d}" fill="none" stroke="${e.hot ? palette.edgeHot : palette.edge}"` +
      ` stroke-width="${e.hot ? EDGE_WIDTH_HOT : EDGE_WIDTH}"` +
      ` marker-end="url(#${e.hot ? MARKER_ID_HOT : MARKER_ID})"/>`;
    if (e.label) {
      s +=
        `<text class="edge-label" x="${e.label.x}" y="${e.label.y}" text-anchor="middle"` +
        ` font-family="${EXPORT_FONT_FAMILY}" font-size="${EDGE_LABEL_SIZE}"` +
        ` font-weight="${e.hot ? EDGE_LABEL_WEIGHT_HOT : EDGE_LABEL_WEIGHT}" fill="${palette.labelInk}"` +
        ` stroke="${palette.labelHalo}" stroke-width="${LABEL_HALO_WIDTH}" stroke-linejoin="round"` +
        ` style="paint-order:stroke">${escapeXml(e.label.text)}</text>`;
    }
    s += "</g>";
  }

  for (const n of model.nodes) {
    const t = palette.tone[n.tone];
    s +=
      `<g data-node="${escapeXml(n.id)}" opacity="${n.hot ? NODE_OPACITY_HOT : NODE_OPACITY_DIM}">` +
      `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="${NODE_RADIUS}"` +
      ` fill="${t.fill}" stroke="${t.stroke}" stroke-width="${n.hot ? NODE_STROKE_HOT : NODE_STROKE}"` +
      (n.pending ? ` stroke-dasharray="${PENDING_DASH}"` : "") +
      "/>";
    if (n.hot && n.firstSeen !== undefined) {
      s +=
        `<circle cx="${n.x + BADGE_OFFSET_X}" cy="${n.y + BADGE_OFFSET_Y}" r="${BADGE_RADIUS}" fill="${t.stroke}"/>` +
        `<text x="${n.x + BADGE_OFFSET_X}" y="${n.y + BADGE_TEXT_DY}" text-anchor="middle"` +
        ` font-family="${EXPORT_FONT_FAMILY}" font-size="${BADGE_SIZE}" font-weight="${BADGE_WEIGHT}"` +
        ` fill="${palette.badgeInk}">${n.firstSeen}</text>`;
    }
    s +=
      `<text class="node-label" x="${n.cx}" y="${nodeLabelY(n)}" text-anchor="middle" fill="${t.ink}"` +
      ` font-family="${EXPORT_FONT_FAMILY}" font-size="${NODE_LABEL_SIZE}" font-weight="${NODE_LABEL_WEIGHT}">` +
      `${escapeXml(n.label)}</text>`;
    if (n.plain) {
      s +=
        `<text class="node-plain" x="${n.cx}" y="${nodePlainY(n)}" text-anchor="middle"` +
        ` font-family="${EXPORT_FONT_FAMILY}" font-size="${NODE_PLAIN_SIZE}" fill="${palette.plainInk}">` +
        `${escapeXml(n.plain)}</text>`;
    }
    s += "</g>";
  }

  return `${s}</svg>`;
}

/** 带 XML 声明的完整 SVG 文件内容 */
export function svgDocument(model: CanvasModel, palette: CanvasPalette, options: SvgMarkupOptions = {}): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${svgMarkup(model, palette, options)}`;
}
