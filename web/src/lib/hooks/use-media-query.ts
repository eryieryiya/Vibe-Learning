import { useEffect, useState } from "react";

/** 宽屏阈值（px）：≥ 该值三栏各自独立滚动，< 该值单列整页滚动；与 index.css 的 --breakpoint-wide 一致 */
export const WIDE_BREAKPOINT = 1280;

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const onChange = () => setMatches(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}

export function useIsWide(): boolean {
  return useMediaQuery(`(min-width: ${WIDE_BREAKPOINT}px)`);
}
