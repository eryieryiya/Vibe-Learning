import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "@/App";
import { useUIStore } from "@/stores/ui";

beforeEach(() => {
  // 外壳首次进入会自动播放使用向导，这里先标记已看过，避免弹窗干扰断言
  window.localStorage.setItem("vibe-tour-done", "1");
});

afterEach(() => {
  window.history.pushState({}, "", "/");
  useUIStore.setState({ commandOpen: false, tourOpen: false });
});

describe("应用外壳与路由", () => {
  it("根路径渲染首页", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { level: 1, name: "首页" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "旧版" })).toHaveAttribute("href", "/legacy");
  });

  it("深链 /topic/:id 渲染三栏工作台", async () => {
    window.history.pushState({}, "", "/topic/20261210-210025-de56");
    render(<App />);

    expect(await screen.findByRole("region", { name: "画布" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "导航与提问" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "讲解" })).toBeInTheDocument();
  });

  it("未知路径渲染 404，并给出回首页与去旧版的入口", async () => {
    window.history.pushState({}, "", "/nope");
    render(<App />);

    expect(await screen.findByRole("heading", { level: 1, name: "没有这个页面" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "回首页" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "去旧版" })).toHaveAttribute("href", "/legacy");
  });

  it("Ctrl+K 打开命令面板", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { level: 1, name: "首页" });

    await user.keyboard("{Control>}k{/Control}");

    expect(screen.getByPlaceholderText("搜索话题，或输入命令…")).toBeInTheDocument();
  });
});
