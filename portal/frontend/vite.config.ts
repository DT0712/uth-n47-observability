/// <reference types="vitest" />
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// Khi phát triển: frontend chạy ở :5173, chuyển tiếp /api tới backend chạy trên máy (:8000).
// Cổng 8000 bị chương trình khác dùng thì chạy backend cổng khác và đặt PORTAL_API_URL (vd. http://127.0.0.1:8001).
const API = loadEnv("", ".", "PORTAL_").PORTAL_API_URL || "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": API },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    css: { include: [/\?raw$/] }, // chỉ đọc CSS khi test xin nguyên văn (tuong-phan.test.ts)
  },
});
