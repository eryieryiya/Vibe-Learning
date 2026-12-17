import { create } from "zustand";

/**
 * 外壳级 UI 状态：命令面板开关与使用向导开关。
 * AppShell 负责注册 Ctrl+K / Cmd+K 并写入 commandOpen，首次进入自动打开向导；
 * CommandPalette 与 TourDialog 订阅这里决定开合（组件本身无 props）。
 */
interface UIState {
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  toggleCommand: () => void;
  tourOpen: boolean;
  setTourOpen: (open: boolean) => void;
}

export const useUIStore = create<UIState>()((set) => ({
  commandOpen: false,
  setCommandOpen: (open) => set({ commandOpen: open }),
  toggleCommand: () => set((state) => ({ commandOpen: !state.commandOpen })),
  tourOpen: false,
  setTourOpen: (open) => set({ tourOpen: open }),
}));
