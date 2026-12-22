import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { CommandPalette } from "@/features/command/CommandPalette";
import { TourDialog } from "@/features/tour/TourDialog";
import { shouldAutoPlayTour } from "@/features/tour/tour-storage";
import { useTheme } from "@/lib/theme";
import { useUIStore } from "@/stores/ui";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { TopBar } from "./TopBar";

/**
 * 应用外壳：顶栏 + 页面出口 + 命令面板 + Toast。
 * 宽屏（≥1280px）外壳锁死在一屏内，由页面内的三栏各自滚动；
 * 窄屏外壳随内容长高，整页滚动。
 * Ctrl+K / Cmd+K 在这里注册并写入 useUIStore.commandOpen（CommandPalette 不再自己监听）。
 */
export function AppShell() {
  const { resolved } = useTheme();
  const setCommandOpen = useUIStore((state) => state.setCommandOpen);
  const tourOpen = useUIStore((state) => state.tourOpen);
  const setTourOpen = useUIStore((state) => state.setTourOpen);
  const location = useLocation();

  // 首次进入自动播放向导；只在首页自动弹，深链/刷新打开话题时不能被向导顶回首页
  useEffect(() => {
    if (location.pathname !== "/") return;
    if (shouldAutoPlayTour()) setTourOpen(true);
  }, [location.pathname, setTourOpen]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.key ?? "").toLowerCase() !== "k") return;
      if (!event.metaKey && !event.ctrlKey) return;
      event.preventDefault();
      setCommandOpen(true);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setCommandOpen]);

  return (
    <TooltipProvider>
      <div className="flex min-h-dvh flex-col bg-background text-foreground wide:h-dvh wide:overflow-hidden">
        <TopBar />
        {/* 宽屏：外壳锁一屏，滚动发生在这一层或 Workbench 的三栏里；窄屏：随窗口整页滚动 */}
        <div className="flex-1 wide:min-h-0 wide:overflow-y-auto">
          <Outlet />
        </div>
        <CommandPalette />
        <TourDialog open={tourOpen} onOpenChange={setTourOpen} />
        <Toaster theme={resolved} />
      </div>
    </TooltipProvider>
  );
}
