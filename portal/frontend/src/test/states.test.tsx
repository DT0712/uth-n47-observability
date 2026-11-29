import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { chartFont, setPresent } from "../display";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { ToastProvider, useToast } from "../components/Toast";
import { parseCount } from "../hooks/useCountUp";
import { ADMIN, mockFetch, overviewData, overviewRoutes } from "./mockApi";

function Boom(): JSX.Element {
  throw new Error("dữ liệu lạ");
}

describe("trang lỗi và 404 (F8)", () => {
  it("đường dẫn không có hiện trang 404, không tự chuyển về Tổng quan", async () => {
    mockFetch(overviewRoutes());
    sessionStorage.setItem("obslab.token", "tok");
    window.history.pushState({}, "", "/khong-co-trang-nay");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Không có trang này" })).toBeInTheDocument();
    expect(screen.getByText("/khong-co-trang-nay")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/khong-co-trang-nay");
    await waitFor(() => expect(document.title).toBe("Không có trang này · Obslab Portal"));  // F3: tiêu đề tab theo trang
    await userEvent.click(screen.getByRole("link", { name: "Về Tổng quan" }));
    expect(window.location.pathname).toBe("/tong-quan");
    await waitFor(() => expect(document.title).toBe("Tổng quan · Obslab Portal"));
    expect(screen.getByRole("link", { name: "Obslab Portal, về Tổng quan" })).toHaveAttribute("href", "/tong-quan");
  });

  it("lỗi khi vẽ giao diện hiện thông báo thay vì trắng trang", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    expect(screen.getByRole("heading", { name: "Trang gặp lỗi khi hiển thị" })).toBeInTheDocument();
    expect(screen.getByText(/dữ liệu lạ/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tải lại trang" })).toBeInTheDocument();
    spy.mockRestore();
  });

  it("đổi trang thì thử vẽ lại", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(<ErrorBoundary resetKey="/a"><Boom /></ErrorBoundary>);
    expect(screen.getByRole("heading", { name: "Trang gặp lỗi khi hiển thị" })).toBeInTheDocument();
    rerender(<ErrorBoundary resetKey="/b"><p>Trang mới</p></ErrorBoundary>);
    expect(screen.getByText("Trang mới")).toBeInTheDocument();
    spy.mockRestore();
  });
});

describe("skeleton khi đang tải (F1)", () => {
  it("tổng quan chưa có dữ liệu: ô KPI, bảng, biểu đồ hiện khung đang tải, không báo 'không có sự cố'", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      if (new URL(String(input), "http://localhost").pathname === "/api/auth/me") {
        return new Response(JSON.stringify(ADMIN), { status: 200 });
      }
      return new Promise<Response>(() => {});  // dữ liệu không bao giờ về
    }));
    sessionStorage.setItem("obslab.token", "tok");
    window.history.pushState({}, "", "/tong-quan");
    render(<App />);
    expect(await screen.findByLabelText("Sự cố đang mở: đang tải")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Đang tải biểu đồ CPU" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Đang tải máy chủ" })).toBeInTheDocument();
    expect(screen.queryByText("Không có sự cố đang mở.")).not.toBeInTheDocument();
    expect(screen.queryByText("Đang tải…")).not.toBeInTheDocument();
  });
});

describe("toast (F2)", () => {
  function Buttons() {
    const toast = useToast();
    return (
      <>
        <button onClick={() => toast.success("Đã lưu")}>ok</button>
        <button onClick={() => toast.error("Không lưu được")}>err</button>
      </>
    );
  }

  it("thành công tự ẩn sau 4 s, lỗi là alert và đóng được", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<ToastProvider><Buttons /></ToastProvider>);
    act(() => screen.getByText("ok").click());
    expect(screen.getByText("Đã lưu")).toBeInTheDocument();
    act(() => screen.getByText("err").click());
    expect(screen.getByRole("alert")).toHaveTextContent("Không lưu được");
    act(() => vi.advanceTimersByTime(4100));
    expect(screen.queryByText("Đã lưu")).not.toBeInTheDocument();
    expect(screen.getByText("Không lưu được")).toBeInTheDocument();  // lỗi giữ lâu hơn
    act(() => screen.getByRole("button", { name: "Đóng thông báo" }).click());
    expect(screen.queryByText("Không lưu được")).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});

