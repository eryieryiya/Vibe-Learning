import { describe, expect, it } from "vitest";
import {
  CARD_GAP,
  computeSpotlightLayout,
  HOLE_PADDING,
  toBox,
  VIEWPORT_MARGIN,
} from "./tour-layout";

const viewport = { w: 1200, h: 800 };
const card = { w: 360, h: 220 };

describe("computeSpotlightLayout", () => {
  it("高亮框向外扩 8px，提示卡默认放在下方居中", () => {
    const layout = computeSpotlightLayout({ x: 400, y: 300, w: 200, h: 100 }, viewport, card);

    expect(layout.hole).toEqual({
      x: 400 - HOLE_PADDING,
      y: 300 - HOLE_PADDING,
      w: 200 + HOLE_PADDING * 2,
      h: 100 + HOLE_PADDING * 2,
    });
    expect(layout.card.placement).toBe("bottom");
    expect(layout.card.top).toBe(layout.hole.y + layout.hole.h + CARD_GAP);
    expect(layout.card.left).toBe(layout.hole.x + layout.hole.w / 2 - card.w / 2);
  });

  it("下方空间不足时翻到上方", () => {
    const target = { x: 400, y: 680, w: 200, h: 80 };
    const layout = computeSpotlightLayout(target, viewport, card);

    expect(layout.card.placement).toBe("top");
    expect(layout.card.top).toBe(layout.hole.y - CARD_GAP - card.h);
    expect(layout.card.top).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
  });

  it("靠右时水平夹回视口内", () => {
    const layout = computeSpotlightLayout({ x: 1080, y: 300, w: 120, h: 80 }, viewport, card);

    expect(layout.card.left).toBe(viewport.w - card.w - VIEWPORT_MARGIN);
    expect(layout.card.left + card.w).toBeLessThanOrEqual(viewport.w - VIEWPORT_MARGIN);
  });

  it("靠左时水平夹回视口内", () => {
    const layout = computeSpotlightLayout({ x: 0, y: 300, w: 40, h: 80 }, viewport, card);

    expect(layout.card.left).toBe(VIEWPORT_MARGIN);
  });

  it("目标贴边或部分移出视口时高亮框夹在视口内", () => {
    const layout = computeSpotlightLayout({ x: -20, y: -10, w: 100, h: 60 }, viewport, card);

    expect(layout.hole.x).toBe(0);
    expect(layout.hole.y).toBe(0);
    expect(layout.hole.w).toBe(88);
    expect(layout.hole.h).toBe(58);
    expect(layout.card.top).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
  });

  it("视口比提示卡还小时仍返回合法坐标", () => {
    const layout = computeSpotlightLayout({ x: 10, y: 10, w: 100, h: 80 }, { w: 300, h: 200 }, card);

    expect(layout.card.left).toBe(VIEWPORT_MARGIN);
    expect(layout.card.top).toBe(VIEWPORT_MARGIN);
  });

  it("上下都放不下时选空间更大的一侧并夹回视口", () => {
    const target = { x: 400, y: 200, w: 200, h: 300 };
    const layout = computeSpotlightLayout(target, { w: 1200, h: 600 }, card);

    expect(layout.card.top).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
    expect(layout.card.top + card.h).toBeLessThanOrEqual(600 - VIEWPORT_MARGIN);
    expect(["top", "bottom"]).toContain(layout.card.placement);
  });

  it("toBox 把 DOMRect 转成左上角坐标与宽高", () => {
    const rect = { left: 12, top: 34, width: 56, height: 78 } as DOMRect;
    expect(toBox(rect)).toEqual({ x: 12, y: 34, w: 56, h: 78 });
  });
});
