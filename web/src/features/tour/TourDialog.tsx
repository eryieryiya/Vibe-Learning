import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Compass } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { computeSpotlightLayout, toBox, type Box } from "./tour-layout";
import { TOUR_STEPS, type TourStep } from "./tour-steps";
import { markTourDone } from "./tour-storage";
/** 等目标元素出现的最长时间；超时后降级为居中文字卡 */
const TARGET_TIMEOUT_MS = 1500;
/** 提示卡初始尺寸估计：真实尺寸由 ResizeObserver 量出来后更新 */
const INITIAL_CARD_SIZE = { w: 380, h: 240 };

interface TargetSnap {
  key: string;
  status: "found" | "missing";
  rect: Box | null;
}

function boxEquals(a: Box | null, b: Box): boolean {
  if (!a) return false;
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

function TourSession(props: {
  steps: TourStep[];
  targetTimeoutMs: number;
  onClose: () => void;
}) {
  const { steps, targetTimeoutMs, onClose } = props;
  const navigate = useNavigate();
  const location = useLocation();
  const startRef = useRef<{ path: string; scrollY: number }>({
    path: `${location.pathname}${location.search}${location.hash}`,
    scrollY: typeof window === "undefined" ? 0 : window.scrollY,
  });
  const closingRef = useRef(false);
  /** 提示卡节点：用回调 ref 存进 state，Portal 晚一帧挂载也能接上 ResizeObserver */
  const [cardEl, setCardEl] = useState<HTMLDivElement | null>(null);

  const [step, setStep] = useState(0);
  const current = steps[step] ?? steps[0];
  const stepKey = `${step}:${current.route}:${current.selector}`;

  const [viewport, setViewport] = useState(() => ({
    w: typeof window === "undefined" ? 1024 : window.innerWidth || 1024,
    h: typeof window === "undefined" ? 768 : window.innerHeight || 768,
  }));
  const [cardSize, setCardSize] = useState(INITIAL_CARD_SIZE);
  const [snap, setSnap] = useState<TargetSnap | null>(null);

  const activeSnap = snap && snap.key === stepKey ? snap : null;
  const status: "waiting" | "found" | "missing" = activeSnap ? activeSnap.status : "waiting";
  const activeKey = activeSnap?.key ?? null;
  const activeStatus = activeSnap?.status ?? null;

  const layout = useMemo(() => {
    if (!activeSnap || activeSnap.status !== "found" || !activeSnap.rect) return null;
    return computeSpotlightLayout(activeSnap.rect, viewport, cardSize);
  }, [activeSnap, viewport, cardSize]);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    markTourDone();
    const start = startRef.current;
    const here = `${location.pathname}${location.search}${location.hash}`;
    if (start && here !== start.path) {
      navigate(start.path, { replace: true });
    }
    const scrollY = start?.scrollY ?? 0;
    window.requestAnimationFrame(() => {
      try {
        window.scrollTo(0, scrollY);
      } catch {
        /* 测试环境可能没有实现 scrollTo */
      }
    });
    onClose();
  }, [location.hash, location.pathname, location.search, navigate, onClose]);

  // 步骤切换时跳到目标路由；关闭过程中不再跳转，避免把恢复的路由顶回去
  useEffect(() => {
    if (closingRef.current) return;
    if (location.pathname === current.route) return;
    navigate(current.route);
  }, [current.route, location.pathname, navigate]);

  // 等目标元素挂载并可见，然后滚动到视口中央并记录位置
  useEffect(() => {
    if (location.pathname !== current.route) return;
    let alive = true;
    let raf = 0;
    const key = stepKey;
    const selector = current.selector;
    const started = performance.now();

    const attempt = () => {
      if (!alive) return;
      const el = document.querySelector(selector);
      if (el instanceof HTMLElement) {
        const rect = el.getBoundingClientRect();
        const visible = getComputedStyle(el).visibility !== "hidden";
        if (rect.width > 0 && rect.height > 0 && visible) {
          el.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
          window.requestAnimationFrame(() => {
            if (!alive) return;
            const settled = el.getBoundingClientRect();
            if (settled.width > 0 && settled.height > 0) {
              setSnap({ key, status: "found", rect: toBox(settled) });
            } else {
              setSnap({ key, status: "missing", rect: null });
            }
          });
          return;
        }
      }
      if (performance.now() - started >= targetTimeoutMs) {
        setSnap({ key, status: "missing", rect: null });
        return;
      }
      raf = window.requestAnimationFrame(attempt);
    };

    raf = window.requestAnimationFrame(attempt);
    return () => {
      alive = false;
      window.cancelAnimationFrame(raf);
    };
  }, [location.pathname, current.route, current.selector, stepKey, targetTimeoutMs]);

  // 高亮框出现后，跟踪滚动、窗口尺寸和目标自身尺寸变化
  useEffect(() => {
    if (activeStatus !== "found") return;
    if (location.pathname !== current.route) return;
    const el = document.querySelector(current.selector);
    if (!(el instanceof HTMLElement)) return;

    let raf = 0;
    const update = () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const box = toBox(rect);
        setSnap((prev) => {
          if (!prev || prev.key !== stepKey || prev.status !== "found") return prev;
          if (boxEquals(prev.rect, box)) return prev;
          return { key: stepKey, status: "found", rect: box };
        });
      });
    };

    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    const observer = new ResizeObserver(update);
    observer.observe(el);
    update();
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      observer.disconnect();
    };
  }, [activeKey, activeStatus, current.route, current.selector, location.pathname, stepKey]);

  // 视口尺寸变化
  useEffect(() => {
    const onResize = () => {
      const next = {
        w: window.innerWidth || 1024,
        h: window.innerHeight || 768,
      };
      setViewport((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // 量出提示卡真实高度，用于上下翻转与夹回；等正文换步增高后 ResizeObserver 会重新上报
  useEffect(() => {
    if (!cardEl) return;
    const measure = () => {
      const rect = cardEl.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w <= 0 || h <= 0) return;
      setCardSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(cardEl);
    return () => observer.disconnect();
  }, [cardEl]);

  const isFirst = step <= 0;
  const isLast = step >= steps.length - 1;

  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(next) => {
        if (!next) handleClose();
      }}
    >
      <DialogPrimitive.Portal>
        {/* 全屏点击拦截层：向导打开期间阻止误操作 */}
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-transparent" />

        {layout ? (
          <div
            aria-hidden="true"
            data-tour-spotlight=""
            className="pointer-events-none fixed z-[52] rounded-xl border-2 border-ring/90 transition-[left,top,width,height] duration-200 ease-out motion-reduce:transition-none"
            style={{
              left: layout.hole.x,
              top: layout.hole.y,
              width: layout.hole.w,
              height: layout.hole.h,
              boxShadow: "0 0 0 9999px rgba(15, 15, 15, 0.55)",
            }}
          />
        ) : (
          <div
            aria-hidden="true"
            data-tour-spotlight=""
            className="pointer-events-none fixed inset-0 z-[52] bg-black/55"
          />
        )}

        <DialogPrimitive.Content
          ref={setCardEl}
          className={cn(
            "fixed z-[60] flex max-h-[min(420px,calc(100dvh-24px))] w-[min(380px,calc(100vw-24px))] flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-popover p-5 text-popover-foreground shadow-overlay outline-none data-[state=open]:animate-reveal motion-reduce:animate-none",
            layout ? undefined : "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
          )}
          style={layout ? { left: layout.card.left, top: layout.card.top } : undefined}
        >
          <DialogPrimitive.Title className="flex items-center gap-2 font-serif text-lg font-semibold">
            <Compass className="size-5 text-brand" aria-hidden="true" />
            使用向导
          </DialogPrimitive.Title>

          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span aria-live="polite">
              第 {step + 1} / {steps.length} 步
            </span>
            <div className="flex items-center gap-1.5" aria-hidden="true">
              {steps.map((item, index) => (
                <span
                  key={item.id}
                  className={cn(
                    "h-1.5 rounded-full transition-all motion-reduce:transition-none",
                    index === step
                      ? "w-5 bg-primary"
                      : index < step
                        ? "w-1.5 bg-primary/40"
                        : "w-1.5 bg-border",
                  )}
                />
              ))}
            </div>
          </div>

          <h3 className="font-serif text-base font-semibold">{current.title}</h3>
          <DialogPrimitive.Description className="text-sm leading-relaxed text-muted-foreground">
            {current.summary}
          </DialogPrimitive.Description>

          <div className="rounded-md border border-border bg-accent/60 px-3 py-2 text-sm leading-relaxed">
            <p className="mb-0.5 text-xs font-medium text-brand">你可以</p>
            <p>{current.action}</p>
          </div>

          {status === "waiting" ? (
            <p className="text-xs text-muted-foreground" role="status">
              正在定位界面位置…
            </p>
          ) : status === "missing" ? (
            <p className="text-xs text-muted-foreground" role="status">
              当前页面没有找到对应位置，先看文字说明，下一步继续。
            </p>
          ) : null}

          <div className="flex items-center justify-between gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={handleClose}>
              跳过
            </Button>
            <div className="flex gap-2">
              {!isFirst ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setStep((n) => Math.max(0, n - 1))}
                >
                  上一步
                </Button>
              ) : null}
              <Button
                size="sm"
                onClick={() => {
                  if (isLast) {
                    handleClose();
                  } else {
                    setStep((n) => Math.min(steps.length - 1, n + 1));
                  }
                }}
              >
                {isLast ? "开始用" : "下一步"}
              </Button>
            </div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * 使用向导（8 步聚光灯引导）：
 * - 每步自动跳到对应页面，滚动并高亮真实界面元素，提示卡贴近目标；
 * - 首次进入自动播放（AppShell 读 localStorage），顶栏、首页、设置都有入口重看；
 * - 跳过、走完或按 Esc 都会记下已完成，并恢复打开前的路由与滚动位置。
 */
export function TourDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 测试用：可替换步骤与等待目标超时；正常调用沿用默认 8 步 */
  steps?: TourStep[];
  targetTimeoutMs?: number;
}) {
  const { open, onOpenChange, steps = TOUR_STEPS, targetTimeoutMs = TARGET_TIMEOUT_MS } = props;
  if (!open || steps.length === 0) return null;
  return <TourSession steps={steps} targetTimeoutMs={targetTimeoutMs} onClose={() => onOpenChange(false)} />;
}
