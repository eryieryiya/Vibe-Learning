import { describe, expect, it } from "vitest";
import { createTourSampleTopic, TOUR_SAMPLE_ID } from "./sampleTopic";
import { TOUR_STEPS } from "./tour-steps";

describe("使用向导步骤配置", () => {
  it("共 9 步，每步都有唯一 id、路由、锚点与清晰文案", () => {
    expect(TOUR_STEPS).toHaveLength(9);
    expect(new Set(TOUR_STEPS.map((step) => step.id)).size).toBe(9);
    for (const step of TOUR_STEPS) {
      expect(step.route.startsWith("/")).toBe(true);
      expect(step.selector).toMatch(/^\[data-tour="[a-z-]+"\]$/);
      expect(step.title.trim().length).toBeGreaterThan(0);
      expect(step.summary.trim().length).toBeGreaterThan(0);
      expect(step.action.trim().length).toBeGreaterThan(0);
    }
  });

  it("话题相关步骤统一指向内置示例话题，其余步骤覆盖首页、体系与看板", () => {
    const routes = TOUR_STEPS.map((step) => step.route);
    expect(routes[0]).toBe("/");
    expect(routes.slice(1, 7).every((route) => route === `/topic/${TOUR_SAMPLE_ID}`)).toBe(true);
    expect(routes[7]).toBe("/systems");
    expect(routes[8]).toBe("/dashboard");

    const selectors = TOUR_STEPS.map((step) => step.selector);
    expect(selectors).toContain('[data-tour="ask-box"]');
    expect(selectors).toContain('[data-tour="canvas"]');
    expect(selectors).toContain('[data-tour="explain"]');
    expect(selectors).toContain('[data-tour="followup"]');
    expect(selectors).toContain('[data-tour="quiz-button"]');
    expect(selectors).toContain('[data-tour="doubt-button"]');
    expect(selectors).toContain('[data-tour="loop-bar"]');
    expect(selectors).toContain('[data-tour="systems-create"]');
    expect(selectors).toContain('[data-tour="dashboard-stats"]');
  });
});

describe("内置离线示例话题", () => {
  it("有固定 id、4 页正文、要点与自测题", () => {
    const topic = createTourSampleTopic();
    expect(topic.id).toBe(TOUR_SAMPLE_ID);
    expect(topic.spec.title).toBe("为什么天空是蓝的");
    expect(topic.spec.steps).toHaveLength(4);
    expect(topic.spec.quiz.length).toBeGreaterThanOrEqual(2);
    for (const step of topic.spec.steps) {
      expect(step.caption.trim().length).toBeGreaterThan(0);
      expect(step.detail.trim().length).toBeGreaterThan(20);
      expect(step.points.length).toBeGreaterThan(0);
    }
  });

  it("节点、连线与每页 focus 引用一致", () => {
    const topic = createTourSampleTopic();
    const ids = new Set(topic.spec.nodes.map((node) => node.id));
    expect(ids.size).toBeGreaterThanOrEqual(4);
    for (const edge of topic.spec.edges) {
      expect(ids.has(edge.from)).toBe(true);
      expect(ids.has(edge.to)).toBe(true);
    }
    for (const step of topic.spec.steps) {
      expect(step.focus.length).toBeGreaterThan(0);
      for (const id of step.focus) expect(ids.has(id)).toBe(true);
    }
  });

  it("每次调用返回独立对象，修改不影响下一次加载", () => {
    const a = createTourSampleTopic();
    const b = createTourSampleTopic();
    a.spec.title = "被改了";
    expect(b.spec.title).toBe("为什么天空是蓝的");
  });
});
