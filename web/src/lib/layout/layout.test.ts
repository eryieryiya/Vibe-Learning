import { describe, expect, it } from "vitest";
import {
  buildCanvasModel,
  buildLongShots,
  computeRanks,
  computeViewBox,
  computeVisibility,
  cubicAt,
  exportFileName,
  layout,
  longFileName,
  nodeBox,
  sanitizeFileBase,
} from "@/lib/layout";
import { cloneSpec, SPEC, SPEC_NO_RANK } from "@/lib/layout/fixtures";
import { LIGHT_PALETTE } from "@/lib/layout/tone";
import type { CanvasSpec, CanvasView, NodePos } from "@/types/topic";

function overlaps(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function rectOf(pos: NodePos): [number, number, number, number] {
  return [pos.cx - pos.w / 2, pos.cy - pos.h / 2, pos.w, pos.h];
}

describe("分层布局", () => {
  it("同一份 spec 重复算结果逐位相同", () => {
    expect(layout(SPEC)).toEqual(layout(SPEC));
  });

  it("同构同图：字段顺序不同、对象不同，坐标与模型一致", () => {
    const a = layout(SPEC);
    const b = layout(cloneSpec(SPEC));
    expect(b.pos).toEqual(a.pos);
    expect(b.W).toBe(a.W);
    expect(b.H).toBe(a.H);
    const view: CanvasView = { step: 0, allMode: true, turnFocus: null };
    expect(buildCanvasModel(cloneSpec(SPEC), view)).toEqual(buildCanvasModel(SPEC, view));
  });

  it("同列不重叠，列从左到右按 rank 递增", () => {
    const { pos } = layout(SPEC);
    const ids = Object.keys(pos);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const [ax, ay, aw, ah] = rectOf(pos[ids[i]]);
        const [bx, by, bw, bh] = rectOf(pos[ids[j]]);
        expect(overlaps(ax, ay, aw, ah, bx, by, bw, bh)).toBe(false);
      }
    }
    const rank = computeRanks(SPEC);
    for (const a of SPEC.nodes) {
      for (const b of SPEC.nodes) {
        if (rank[a.id] < rank[b.id]) {
          expect(pos[a.id].cx).toBeLessThan(pos[b.id].cx);
        }
      }
    }
  });

  it("节点尺寸跟着标签与 plain 的较长者走，有 plain 时加一行", () => {
    expect(nodeBox({ label: "短", plain: "" }).w).toBe(120);
    expect(nodeBox({ label: "短", plain: "" }).h).toBe(46);
    expect(nodeBox({ label: "很长".repeat(20), plain: "有" }).w).toBe(320);
    expect(nodeBox({ label: "短", plain: "解释" }).h).toBe(62);
    // plain 比标签宽时，框宽按 plain 撑开（12.5px/字 + 28 内边距）
    const box = nodeBox({ label: "短", plain: "每块存数据，另存下一个的位置" });
    expect(box.w).toBe(28 + 14 * 12.5);
    // 两者都不超过 120 时保持最小宽度
    expect(nodeBox({ label: "短", plain: "解释" }).w).toBe(120);
  });

  it("没有 rank 时按最长路径分层，孤立节点放最后", () => {
    expect(computeRanks(SPEC_NO_RANK)).toEqual({ a: 0, b: 1, c: 2, d: 3 });
  });

  it("viewBox 落在画布范围内且非空", () => {
    const { pos, W, H } = layout(SPEC);
    const visible = new Set(SPEC.nodes.map((n) => n.id));
    const box = computeViewBox(pos, visible, W, H);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.w).toBeGreaterThan(0);
    expect(box.h).toBeGreaterThan(0);
    expect(box.x + box.w).toBeLessThanOrEqual(W);
    expect(box.y + box.h).toBeLessThanOrEqual(H);
  });
});

describe("连线与标签", () => {
  const { pos } = layout(SPEC);
  const allView: CanvasView = { step: 0, allMode: true, turnFocus: null };
  const model = buildCanvasModel(SPEC, allView);

  it("连线不穿过别的节点框", () => {
    for (const e of model.edges) {
      const a = e.from;
      const b = e.to;
      for (let s = 1; s < 26; s++) {
        const q = cubicAt(e.sx, e.sy, e.c1, e.c2, e.ex, e.ey, s / 26);
        for (const p of SPEC.nodes) {
          if (p.id === a || p.id === b) continue;
          const np = pos[p.id];
          const inside =
            q[0] > np.cx - np.w / 2 && q[0] < np.cx + np.w / 2 && q[1] > np.cy - np.h / 2 && q[1] < np.cy + np.h / 2;
          expect(inside, `${e.from}->${e.to} 穿过 ${p.id}`).toBe(false);
        }
      }
    }
  });

  it("标签不压节点框", () => {
    for (const e of model.edges) {
      if (!e.label) continue;
      const L = e.label;
      for (const p of SPEC.nodes) {
        const np = pos[p.id];
        const hit = overlaps(
          L.x - L.w / 2,
          L.y - L.hh,
          L.w,
          L.hh * 2,
          np.cx - np.w / 2,
          np.cy - np.h / 2,
          np.w,
          np.h,
        );
        expect(hit, `标签「${L.text}」压在 ${p.id} 上`).toBe(false);
      }
    }
  });

  it("标签之间不互相重叠", () => {
    const labels = model.edges.flatMap((e) => (e.label ? [e.label] : []));
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i];
        const b = labels[j];
        expect(
          overlaps(
            a.x - a.w / 2,
            a.y - a.hh,
            a.w,
            a.hh * 2,
            b.x - b.w / 2,
            b.y - b.hh,
            b.w,
            b.hh * 2,
          ),
          `标签「${a.text}」与「${b.text}」重叠`,
        ).toBe(false);
      }
    }
  });

  it("端点落在框边、终点为箭头留 3px", () => {
    for (const e of model.edges) {
      const a = pos[e.from];
      const b = pos[e.to];
      // 起点在 from 框边上
      const onA =
        Math.abs(e.sx - a.cx) <= a.w / 2 + 0.001 && Math.abs(e.sy - a.cy) <= a.h / 2 + 0.001;
      const nearEdgeA =
        Math.abs(Math.abs(e.sx - a.cx) - a.w / 2) < 0.001 || Math.abs(Math.abs(e.sy - a.cy) - a.h / 2) < 0.001;
      expect(onA && nearEdgeA).toBe(true);
      // 终点距离 to 框边 3px
      const dx = b.cx - e.ex;
      const dy = b.cy - e.ey;
      const distance = Math.hypot(dx, dy);
      expect(distance).toBeGreaterThan(0);
      expect(Math.abs(e.ex - b.cx)).toBeLessThanOrEqual(b.w / 2 + 3.001);
      expect(Math.abs(e.ey - b.cy)).toBeLessThanOrEqual(b.h / 2 + 3.001);
    }
  });
});

