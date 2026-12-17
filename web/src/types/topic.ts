import type { SpecEdge, SpecNode, SpecStep, TopicSpec } from "@/types/common";

/**
 * 话题工作台（画布）专用类型。
 * 布局与绘制纯函数（src/lib/layout）只吃这里定义的结构，不碰 DOM，也不碰 store。
 */

/** 画布上的节点：spec 节点 + 「生成中」虚线标记（体系地图也会用到） */
export interface CanvasNode extends SpecNode {
  pending?: boolean;
}

/** 画布吃的 spec：TopicSpec 的结构化版本，节点带 pending */
export interface CanvasSpec extends Omit<TopicSpec, "nodes" | "edges" | "steps"> {
  nodes: CanvasNode[];
  edges: SpecEdge[];
  steps: SpecStep[];
}

/** 节点语气：沿用旧 TONE 的语义键 */
export type ToneKey =
  | "main"
  | "input"
  | "output"
  | "warn"
  | "none"
  | "fresh"
  | "weak"
  | "learning"
  | "mastered"
  | "pending";

export interface ToneColors {
  fill: string;
  stroke: string;
  ink: string;
}

/** 一次绘制用到的全部颜色：屏幕上用 CSS 变量，导出时用解析后的实色 */
export interface CanvasPalette {
  background: string;
  tone: Record<ToneKey, ToneColors>;
  edge: string;
  edgeHot: string;
  arrow: string;
  arrowHot: string;
  labelInk: string;
  labelHalo: string;
  plainInk: string;
  badgeInk: string;
}

export interface NodeBox {
  w: number;
  h: number;
}

export interface NodePos {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

export type Point = [number, number];

export interface LayoutResult {
  pos: Record<string, NodePos>;
  W: number;
  H: number;
}

export interface ViewBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EdgeLabel {
  text: string;
  x: number;
  y: number;
  w: number;
  hh: number;
}

/** 一条连线的全部几何：与「哪一页可见」无关，所以翻页时连线不会跳 */
export interface EdgeRoute {
  index: number;
  from: string;
  to: string;
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  c1: Point;
  c2: Point;
  /** 三次贝塞尔路径数据：M sx,sy C c1 c2 ex,ey */
  d: string;
  label: EdgeLabel | null;
}

export interface EdgeShape extends EdgeRoute {
  hot: boolean;
}

export interface NodeShape {
  id: string;
  label: string;
  plain: string;
  tone: ToneKey;
  pending: boolean;
  hot: boolean;
  /** 第一次被 focus 到的先后序号（1 起），只在 hot 时画角标 */
  firstSeen?: number;
  /** 追问新增的节点带它来自第几问（t2、t3…） */
  origin?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

/** 画布的视图状态：第几页、是否全图、是否只看某一问的改动 */
export interface CanvasView {
  /** 页下标，从 0 开始 */
  step: number;
  allMode: boolean;
  turnFocus: string | null;
}

export interface CanvasVisibility {
  visible: Set<string>;
  current: Set<string>;
  firstSeen: Record<string, number>;
}

export interface CanvasModel {
  W: number;
  H: number;
  viewBox: ViewBox;
  nodes: NodeShape[];
  edges: EdgeShape[];
  /** 每个节点第一次被 focus 到的先后序号 */
  firstSeen: Record<string, number>;
  /** 页数（steps.length） */
  pages: number;
}

/** 导出长图时每页一张的素材 */
export interface LongShot {
  markup: string;
  w: number;
  h: number;
  caption: string;
}
