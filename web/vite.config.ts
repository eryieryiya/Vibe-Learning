import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/**
 * @fontsource 的每个 @font-face 都同时给出 woff2 与 woff 两个源。
 * 两套都进 dist 会让标题字体（Noto Serif SC 600）从约 3 MB 涨到约 7 MB，超出 6 MB 预算，
 * 所以构建期只保留 woff2：unicode-range 子集不变，现代浏览器全部支持 woff2。
 * 若将来放宽预算或换字体，删掉这个插件即可。
 */
function fontsourceWoff2Only(): Plugin {
  return {
    name: "fontsource-woff2-only",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("@fontsource") || !id.endsWith(".css")) return null;
      const next = code.replace(/,\s*url\([^)]*\.woff\)\s*format\(['"]woff['"]\)/g, "");
      return next === code ? null : { code: next, map: null };
    },
  };
}

export default defineConfig({
  // 后端在根路径提供静态文件与 SPA 回退
  base: "/",
  plugins: [fontsourceWoff2Only(), react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:8770", changeOrigin: false },
      "/healthz": { target: "http://127.0.0.1:8770", changeOrigin: false },
    },
  },
  preview: {
    port: 4173,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    // 后端 CSP 没有放开 font-src，data: 字体会被拦掉：小于 4 KB 的字体子集也必须落成文件
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: "jsdom",
    globals: false,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    restoreMocks: true,
  },
});
