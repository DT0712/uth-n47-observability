// Điểm khởi động: nạp font Lexend và IBM Plex Mono (đóng gói kèm, không cần Internet), bộ màu, rồi gắn ứng dụng vào index.html.
import "@fontsource/lexend/300.css";
import "@fontsource/lexend/400.css";
import "@fontsource/lexend/500.css";
import "@fontsource/lexend/600.css";
import "@fontsource/lexend/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

// Đồng bộ theme ngay khi khởi động
try {
  const savedTheme = localStorage.getItem("obslab_theme");
  if (savedTheme === "dark" || (!savedTheme && typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
    document.documentElement.setAttribute("data-theme", "dark");
  } else {
    document.documentElement.setAttribute("data-theme", "light");
  }
} catch {
  // Dự phòng môi trường không hỗ trợ localStorage
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
