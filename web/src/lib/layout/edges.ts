import type {
  CanvasSpec,
  EdgeLabel,
  EdgeRoute,
  NodePos,
  Point,
} from "@/types/topic";
import { anchor } from "./geometry";

/**
 * 连线走向、绕行与标签避让：从 js/render.js 的 render() 里逐段平移。
 *
 * 三个关键约定（与旧代码一致）：
 * - 锚点用 anchor() 落在边框上，终点往回收 3px，让箭头尖贴住边框，避免钻到框底；
 * - 同列从右侧绕行、回指向上拱、从左到右走 S 形；
 * - 采样 25 个点检查是否穿过别的方框，穿了就改从所有框的下面或上面绕。
 *
 * 避让与绕行都只看全部节点的位置（不管当前页可见与否），
 * 所以翻页、切换全图时连线与标签都不会跳。
 */

/** 三次贝塞尔上参数 t 处的点 */
export function cubicAt(
  sx: number,
  sy: number,
  p1: Point,
  p2: Point,
  ex: number,
  ey: number,
  t: number,
): Point {
  const it = 1 - t;
  return [
    it * it * it * sx + 3 * it * it * t * p1[0] + 3 * it * t * t * p2[0] + t * t * t * ex,
    it * it * it * sy + 3 * it * it * t * p1[1] + 3 * it * t * t * p2[1] + t * t * t * ey,
  ];
}

/** 曲线上 t 处的切线角度（用前 0.02 的点估方向） */
export function tangentAt(
  bez: (t: number) => Point,
  t: number,
): number {
  const p1 = bez(t);
  const p0 = bez(Math.max(0, t - 0.02));
  return Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) || 0;
}

/** 标签候选位：沿曲线取参数点 × 两侧法向偏移，优先曲线中段与较小偏移 */
const LABEL_T = [0.5, 0.58, 0.44, 0.66, 0.36, 0.72, 0.28, 0.22, 0.78, 0.16, 0.84];
const LABEL_OFFSET = [12, 20, 28, -12, -20, -28, 36, -36];

/**
 * 算全部连线的几何。顺序与 spec.edges 一致；两端有一端没有位置就跳过。
 */
