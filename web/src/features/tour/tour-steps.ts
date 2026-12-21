import { TOUR_SAMPLE_ID } from "./sampleTopic";

export type TourPlacement = "bottom" | "top";

export interface TourStep {
  id: string;
  /** 该步需要展示的路由（不含查询串） */
  route: string;
  /** 目标元素的稳定锚点：data-tour 属性选择器 */
  selector: string;
  title: string;
  /** 这里是什么、在界面哪一块 */
  summary: string;
  /** 用户可以怎么做 */
  action: string;
  placement?: TourPlacement;
}

const SAMPLE_ROUTE = `/topic/${TOUR_SAMPLE_ID}`;

/** 9 步使用向导：每步都指向真实界面位置，话题相关步骤统一使用内置离线示例话题 */
export const TOUR_STEPS: TourStep[] = [
  {
    id: "ask",
    route: "/",
    selector: '[data-tour="ask-box"]',
    title: "从这里画一篇新的",
    summary: "左栏是提问与列表，最上面的「画新的」永远开一篇新话题，不碰当前打开的内容。",
    action: "在「画新的」输入框写下问题，按 Ctrl+Enter 或点「画给我看」，通常 20 到 60 秒生成。",
  },
  {
    id: "canvas",
    route: SAMPLE_ROUTE,
    selector: '[data-tour="canvas"]',
    title: "中间是概念画布",
    summary: "这里打开的是一篇内置示例话题：节点和连线会随着讲解一页页显影，下面是翻页、全图、专注和导出。",
    action: "点「下一步」或按 PageDown 翻页；按 F 进入专注模式，Esc 退出；右上角「导出」可存 PNG、SVG 或竖拼长图。",
  },
  {
    id: "explain",
    route: SAMPLE_ROUTE,
    selector: '[data-tour="explain"]',
    title: "右边是当前页的讲解",
    summary: "正文支持 Markdown 与 LaTeX 公式，要点列在正文下方，底部是一条 学 / 验 / 测 / 记 / 复 的闭环条。",
    action: "读正文和要点；闭环条上的五个标签点一下就能跳到对应动作，质量徽章显示已核验或已修订。",
  },
  {
    id: "followup",
    route: SAMPLE_ROUTE,
    selector: '[data-tour="followup"]',
    title: "追问只作用于当前这篇",
    summary: "左栏下方是追问输入框，回答会合并进当前图并长出新页，时间线 Q1 / Q2 / Q3 记录每一次追问。",
    action: "输入追问后按 Enter 发送，Shift+Enter 换行；点时间线里的一条可以只看那一问带来的改动。",
  },
  {
    id: "quiz",
    route: SAMPLE_ROUTE,
    selector: '[data-tour="quiz-button"]',
    title: "读完点「自测」",
    summary: "自测先让你自由回忆，再逐题作答；提交后自动评分并指出漏了什么，模型不可用时可自评覆盖。",
    action: "点「自测」开始答题；答完后可按表现自动排下次复习，也可以到「复习」页手动改期。",
  },
  {
    id: "rebuild",
    route: SAMPLE_ROUTE,
    selector: '[data-tour="loop-bar"]',
    title: "合上讲义，重建一遍",
    summary: "底部闭环条是「学 · 验 · 测 · 记 · 复」：当前页读完后点「验」做随堂检验，整篇读完点「重建」闭卷写要点，再点「讲一遍」把内容讲给外行听。",
    action: "先点「验」看这一页是否真懂；再点「重建」逐页回忆（漏点会自动记成疑点）；最后点「讲一遍」，模型会扮听众追问并报出缺口。低分与缺口都进疑点列表。",
  },
  {
    id: "doubts",
    route: SAMPLE_ROUTE,
    selector: '[data-tour="doubt-button"]',
    title: "疑点会留成待办",
    summary: "模型不确定、核查问题、自测低分和手动标记都会记进「疑点」，状态从未决到追查中再到已解决。",
    action: "点「疑点」查看列表并追查；关闭为已解决时必须写结论，还有未决疑点时话题不算已掌握。",
  },
  {
    id: "systems",
    route: "/systems",
    selector: '[data-tour="systems-create"]',
    title: "到「体系」搭一张学习地图",
    summary: "输入一个领域，模型会拆出 8 到 16 个概念和依赖关系，按前置顺序从左到右排列，边框颜色表示掌握度。",
    action: "在「新建体系」填领域与目标；生成后点未学节点会现生成讲解，点已学节点直接打开话题。",
  },
  {
    id: "dashboard",
    route: "/dashboard",
    selector: '[data-tour="dashboard-stats"]',
    title: "看板与设置",
    summary: "看板汇总话题、页数、待复习、质检与标签分布，还能生成周报、复检、备份与清理回收站。",
    action: "要改生成、评分、核查或复盘节奏时点顶栏「设置」；写笔记在讲解区点「笔记」，换主题在顶栏月亮或太阳图标。",
  },
];
