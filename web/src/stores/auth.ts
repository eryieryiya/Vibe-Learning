import { create } from "zustand";
import { authMe, type AuthUser, type Quota } from "@/lib/api/auth";

/** 账号状态：本地模式（auth=false）也记在里面，界面用来决定显示「游客/邮箱」还是「本机」 */
interface AuthState {
  mode: "local" | "account";
  user: AuthUser | null;
  quota: Quota | null;
  setUser: (user: AuthUser | null, quota?: Quota | null) => void;
  refresh: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()((set) => ({
  mode: "local",
  user: null,
  quota: null,
  setUser: (user, quota) =>
    set({ user, quota: quota ?? null, mode: user ? "account" : "local" }),
  refresh: async () => {
    try {
      const res = await authMe();
      if (!res.auth) {
        set({ mode: "local", user: null, quota: null });
        return;
      }
      set({ mode: "account", user: res.user ?? null, quota: res.quota ?? null });
    } catch {
      set({ mode: "local" });
    }
  },
}));