export function computeEdgeRoutes(
  spec: CanvasSpec,
  pos: Record<string, NodePos>,
  W: number,
  H: number,
): EdgeRoute[] {
  const ids = Object.keys(pos);
  const edges = spec.edges ?? [];
  const routes: EdgeRoute[] = [];
  const placedLabels: EdgeLabel[] = [];

  edges.forEach((e, i) => {
    const a = pos[e.from];
    const b = pos[e.to];
    if (!a || !b) return;

    const st = anchor(a, b.cx, b.cy);
    const en = anchor(b, a.cx, a.cy);
    const sx = st[0];
    const sy = st[1];
    // 终点往回收 3px，让箭头尖贴住边框，避免钻到框底下
    const len = Math.hypot(en[0] - sx, en[1] - sy) || 1;
    const ex = en[0] - ((en[0] - sx) / len) * 3;
    const ey = en[1] - ((en[1] - sy) / len) * 3;

    let c1: Point;
    let c2: Point;
    if (Math.abs(b.cx - a.cx) < 8) {
      // 同列：从右侧绕行
      const side = a.w / 2 + 46;
      c1 = [sx + side, sy + (ey - sy) * 0.25];
      c2 = [ex + side, ey - (ey - sy) * 0.25];
    } else if (b.cx < a.cx) {
      // 回指：向上拱
      const lift = Math.min(90, 34 + Math.abs(ey - sy) * 0.5);
      c1 = [sx - 40, sy - lift];
      c2 = [ex + 40, ey - lift];
    } else {
      // 从左到右：S 形
      const dx = (ex - sx) * 0.5;
      c1 = [sx + dx, sy];
      c2 = [ex - dx, ey];
    }

    const mkBez = (p1: Point, p2: Point) => (t: number) => cubicAt(sx, sy, p1, p2, ex, ey, t);

    // 连线不许从别的方框里穿过去（跨两列时最容易发生）
    const crosses = (fn: (t: number) => Point): boolean => {
      for (let s = 1; s < 26; s++) {
        const q = fn(s / 26);
        for (const id of ids) {
          if (id === e.from || id === e.to) continue;
          const p = pos[id];
          if (
            q[0] > p.cx - p.w / 2 - 4 &&
            q[0] < p.cx + p.w / 2 + 4 &&
            q[1] > p.cy - p.h / 2 - 4 &&
            q[1] < p.cy + p.h / 2 + 4
          ) {
            return true;
          }
        }
      }
      return false;
    };

    let ctrl: [Point, Point] = [c1, c2];
    let bez = mkBez(ctrl[0], ctrl[1]);
    if (crosses(bez)) {
      const tops = ids.map((id) => pos[id].cy - pos[id].h / 2);
      const bots = ids.map((id) => pos[id].cy + pos[id].h / 2);
      const lead = Math.min(110, Math.max(46, Math.abs(ex - sx) * 0.32));
      const lanes = [
        Math.min(H - 24, Math.max(...bots) + 36), // 从所有框下面绕
        Math.max(24, Math.min(...tops) - 36), // 或从上面绕
      ];
      for (const ly of lanes) {
        const p1: Point = [sx + lead, ly];
        const p2: Point = [ex - lead, ly];
        const cand = mkBez(p1, p2);
        if (!crosses(cand)) {
          ctrl = [p1, p2];
          bez = cand;
          break;
        }
      }
    }

    const d = `M${sx},${sy} C${ctrl[0][0]},${ctrl[0][1]} ${ctrl[1][0]},${ctrl[1][1]} ${ex},${ey}`;

    let label: EdgeLabel | null = null;
    const text = typeof e.label === "string" ? e.label : "";
    if (text) {
      const w = text.length * 12.5 + 8;
      const hh = 15;
      // 惩罚值：压到别的方框或已经放好的标签就加分，0 表示干净
      const pen = (x: number, y: number): number => {
        let acc = 0;
        for (const id of ids) {
          const p = pos[id];
          const ox = Math.min(x + w / 2, p.cx + p.w / 2) - Math.max(x - w / 2, p.cx - p.w / 2);
          const oy = Math.min(y + hh, p.cy + p.h / 2) - Math.max(y - hh, p.cy - p.h / 2);
          if (ox > 0 && oy > 0) acc += Math.min(ox, oy);
        }
        for (const L of placedLabels) {
          const ox = Math.min(x + w / 2, L.x + L.w / 2) - Math.max(x - w / 2, L.x - L.w / 2);
          const oy = Math.min(y + hh, L.y + L.hh) - Math.max(y - hh, L.y - L.hh);
          if (ox > 0 && oy > 0) acc += 4 + Math.min(ox, oy);
        }
        return acc;
      };

      let best: { x: number; y: number; sc: number } | null = null;
      for (const t of LABEL_T) {
        const ang = tangentAt(bez, t);
        const p = bez(t);
        for (const off of LABEL_OFFSET) {
          const lx = p[0] - Math.sin(ang) * off;
          const ly = p[1] + Math.cos(ang) * off;
          if (lx - w / 2 < 6 || lx + w / 2 > W - 6 || ly < 12 || ly > H - 6) continue;
          const sc = pen(lx, ly);
          if (!best || sc < best.sc) best = { x: lx, y: ly, sc };
          if (sc === 0) break;
        }
        if (best && best.sc === 0) break;
      }
      if (!best) {
        const ang = tangentAt(bez, 0.36);
        const q = bez(0.36);
        best = { x: q[0] - Math.sin(ang) * 12, y: q[1] + Math.cos(ang) * 12, sc: 0 };
      }
      label = { text, x: best.x, y: best.y, w, hh };
      placedLabels.push(label);
    }

    routes.push({
      index: i,
      from: e.from,
      to: e.to,
      sx,
      sy,
      ex,
      ey,
      c1: ctrl[0],
      c2: ctrl[1],
      d,
      label,
    });
  });

  return routes;
}
