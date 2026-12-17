import { useId } from "react";
import { cn } from "@/lib/utils";
import { CSS_PALETTE } from "@/lib/layout/tone";
import {
  BADGE_OFFSET_X,
  BADGE_OFFSET_Y,
  BADGE_RADIUS,
  BADGE_TEXT_DY,
  EDGE_OPACITY_DIM,
  EDGE_OPACITY_HOT,
  EDGE_WIDTH,
  EDGE_WIDTH_HOT,
  LABEL_HALO_WIDTH,
  NODE_OPACITY_DIM,
  NODE_OPACITY_HOT,
  NODE_RADIUS,
  NODE_STROKE,
  NODE_STROKE_HOT,
  PENDING_DASH,
  nodeLabelY,
  nodePlainY,
} from "@/lib/layout/metrics";
import type { CanvasModel, CanvasPalette } from "@/types/topic";
import "./canvas.css";

/**
 * 画布 SVG：只把模型画出来，不持有状态。
 * - 颜色走 CSS 变量（palette 默认 CSS_PALETTE），主题切换不用重算；
 * - entering 里的节点加 150ms 淡入上浮（prefers-reduced-motion 下由全局样式抹平）；
 * - 节点可点、可键盘聚焦，回车 / 空格等同点击。
 */
export interface CanvasSvgProps {
  model: CanvasModel;
  /** 本次新显影的节点 id */
  entering?: ReadonlySet<string>;
  onNodeClick?: (nodeId: string) => void;
  palette?: CanvasPalette;
  className?: string;
  title?: string;
}

export function CanvasSvg({
  model,
  entering,
  onNodeClick,
  palette = CSS_PALETTE,
  className,
  title,
}: CanvasSvgProps) {
  // 箭头标记的 id 必须页面内唯一：useId 的返回值里带分隔符，洗成安全字符再用
  const rawId = useId();
  const base = rawId.replace(/[^a-zA-Z0-9_-]/g, "") || "canvas";
  const markerId = `${base}-ar`;
  const markerHotId = `${base}-ar-hot`;

  const { viewBox } = model;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={title}
      className={cn("canvas-svg h-full w-full", className)}
    >
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="9"
          markerHeight="9"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L10,5 L0,10 z" fill={palette.arrow} />
        </marker>
        <marker
          id={markerHotId}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="9"
          markerHeight="9"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L10,5 L0,10 z" fill={palette.arrowHot} />
        </marker>
      </defs>

      {model.edges.map((e) => (
        <g
          key={`edge-${e.index}`}
          data-edge={e.index}
          data-from={e.from}
          data-to={e.to}
          opacity={e.hot ? EDGE_OPACITY_HOT : EDGE_OPACITY_DIM}
        >
          <path
            d={e.d}
            fill="none"
            stroke={e.hot ? palette.edgeHot : palette.edge}
            strokeWidth={e.hot ? EDGE_WIDTH_HOT : EDGE_WIDTH}
            markerEnd={`url(#${e.hot ? markerHotId : markerId})`}
          />
          {e.label ? (
            <text
              className={cn("edge-label", e.hot && "is-hot")}
              x={e.label.x}
              y={e.label.y}
              textAnchor="middle"
              stroke={palette.labelHalo}
              strokeWidth={LABEL_HALO_WIDTH}
              strokeLinejoin="round"
            >
              {e.label.text}
            </text>
          ) : null}
        </g>
      ))}

      {model.nodes.map((n) => {
        const t = palette.tone[n.tone];
        const interactive = Boolean(onNodeClick);
        return (
          <g
            key={n.id}
            data-node={n.id}
            opacity={n.hot ? NODE_OPACITY_HOT : NODE_OPACITY_DIM}
            className={cn(interactive && "canvas-node")}
            role={interactive ? "button" : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={interactive ? (n.plain ? `${n.label}：${n.plain}` : n.label) : undefined}
            onClick={interactive ? () => onNodeClick?.(n.id) : undefined}
            onKeyDown={
              interactive
                ? (event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    onNodeClick?.(n.id);
                  }
                : undefined
            }
          >
            {/* 动画放在内层：外层的 opacity 负责「非焦点节点变淡」，两者互不覆盖 */}
            <g className={entering?.has(n.id) ? "animate-reveal" : undefined}>
              <rect
                x={n.x}
                y={n.y}
                width={n.w}
                height={n.h}
                rx={NODE_RADIUS}
                fill={t.fill}
                stroke={t.stroke}
                strokeWidth={n.hot ? NODE_STROKE_HOT : NODE_STROKE}
                strokeDasharray={n.pending ? PENDING_DASH : undefined}
              />
              <rect
                className="canvas-node-ring"
                x={n.x - 3}
                y={n.y - 3}
                width={n.w + 6}
                height={n.h + 6}
                rx={NODE_RADIUS + 3}
              />
              {n.hot && n.firstSeen !== undefined ? (
                <>
                  <circle
                    cx={n.x + BADGE_OFFSET_X}
                    cy={n.y + BADGE_OFFSET_Y}
                    r={BADGE_RADIUS}
                    fill={t.stroke}
                  />
                  <text
                    className="node-badge"
                    x={n.x + BADGE_OFFSET_X}
                    y={n.y + BADGE_TEXT_DY}
                    textAnchor="middle"
                  >
                    {n.firstSeen}
                  </text>
                </>
              ) : null}
              <text className="node-label" x={n.cx} y={nodeLabelY(n)} textAnchor="middle" fill={t.ink}>
                {n.label}
              </text>
              {n.plain ? (
                <text className="node-plain" x={n.cx} y={nodePlainY(n)} textAnchor="middle">
                  {n.plain}
                </text>
              ) : null}
            </g>
          </g>
        );
      })}
    </svg>
  );
}
