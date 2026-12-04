// Hook quản lý giao diện Sáng / Tối, lưu vào localStorage('obslab_theme') và gắn attribute data-theme lên <html>.
import { useState, useEffect, useCallback } from "react";

export type Theme = "light" | "dark";

function getInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem("obslab_theme");
    if (saved === "dark" || saved === "light") return saved;
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
  } catch {
    // Dự phòng môi trường không hỗ trợ localStorage hoặc matchMedia
  }
  return "light";
}

let currentTheme: Theme = getInitialTheme();
const listeners = new Set<(t: Theme) => void>();

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(currentTheme);

  useEffect(() => {
    try {
      document.documentElement.setAttribute("data-theme", theme);
    } catch {
      // Bỏ qua trong môi trường không có DOM
    }
  }, [theme]);

  useEffect(() => {
    const handler = (t: Theme) => setThemeState(t);
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
    };
  }, []);

  const setTheme = useCallback((t: Theme) => {
    currentTheme = t;
    try {
      document.documentElement.setAttribute("data-theme", t);
      localStorage.setItem("obslab_theme", t);
    } catch {
      // Bỏ qua lỗi truy cập storage
    }
    listeners.forEach((l) => l(t));
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(currentTheme === "dark" ? "light" : "dark");
  }, [setTheme]);

  return { theme, toggleTheme, setTheme };
}
