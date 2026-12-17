/**
 * 画布的绘制常量：屏幕组件与导出字符串共用同一份，避免两边画出来不一样。
 * 数值与旧 js/render.js + css/app.css 一致，只有节点圆角按设计 token 收到 10px。
 */

export const NODE_RADIUS = 10;
export const NODE_STROKE = 1;
export const NODE_STROKE_HOT = 2;
export const NODE_OPACITY_HOT = 1;
export const NODE_OPACITY_DIM = 0.42;

export const EDGE_WIDTH = 1.4;
export const EDGE_WIDTH_HOT = 2.2;
export const EDGE_OPACITY_HOT = 1;
export const EDGE_OPACITY_DIM = 0.45;

export const PENDING_DASH = "6 4";

export const NODE_LABEL_SIZE = 16;
export const NODE_LABEL_WEIGHT = 600;
export const NODE_PLAIN_SIZE = 12.5;
export const EDGE_LABEL_SIZE = 13.5;
export const EDGE_LABEL_WEIGHT_HOT = 600;
export const EDGE_LABEL_WEIGHT = 400;

export const BADGE_RADIUS = 9.5;
export const BADGE_OFFSET_X = 6;
export const BADGE_OFFSET_Y = 7;
export const BADGE_TEXT_DY = 11;
export const BADGE_SIZE = 11;
export const BADGE_WEIGHT = 600;

/** 有 plain 时主标题上移一行 */
export const PLAIN_LABEL_DY = 29;
export const PLAIN_SUB_DY = 48;

/** 标签描边光晕：盖住连线，文字才看得清 */
export const LABEL_HALO_WIDTH = 5;

/** 导出文件里用的字体栈：只用系统字体，不引外部资源 */
export const EXPORT_FONT_FAMILY = "'PingFang SC','Microsoft YaHei',sans-serif";

/** 箭头标记的 id（导出文件里用；屏幕上用 useId 生成，避免与页面里别的图撞 id） */
export const MARKER_ID = "ar";
export const MARKER_ID_HOT = "ar-hot";

/** 主标题的基线 y：有 plain 时固定在第一行，否则垂直居中 */
export function nodeLabelY(node: { y: number; h: number; plain: string }): number {
  return node.y + (node.plain ? PLAIN_LABEL_DY : node.h / 2 + 5);
}

/** plain 副标题的基线 y */
export function nodePlainY(node: { y: number }): number {
  return node.y + PLAIN_SUB_DY;
}