describe("渐进显影", () => {
  it("第 k 页只显示前 k 页 focus 过的节点", () => {
    const v0 = computeVisibility(SPEC, { step: 0, allMode: false, turnFocus: null });
    expect([...v0.visible].sort()).toEqual(["sun"]);
    expect([...v0.current]).toEqual(["sun"]);

    const v1 = computeVisibility(SPEC, { step: 1, allMode: false, turnFocus: null });
    expect([...v1.visible].sort()).toEqual(["air", "scatter", "sun"]);
    expect([...v1.current].sort()).toEqual(["air", "scatter"]);

    const v4 = computeVisibility(SPEC, { step: 4, allMode: false, turnFocus: null });
    expect([...v4.visible].sort()).toEqual(
      ["air", "blue", "eye", "red", "scatter", "sky", "sun"].sort(),
    );
    expect([...v4.current].sort()).toEqual(["eye", "sky"]);
  });

  it("第一次被讲到的序号按页顺次累加", () => {
    const vis = computeVisibility(SPEC, { step: 4, allMode: false, turnFocus: null });
    expect(vis.firstSeen).toEqual({
      sun: 1,
      air: 2,
      scatter: 3,
      blue: 4,
      red: 5,
      sky: 6,
      eye: 7,
    });
  });

  it("全图模式显示全部节点并全部高亮", () => {
    const vis = computeVisibility(SPEC, { step: 0, allMode: true, turnFocus: null });
    expect(vis.visible.size).toBe(SPEC.nodes.length);
    expect(vis.current.size).toBe(SPEC.nodes.length);
  });

  it("追问焦点时只高亮那一问新增的节点，但全部可见", () => {
    const spec: CanvasSpec = {
      ...SPEC,
      nodes: [
        ...SPEC.nodes,
        { id: "t2a", label: "追问节点", plain: "", origin: "t2" },
      ],
    };
    const vis = computeVisibility(spec, { step: 0, allMode: false, turnFocus: "t2" });
    expect(vis.visible.size).toBe(spec.nodes.length);
    expect([...vis.current]).toEqual(["t2a"]);
  });

  it("模型里只出现可见节点与两端都可见的连线", () => {
    const model = buildCanvasModel(SPEC, { step: 1, allMode: false, turnFocus: null });
    expect(model.nodes.map((n) => n.id).sort()).toEqual(["air", "scatter", "sun"]);
    for (const e of model.edges) {
      expect(["sun", "air", "scatter"]).toContain(e.from);
      expect(["sun", "air", "scatter"]).toContain(e.to);
    }
    expect(model.pages).toBe(5);
  });
});

describe("导出命名与长图素材", () => {
  it("单页文件名含标题与页码，全图为 all", () => {
    expect(exportFileName("为什么天空是蓝色的", { step: 0, allMode: false, turnFocus: null }, "png")).toBe(
      "为什么天空是蓝色的-p1.png",
    );
    expect(exportFileName("为什么天空是蓝色的", { step: 3, allMode: true, turnFocus: null }, "svg")).toBe(
      "为什么天空是蓝色的-all.svg",
    );
  });

  it("非法字符替换成下划线并截断到 40 字", () => {
    expect(sanitizeFileBase('a/b\\c:d*e?f"g<h>i|j')).toBe("a_b_c_d_e_f_g_h_i_j");
    expect(sanitizeFileBase("x".repeat(60))).toHaveLength(40);
    expect(sanitizeFileBase("")).toBe("vibe-learning");
    expect(longFileName("标题")).toBe("标题-全篇.png");
  });

  it("长图按页生成，每页标注第几页", () => {
    const shots = buildLongShots(SPEC, LIGHT_PALETTE, "为什么天空是蓝色的");
    expect(shots).toHaveLength(5);
    expect(shots[0].caption).toBe("阳光");
    expect(shots[4].caption).toBe("天空是蓝的");
    expect(shots[0].markup).toContain("<svg");
    expect(shots[0].markup).toContain("第 1 页");
    expect(shots[0].w).toBeGreaterThan(0);
  });
});
