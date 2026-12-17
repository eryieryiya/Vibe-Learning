/** 顶栏主导航项：外壳与命令面板共用 */
export const NAV_ITEMS = [
  { to: "/", label: "首页", end: true },
  { to: "/systems", label: "体系", end: false },
  { to: "/review", label: "复习", end: false },
  { to: "/dashboard", label: "看板", end: false },
  { to: "/settings", label: "设置", end: false },
] as const;
