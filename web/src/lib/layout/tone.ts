import type { CanvasNode, CanvasPalette, ToneColors, ToneKey } from "@/types/topic";

/**
 * 节点语气配色。
 *
 * 语义与旧 js/render.js 的 TONE 一一对应；浅色值就是旧表里的实色，
 * 深色值按同一色相重配：底色压暗、描边提亮、文字用亮墨色，避免「浅底白字」。
 * 屏幕上用 CSS 变量（features/topic/canvas.css 里定义），导出时用下面的实色表。
 */

export const TONE_KEYS: readonly ToneKey[] = [
  "main",
  "input",
  "output",
  "warn",
  "none",
  "fresh",
  "weak",
  "learning",
  "mastered",
  "pending",
];

/** 浅色主题：与旧 TONE 逐项一致 */
export const TONE_LIGHT: Record<ToneKey, ToneColors> = {
  main: { fill: "#eef6f4", stroke: "#2f6f61", ink: "#1f4f45" },
  input: { fill: "#fdf3e7", stroke: "#b6653a", ink: "#8a4a26" },
  output: { fill: "#eef1fb", stroke: "#4457a8", ink: "#33418a" },
  warn: { fill: "#fdeeee", stroke: "#b23b3b", ink: "#8f2c2c" },
  none: { fill: "#f6f4ef", stroke: "#b9b2a6", ink: "#6b6358" },
  fresh: { fill: "#eef4fb", stroke: "#3f6ea8", ink: "#2c4d78" },
  weak: { fill: "#fdeeee", stroke: "#b23b3b", ink: "#8f2c2c" },
  learning: { fill: "#fdf3e7", stroke: "#b6653a", ink: "#8a4a26" },
  mastered: { fill: "#eef6f4", stroke: "#2f6f61", ink: "#1f4f45" },
  pending: { fill: "#fbf8ef", stroke: "#c2a24a", ink: "#7a6420" },
};

/** 深色主题：同色相，底暗、边亮、字亮 */
export const TONE_DARK: Record<ToneKey, ToneColors> = {
  main: { fill: "#1b2b27", stroke: "#5fa593", ink: "#d3ebe4" },
  input: { fill: "#2d2119", stroke: "#d18b5d", ink: "#f3d9c6" },
  output: { fill: "#1d2234", stroke: "#8094d9", ink: "#d6def7" },
  warn: { fill: "#2f1d1c", stroke: "#da766f", ink: "#f6d2ce" },
  none: { fill: "#25231f", stroke: "#8f887b", ink: "#cdc6ba" },
  fresh: { fill: "#1b2532", stroke: "#70a0d1", ink: "#d2e2f2" },
  weak: { fill: "#2f1d1c", stroke: "#da766f", ink: "#f6d2ce" },
  learning: { fill: "#2d2119", stroke: "#d18b5d", ink: "#f3d9c6" },
  mastered: { fill: "#1b2b27", stroke: "#5fa593", ink: "#d3ebe4" },
  pending: { fill: "#2b2718", stroke: "#d9be6d", ink: "#f0e2b6" },
};

function toneVars(key: ToneKey): ToneColors {
  return {
    fill: `var(--tone-${key}-fill)`,
    stroke: `var(--tone-${key}-stroke)`,
    ink: `var(--tone-${key}-ink)`,
  };
}

/** 屏幕绘制用：全部走 CSS 变量，主题切换不用重算布局 */
export const CSS_PALETTE: CanvasPalette = {
  background: "var(--canvas-surface)",
  tone: {
    main: toneVars("main"),
    input: toneVars("input"),
    output: toneVars("output"),
    warn: toneVars("warn"),
    none: toneVars("none"),
    fresh: toneVars("fresh"),
    weak: toneVars("weak"),
    learning: toneVars("learning"),
    mastered: toneVars("mastered"),
    pending: toneVars("pending"),
  },
  edge: "var(--canvas-edge)",
  edgeHot: "var(--canvas-edge-hot)",
  arrow: "var(--canvas-arrow)",
  arrowHot: "var(--canvas-arrow-hot)",
  labelInk: "var(--canvas-label-ink)",
  labelHalo: "var(--canvas-label-halo)",
  plainInk: "var(--canvas-plain-ink)",
  badgeInk: "var(--canvas-badge-ink)",
};

export const LIGHT_PALETTE: CanvasPalette = {
  background: "#fcfaf6",
  tone: TONE_LIGHT,
  edge: "#c6bcb1",
  edgeHot: "#7fb3a5",
  arrow: "#a99f94",
  arrowHot: "#2f6f61",
  labelInk: "#4a4038",
  labelHalo: "#fcfaf6",
  plainInk: "#7b7268",
  badgeInk: "#ffffff",
};

export const DARK_PALETTE: CanvasPalette = {
  background: "#1d1c19",
  tone: TONE_DARK,
  edge: "#4b463e",
  edgeHot: "#5fa593",
  arrow: "#6f695f",
  arrowHot: "#7cc0ae",
  labelInk: "#d6cfc3",
  labelHalo: "#1d1c19",
  plainInk: "#a59e92",
  badgeInk: "#171614",
};

/** 导出用：按当前主题取实色表 */
export function paletteForTheme(theme: "light" | "dark"): CanvasPalette {
  return theme === "dark" ? DARK_PALETTE : LIGHT_PALETTE;
}

function isToneKey(value: unknown): value is ToneKey {
  return typeof value === "string" && (TONE_KEYS as readonly string[]).includes(value);
}

/** 节点语气：pending 优先，其次是模型给的 tone，没给或给错都落回 main（与旧代码一致） */
export function toneOf(node: Pick<CanvasNode, "tone" | "pending">): ToneKey {
  if (node.pending) return "pending";
  return isToneKey(node.tone) ? node.tone : "main";
}
