import type { TopicRecord, TopicSpec } from "@/types/common";

/** 向导专用示例话题的固定 id，不写入后端，也不出现在话题列表里 */
export const TOUR_SAMPLE_ID = "__tour_sample__";

/**
 * 前端内置的离线示例话题：第一次使用、后端还没有话题时，向导也能在真实工作台里
 * 高亮画布、讲解区、闭环条、追问框、自测与疑点按钮。每次调用都返回一份新对象。
 */
export function createTourSampleTopic(): TopicRecord {
  const spec: TopicSpec = {
    title: "为什么天空是蓝的",
    summary: "太阳光进入大气后，空气分子把短波长的蓝光散射得更强。",
    tags: ["物理", "光学"],
    nodes: [
      {
        id: "sun",
        label: "太阳光",
        plain: "混合各色光",
        tone: "input",
        rank: 0,
        order: 0,
      },
      {
        id: "air",
        label: "空气分子",
        plain: "氮气与氧气",
        tone: "main",
        rank: 1,
        order: 0,
      },
      {
        id: "scatter",
        label: "瑞利散射",
        plain: "波长短散射强",
        tone: "main",
        rank: 1,
        order: 1,
      },
      {
        id: "blue",
        label: "蓝光散射强",
        plain: "约红光的五倍",
        tone: "output",
        rank: 2,
        order: 0,
      },
      {
        id: "sky",
        label: "天空呈蓝色",
        plain: "四面八方来的蓝光",
        tone: "output",
        rank: 2,
        order: 1,
      },
      {
        id: "red",
        label: "红光穿得远",
        plain: "傍晚留下暖色",
        tone: "warn",
        rank: 2,
        order: 2,
      },
    ],
    edges: [
      { from: "sun", to: "air", label: "照射" },
      { from: "air", to: "scatter", label: "碰撞" },
      { from: "scatter", to: "blue", label: "短波更强" },
      { from: "scatter", to: "red", label: "长波较弱" },
      { from: "blue", to: "sky", label: "散射到眼睛" },
      { from: "red", to: "sky", label: "夕阳偏红" },
    ],
    steps: [
      {
        caption: "太阳光进入大气",
        focus: ["sun", "air"],
        detail:
          "太阳发出的白光包含各种波长的光。它进入大气时，会遇到大量氮气和氧气分子。这些分子的尺寸远小于可见光波长，会把光向四面八方散射。\n\n散射的强弱与波长有关，大致满足 $I \\propto 1/\\lambda^4$：波长缩短一半，散射强度约增强到十六倍。",
        points: [
          "太阳光是混合各色光的白光",
          "空气分子尺寸远小于可见光波长",
          "散射强度随波长变短迅速增大",
        ],
      },
      {
        caption: "空气分子散射阳光",
        focus: ["air", "scatter"],
        detail:
          "这种由远小于波长的分子引起的散射叫瑞利散射。分子吸收了部分光能，再把它向各个方向重新辐射出去。\n\n蓝光的波长约 450 纳米，红光的波长约 700 纳米。按四次方反比估算，蓝光的散射强度大约是红光的五倍，因此天空中的蓝光更容易被散射到各个方向。",
        points: [
          "瑞利散射发生在分子尺度",
          "蓝光波长比红光短",
          "蓝光的散射强度明显更高",
        ],
      },
      {
        caption: "蓝光被散射得最多",
        focus: ["scatter", "blue", "red"],
        detail:
          "阳光穿过大气时，蓝光被散射得更多，于是从天空各个方向都有蓝光进入眼睛。红光的散射较弱，大部分会沿着原来的方向继续前进。\n\n这也是傍晚的太阳偏红的原因：阳光斜穿大气，路径更长，蓝光在路上被散射掉得更多，剩下红光和橙光到达地面。",
        points: [
          "天空的蓝光来自被散射的阳光",
          "红光散射弱，穿透力更强",
          "傍晚光程变长，剩下暖色光",
        ],
      },
      {
        caption: "抬头看到蓝色天空",
        focus: ["sky", "blue", "red"],
        detail:
          "白天抬头看天，视线指向没有太阳直射的天空区域，看到的蓝光来自沿途空气分子散射的阳光。天空越清澈，散射越干净，蓝色越明显。\n\n云层由水滴组成，尺寸远大于可见光波长，对各个波长散射得差不多，所以云看起来是白色或灰色的。",
        points: [
          "视线方向上的散射光决定天空颜色",
          "云滴对各色光散射接近，呈白或灰",
          "大气厚度和颗粒物会影响天空色调",
        ],
      },
    ],
    quiz: [
      {
        q: "为什么天空在白天的散射光整体偏蓝？",
        a: "空气分子对短波长光的散射更强。蓝光波长比红光短，按瑞利散射规律散射强度更高，所以从天空各个方向进入眼睛的光中蓝光占优势。",
      },
      {
        q: "傍晚的太阳为什么看起来偏红？",
        a: "傍晚阳光斜穿大气，路径更长。蓝光在路上被空气分子散射掉得更多，剩下红光和橙光到达地面，所以太阳与天空呈现暖色。",
      },
    ],
  };

  return {
    v: 2,
    id: TOUR_SAMPLE_ID,
    question: "为什么天空是蓝的？",
    createdAt: 1767225600,
    updatedAt: 1767225600,
    tags: ["物理", "光学"],
    spec,
    turns: [],
    edits: [],
    reviews: [],
    intervalDays: 1,
    nextReviewAt: 0,
    myNote: "",
    doubts: [],
    quality: {
      status: "pass",
      verdict: "示例正文已通过内置核查",
      scores: { accuracy: 5, depth: 4, clarity: 5 },
      at: 1767225600,
    },
  };
}
