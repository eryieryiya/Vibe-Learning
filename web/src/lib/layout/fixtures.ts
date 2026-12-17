import type { CanvasSpec } from "@/types/topic";

/**
 * 布局测试用的固定 spec：三列七节点，覆盖四种连线走向
 * （同列绕行、回指上拱、从左到右 S 形、跨两列容易穿框），以及带 / 不带标签的边。
 */
export const SPEC: CanvasSpec = {
  title: "为什么天空是蓝色的",
  summary: "阳光被空气分子散射，波长越短散得越厉害。",
  tags: ["物理"],
  quiz: [],
  nodes: [
    { id: "sun", label: "太阳光", plain: "白光", tone: "input", rank: 0, order: 0 },
    { id: "air", label: "空气分子", plain: "氮气与氧气", tone: "main", rank: 1, order: 0 },
    { id: "scatter", label: "瑞利散射", plain: "强度反比于波长四次方", tone: "main", rank: 1, order: 1 },
    { id: "blue", label: "蓝光散得最多", plain: "", tone: "output", rank: 2, order: 0 },
    { id: "sky", label: "天空是蓝的", plain: "四面八方来的蓝光", tone: "output", rank: 2, order: 1 },
    { id: "red", label: "红光穿过去", plain: "傍晚的夕阳", tone: "warn", rank: 2, order: 2 },
    { id: "eye", label: "眼睛", plain: "", tone: "none", rank: 3, order: 0 },
  ],
  edges: [
    { from: "sun", to: "air", label: "照进来" },
    { from: "air", to: "scatter", label: "撞上" },
    { from: "scatter", to: "blue", label: "波长越短越强" },
    { from: "scatter", to: "red", label: "波长长" },
    { from: "blue", to: "sky", label: "" },
    { from: "sky", to: "eye", label: "看到" },
    { from: "red", to: "sun", label: "回指" },
    { from: "air", to: "blue", label: "跨两列" },
    { from: "sky", to: "blue", label: "回指同列" },
  ],
  steps: [
    { caption: "阳光", focus: ["sun"], detail: "太阳光是白光。", points: [] },
    { caption: "撞上空气", focus: ["air", "scatter"], detail: "空气分子把光散开。", points: [] },
    { caption: "蓝光最多", focus: ["blue"], detail: "短波散射更强。", points: [] },
    { caption: "红光穿过去", focus: ["red"], detail: "长波几乎不散。", points: [] },
    { caption: "天空是蓝的", focus: ["sky", "eye"], detail: "蓝光从四面八方进眼睛。", points: [] },
  ],
};

/** 结构相同、对象不同（字段写入顺序也反着来）的另一份：用来验证同构同图 */
export function cloneSpec(spec: CanvasSpec): CanvasSpec {
  const reverse = <T extends object>(value: T): T => {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).reverse()) {
      out[key] = (value as Record<string, unknown>)[key];
    }
    return out as T;
  };
  return reverse({
    ...spec,
    nodes: spec.nodes.map((n) => reverse({ ...n })),
    edges: spec.edges.map((e) => reverse({ ...e })),
    steps: spec.steps.map((s) => reverse({ ...s })),
  });
}

/** 不给 rank / order 的 spec：层级与列内顺序要靠连线与出现先后推出来 */
export const SPEC_NO_RANK: CanvasSpec = {
  title: "三段论",
  summary: "",
  tags: [],
  quiz: [],
  nodes: [
    { id: "a", label: "人都会死", plain: "" },
    { id: "b", label: "苏格拉底是人", plain: "" },
    { id: "c", label: "苏格拉底会死", plain: "" },
    { id: "d", label: "孤立的旁注", plain: "" },
  ],
  edges: [
    { from: "a", to: "b", label: "" },
    { from: "b", to: "c", label: "" },
  ],
  steps: [
    { caption: "一", focus: ["a"], detail: "", points: [] },
    { caption: "二", focus: ["b"], detail: "", points: [] },
    { caption: "三", focus: ["c"], detail: "", points: [] },
  ],
};
