import { Compass, ExternalLink, Menu, Moon, Search, Sun } from "lucide-react";
import { Link, NavLink } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useUIStore } from "@/stores/ui";
import { NAV_ITEMS } from "./nav-items";
import { useAuthStore } from "@/stores/auth";

function navClass(isActive: boolean): string {
  return cn(
    "rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
    isActive && "bg-accent font-medium text-accent-foreground",
  );
}

export function TopBar() {
  const { resolved, toggleTheme } = useTheme();
  const setCommandOpen = useUIStore((state) => state.setCommandOpen);
  const setTourOpen = useUIStore((state) => state.setTourOpen);
  const admin = useAuthStore((state) => Boolean(state.user?.admin));
  // 管理入口只对管理员显示；真正的权限检查在服务端 /api/admin/*
  const navItems = admin ? [...NAV_ITEMS, { to: "/admin", label: "管理", end: false }] : NAV_ITEMS;

  return (
    <header className="sticky top-0 z-40 flex h-topbar shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 backdrop-blur">
      <div className="flex min-w-0 items-center gap-3">
        <Link to="/" className="flex items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground">
            <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
              <path
                d="M6 8h6v6H6zM13 6h5v5h-5zM9 14h6v4H9z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              />
            </svg>
          </span>
          <span className="font-serif text-base font-semibold">Vibe-Learning</span>
          <span className="hidden text-xs text-muted-foreground sm:inline">边讲边画</span>
        </Link>

        <Button
          variant="outline"
          size="sm"
          className="hidden w-56 justify-between text-muted-foreground sm:inline-flex"
          onClick={() => setCommandOpen(true)}
          aria-label="打开命令面板"
        >
          <span className="flex items-center gap-2">
            <Search aria-hidden="true" />
            搜索或跳转…
          </span>
          <kbd className="font-mono text-[11px]">Ctrl K</kbd>
        </Button>
      </div>

      <div className="flex items-center gap-1">
        <nav aria-label="主导航" className="hidden items-center gap-1 lg:flex">
          {navItems.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => navClass(isActive)}>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="lg:hidden" aria-label="打开导航菜单">
              <Menu aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {navItems.map((item) => (
              <DropdownMenuItem key={item.to} asChild>
                <NavLink to={item.to} end={item.end}>
                  {item.label}
                </NavLink>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" onClick={() => setTourOpen(true)} aria-label="打开使用向导">
              <Compass aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>使用向导</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label={resolved === "dark" ? "切换到浅色主题" : "切换到深色主题"}
            >
              {resolved === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{resolved === "dark" ? "浅色主题" : "深色主题"}</TooltipContent>
        </Tooltip>

        <Button variant="ghost" size="sm" asChild>
          <a href="/legacy" title="打开旧版页面">
            旧版
            <ExternalLink aria-hidden="true" />
          </a>
        </Button>
      </div>
    </header>
  );
}
