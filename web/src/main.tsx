import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/noto-serif-sc/600.css";
import "./index.css";
import App from "./App";
import { initTheme } from "@/lib/theme";

initTheme();

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("找不到 #root 挂载点");

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