describe("chế độ Trình chiếu (F4)", () => {
  it("bật/tắt từ thanh menu, gắn data-present lên <html> và nhớ qua localStorage", async () => {
    mockFetch(overviewRoutes());
    sessionStorage.setItem("obslab.token", "tok");
    window.history.pushState({}, "", "/tong-quan");
    render(<App />);
    const btn = await screen.findByRole("button", { name: "Trình chiếu" });
    expect(btn).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(btn);
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.hasAttribute("data-present")).toBe(true);
    expect(localStorage.getItem("obslab.present")).toBe("1");
    await userEvent.click(btn);
    expect(document.documentElement.hasAttribute("data-present")).toBe(false);
    expect(localStorage.getItem("obslab.present")).toBe("0");
  });

  it("biểu đồ tăng cỡ chữ khi bật", () => {
    expect(chartFont(11)).toBe(11);
    setPresent(true);
    expect(chartFont(11)).toBeGreaterThan(13);
    setPresent(false);
  });
});

describe("màn hình NOC trong chế độ Trình chiếu", () => {
  const base = overviewData().latest_incidents[0];
  function setup(items: typeof base[]) {
    const state = { items };
    mockFetch({
      ...overviewRoutes(),
      "/api/incidents": () => ({ body: { items: state.items, total: state.items.length, page: 1, page_size: 200 } }),
    });
    sessionStorage.setItem("obslab.token", "tok");
    window.history.pushState({}, "", "/tong-quan");
    return state;
  }

  it("chế độ thường không có dải trạng thái", async () => {
    setup([]);
    render(<App />);
    await screen.findByRole("button", { name: "Trình chiếu" });
    expect(screen.queryByRole("region", { name: "Trạng thái trung tâm giám sát" })).not.toBeInTheDocument();
  });

  it("dải trạng thái: ổn định khi không có sự cố, đỏ khi có", async () => {
    const state = setup([]);
    setPresent(true);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    expect(await screen.findByText("HỆ THỐNG ỔN ĐỊNH")).toHaveClass("ok");
    state.items = [base];
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    expect(await screen.findByText("ĐANG CÓ SỰ CỐ: 1")).toHaveClass("bad");
    vi.useRealTimers();
    act(() => setPresent(false));
  });

  it("chỉ báo sự cố mới mở sau khi bật chế độ, kèm nhãn thử nghiệm; tự ẩn sau 6 s", async () => {
    const state = setup([base]);  // #7 có sẵn: không báo
    setPresent(true);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    await screen.findByText("ĐANG CÓ SỰ CỐ: 1");
    expect(screen.queryByText("SỰ CỐ MỚI")).not.toBeInTheDocument();
    state.items = [{ ...base, id: 8, alertname: "HostHighCpu", host: "web", severity: "warning", fault_run_id: 3 }, base];
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    expect(await screen.findByText("SỰ CỐ MỚI")).toBeInTheDocument();
    expect(screen.getByText("HostHighCpu", { selector: ".noc-alert-name" })).toBeInTheDocument();
    expect(screen.getByText("THỬ NGHIỆM · kịch bản #3")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(6100); });
    expect(screen.queryByText("SỰ CỐ MỚI")).not.toBeInTheDocument();
    vi.useRealTimers();
    act(() => setPresent(false));
  });

  it("phím →/← chuyển trang theo vòng, Esc thoát chế độ", async () => {
    setup([]);
    setPresent(true);
    render(<App />);
    await screen.findByText("HỆ THỐNG ỔN ĐỊNH");
    await userEvent.keyboard("{ArrowRight}");
    expect(window.location.pathname).toBe("/may-dich-vu");
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(window.location.pathname).toBe("/su-co");
    await userEvent.keyboard("{Escape}");
    expect(document.documentElement.hasAttribute("data-present")).toBe(false);
    expect(screen.queryByText("HỆ THỐNG ỔN ĐỊNH")).not.toBeInTheDocument();
  });

  it("đọc được số KPI kiểu Việt để đếm", () => {
    expect(parseCount(12)).toEqual({ n: 12, decimals: 0, suffix: "" });
    expect(parseCount("91,7 s")).toEqual({ n: 91.7, decimals: 1, suffix: " s" });
    expect(parseCount("1.234")).toEqual({ n: 1234, decimals: 0, suffix: "" });
    expect(parseCount("—")).toBeNull();
  });
});
