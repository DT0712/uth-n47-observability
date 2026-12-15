import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Máy bận (chạy song song nhiều tệp) thì lần vẽ đầu có thể quá 1 s mặc định: cho findBy/waitFor chờ tới 3 s.
configure({ asyncUtilTimeout: 3000 });

// ECharts cần canvas thật; trong test thay bằng một thẻ div có nhãn để kiểm biểu đồ có được vẽ hay không.
vi.mock("../components/EChart", async () => {
  const React = await import("react");
  return {
    // data-option: option đã nhận (bỏ hàm) để test kiểm vạch mốc, vùng tô, đường ngưỡng
    EChart: ({ label, className, option }: { label: string; className?: string; option?: unknown }) =>
      React.createElement("div", { role: "img", "aria-label": label, className, "data-option": JSON.stringify(option ?? null) }),
    token: (_: string, fallback: string) => fallback,
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});
