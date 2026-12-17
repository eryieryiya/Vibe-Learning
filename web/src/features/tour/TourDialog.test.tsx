import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { useUIStore } from "@/stores/ui";
import { TourDialog } from "./TourDialog";
import type { TourStep } from "./tour-steps";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

/** 受控外壳：关闭时真的卸载 TourDialog，模拟 AppShell 里的行为 */
function TourHarness(props: { onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Routes>
        <Route path="*" element={<LocationProbe />} />
      </Routes>
      <TourDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          props.onOpenChange?.(next);
        }}
      />
    </>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  useUIStore.setState({ commandOpen: false, tourOpen: false });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => {
  window.history.pushState({}, "", "/");
  useUIStore.setState({ commandOpen: false, tourOpen: false });
  vi.restoreAllMocks();
});

describe("TourDialog 聚光灯向导", () => {
  it("首次进入自动打开并显示第 1 步，跳过后写入完成标记", async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("第 1 / 8 步")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "使用向导" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "跳过" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(window.localStorage.getItem("vibe-tour-done")).toBe("1");
  });

  it("点下一步切换步骤并自动跳到对应路由，关闭后恢复起始页", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <TourHarness onOpenChange={onOpenChange} />
      </MemoryRouter>,
    );

    expect(screen.getByText("第 1 / 8 步")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "下一步" }));

    expect(screen.getByText("第 2 / 8 步")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/topic/__tour_sample__");
    });

    await user.click(screen.getByRole("button", { name: "跳过" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(/^\/$/);
    });
    expect(window.localStorage.getItem("vibe-tour-done")).toBe("1");
  });

  it("找到目标元素后绘制镂空高亮框，并把提示卡定位到目标下方", async () => {
    const rect = {
      left: 300,
      top: 200,
      width: 200,
      height: 100,
      right: 500,
      bottom: 300,
      x: 300,
      y: 200,
      toJSON: () => ({}),
    } as DOMRect;
    // 提示卡单独给一个真实尺寸：jsdom 里 ResizeObserver 不回传，节点挂载后立刻同步量一次
    const cardRect = { ...rect, width: 380, height: 210 } as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.getAttribute("role") === "dialog" ? cardRect : rect;
    });

    render(
      <MemoryRouter initialEntries={["/"]}>
        <div data-tour="ask-box">示例目标</div>
        <TourDialog open onOpenChange={() => {}} targetTimeoutMs={200} />
      </MemoryRouter>,
    );

    const ring = document.querySelector<HTMLElement>("[data-tour-spotlight]");
    expect(ring).not.toBeNull();
    await waitFor(() => {
      expect(ring?.style.width).toBe("216px");
    });
    expect(ring?.style.left).toBe("292px");
    expect(ring?.style.top).toBe("192px");
    expect(ring?.style.height).toBe("116px");

    const dialog = screen.getByRole("dialog");
    expect(dialog.style.left).toBe("210px");
    expect(dialog.style.top).toBe("322px");
    expect(screen.queryByText(/当前页面没有找到对应位置/)).not.toBeInTheDocument();
  });

  it("提示卡比初始估算更高时按实际高度夹回视口，按钮不会掉到屏幕外", async () => {
    // 目标占满中部，提示卡只能贴底：用旧估算 240px 时 top 会被夹到 516px，真实高度 356px 时底部越界
    const rect = {
      left: 300,
      top: 48,
      width: 200,
      height: 576,
      right: 500,
      bottom: 624,
      x: 300,
      y: 48,
      toJSON: () => ({}),
    } as DOMRect;
    const cardRect = { ...rect, width: 380, height: 356 } as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.getAttribute("role") === "dialog" ? cardRect : rect;
    });

    render(
      <MemoryRouter initialEntries={["/"]}>
        <div data-tour="ask-box">示例目标</div>
        <TourDialog open onOpenChange={() => {}} targetTimeoutMs={200} />
      </MemoryRouter>,
    );

    const dialog = screen.getByRole("dialog");
    await waitFor(() => {
      expect(dialog.style.top).toBe("400px");
    });
    expect(dialog.style.left).toBe("210px");
    expect(parseInt(dialog.style.top, 10) + 356).toBe(window.innerHeight - 12);
  });

  it("目标缺失时降级为居中文字卡并提示", async () => {
    const steps: TourStep[] = [
      {
        id: "missing",
        route: "/",
        selector: '[data-tour="does-not-exist"]',
        title: "找不到的目标",
        summary: "这一段是说明文字。",
        action: "点下一步继续。",
      },
    ];
    render(
      <MemoryRouter initialEntries={["/"]}>
        <TourDialog open onOpenChange={() => {}} steps={steps} targetTimeoutMs={30} />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText("当前页面没有找到对应位置，先看文字说明，下一步继续。"),
    ).toBeInTheDocument();
    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("left-1/2");
    expect(dialog.className).toContain("top-1/2");
  });

  it("最后一步按钮显示开始用，点击后完成向导", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const steps: TourStep[] = [
      {
        id: "only",
        route: "/",
        selector: '[data-tour="missing"]',
        title: "唯一步骤",
        summary: "说明。",
        action: "点开始用。",
      },
    ];
    render(
      <MemoryRouter initialEntries={["/"]}>
        <TourDialog open onOpenChange={onOpenChange} steps={steps} targetTimeoutMs={20} />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole("button", { name: "开始用" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(window.localStorage.getItem("vibe-tour-done")).toBe("1");
  });
});
