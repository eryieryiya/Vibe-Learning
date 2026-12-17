import type { TourPlacement } from "./tour-steps";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ViewportSize {
  w: number;
  h: number;
}

export interface CardSize {
  w: number;
  h: number;
}

export interface SpotlightLayout {
  /** 页面上被镂空高亮的目标框 */
  hole: Box;
  /** 提示卡在视口里的位置 */
  card: {
    left: number;
    top: number;
    placement: TourPlacement;
  };
}

/** 高亮框相对目标元素向外扩的留白 */
export const HOLE_PADDING = 8;
/** 提示卡与高亮框之间的间距 */
export const CARD_GAP = 14;
/** 提示卡与视口边缘的最小安全距离 */
export const VIEWPORT_MARGIN = 12;

/** DOMRect 或手工矩形 → 统一的左上角坐标加宽高 */
export function toBox(rect: Pick<DOMRect, "left" | "top" | "width" | "height">): Box {
  return { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
}

/**
 * 根据目标框、视口和提示卡尺寸算出聚光灯布局：
 * - 高亮框向外扩 8px 并夹在视口内；
 * - 提示卡优先放在高亮框下方，下方空间不足时翻到上方；
 * - 上下都不足时选空间更大的一侧并夹回视口；
 * - 水平方向居中于高亮框并夹回视口。
 */
export function computeSpotlightLayout(
  target: Box,
  viewport: ViewportSize,
  card: CardSize,
): SpotlightLayout {
  const rawX = target.x - HOLE_PADDING;
  const rawY = target.y - HOLE_PADDING;
  const holeX = Math.max(0, rawX);
  const holeY = Math.max(0, rawY);
  const holeRight = Math.min(viewport.w, rawX + target.w + HOLE_PADDING * 2);
  const holeBottom = Math.min(viewport.h, rawY + target.h + HOLE_PADDING * 2);
  const hole: Box = {
    x: holeX,
    y: holeY,
    w: Math.max(0, holeRight - holeX),
    h: Math.max(0, holeBottom - holeY),
  };

  const belowTop = hole.y + hole.h + CARD_GAP;
  const aboveTop = hole.y - CARD_GAP - card.h;
  const fitsBelow = belowTop + card.h <= viewport.h - VIEWPORT_MARGIN;
  const fitsAbove = aboveTop >= VIEWPORT_MARGIN;

  let placement: TourPlacement = "bottom";
  if (!fitsBelow) {
    if (fitsAbove) {
      placement = "top";
    } else {
      const roomBelow = viewport.h - VIEWPORT_MARGIN - belowTop;
      const roomAbove = hole.y - CARD_GAP - VIEWPORT_MARGIN;
      placement = roomAbove > roomBelow ? "top" : "bottom";
    }
  }

  const maxTop = Math.max(VIEWPORT_MARGIN, viewport.h - card.h - VIEWPORT_MARGIN);
  const wantedTop = placement === "top" ? aboveTop : belowTop;
  const top = Math.min(Math.max(VIEWPORT_MARGIN, wantedTop), maxTop);

  const maxLeft = Math.max(VIEWPORT_MARGIN, viewport.w - card.w - VIEWPORT_MARGIN);
  const wantedLeft = hole.x + hole.w / 2 - card.w / 2;
  const left = Math.min(Math.max(VIEWPORT_MARGIN, wantedLeft), maxLeft);

  return { hole, card: { left, top, placement } };
}
