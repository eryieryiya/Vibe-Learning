import type * as React from "react";
import { cn } from "@/lib/utils";

/**
 * 三栏工作台。
 * 宽屏（≥1280px，wide: 变体）：左栏 / 画布 / 讲解三栏各自独立滚动，整页不滚。
 * 窄屏：三栏纵向排成单列，随页面整体滚动。
 * 各栏内容由页面自己给，栏宽走 --workbench-left / --workbench-right。
 */
export function Workbench({
  left,
  children,
  right,
  className,
}: {
  left?: React.ReactNode;
  children: React.ReactNode;
  right?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-1 wide:h-full wide:min-h-0 wide:grid-cols-[var(--workbench-left)_minmax(0,1fr)_var(--workbench-right)] wide:grid-rows-[minmax(0,1fr)]",
        className,
      )}
    >
      <aside
        aria-label="导航与提问"
        className="min-w-0 border-b border-border wide:h-full wide:min-h-0 wide:overflow-y-auto wide:border-r wide:border-b-0"
      >
        {left}
      </aside>
      <section
        aria-label="画布"
        className="min-w-0 wide:h-full wide:min-h-0 wide:overflow-y-auto"
      >
        {children}
      </section>
      <aside
        aria-label="讲解"
        className="min-w-0 border-t border-border wide:h-full wide:min-h-0 wide:overflow-y-auto wide:border-l wide:border-t-0"
      >
        {right}
      </aside>
    </div>
  );
}
