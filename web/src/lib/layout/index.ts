/**
 * 画布布局与绘制的纯函数入口。
 * 全部从旧 js/render.js 平移而来，不碰 DOM：同一个输入永远得到同一个输出。
 */
export { toArr, nodeBox, computeRanks, layout, anchor } from "./geometry";
export { cubicAt, tangentAt, computeEdgeRoutes } from "./edges";
export { firstSeenOrder, computeVisibility, computeViewBox } from "./view";
export { buildCanvasModel, pageLabel, captionOf } from "./model";
export { svgMarkup, svgDocument, escapeXml } from "./svg";
export { sanitizeFileBase, exportFileName, longFileName, buildLongShots } from "./export";
export {
  TONE_KEYS,
  TONE_LIGHT,
  TONE_DARK,
  CSS_PALETTE,
  LIGHT_PALETTE,
  DARK_PALETTE,
  paletteForTheme,
  toneOf,
} from "./tone";
export * from "./metrics";
