import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/noto-serif-sc/600.css";
import "./index.css";
import App from "./App";
import { initTheme } from "@/lib/theme";

initTheme();

// PWA：只在生产构建注册 service worker（开发服务器不缓存热更新）
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* 忽略：离线能力不是必需 */
    });
  });
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("找不到 #root 挂载点");

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
