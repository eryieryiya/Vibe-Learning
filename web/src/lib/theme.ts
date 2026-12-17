import { useSyncExternalStore } from "react";

/**
 * 主题：默认跟随 prefers-color-scheme，手动切换后写 localStorage 持久化。
 * index.html 里有一段同逻辑的内联脚本在首帧前落地 class，避免刷新闪白。
 */
export type ThemeMode = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "vibe-theme";

interface ThemeSnapshot {
  mode: ThemeMode;
  resolved: ResolvedTheme;
}

const listeners = new Set<() => void>();
let systemMedia: MediaQueryList | null = null;

function readStoredMode(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return raw === "light" || raw === "dark" ? raw : "system";
  } catch {
    return "system";
  }
}

function prefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function resolve(mode: ThemeMode): ResolvedTheme {
  if (mode === "system") return prefersDark() ? "dark" : "light";
  return mode;
}

let currentMode: ThemeMode = readStoredMode();
let snapshot: ThemeSnapshot = { mode: currentMode, resolved: resolve(currentMode) };

function apply(): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("dark", snapshot.resolved === "dark");
  root.style.colorScheme = snapshot.resolved;
}

function emit(): void {
  snapshot = { mode: currentMode, resolved: resolve(currentMode) };
  apply();
  for (const listener of listeners) listener();
}

function onSystemChange(): void {
  if (currentMode === "system") emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined" && typeof window.matchMedia === "function") {
    systemMedia = window.matchMedia("(prefers-color-scheme: dark)");
    systemMedia.addEventListener("change", onSystemChange);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && systemMedia) {
      systemMedia.removeEventListener("change", onSystemChange);
      systemMedia = null;
    }
  };
}

/** 启动时调用一次：把当前主题落到 <html> 上 */
export function initTheme(): void {
  apply();
}

export function getTheme(): ThemeMode {
  return currentMode;
}

export function getResolvedTheme(): ResolvedTheme {
  return snapshot.resolved;
}

export function setTheme(mode: ThemeMode): void {
  currentMode = mode;
  try {
    if (mode === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    /* 隐私模式下写不进去，本次会话内仍生效 */
  }
  emit();
}

/** 在深浅之间切换（不经过 system） */
export function toggleTheme(): void {
  setTheme(snapshot.resolved === "dark" ? "light" : "dark");
}

export function useTheme(): {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
} {
  const state = useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => ({ mode: "system", resolved: "light" }) as ThemeSnapshot,
  );
  return { mode: state.mode, resolved: state.resolved, setTheme, toggleTheme };
}
