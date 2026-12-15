// Test GĐ6 nâng cấp: polling không vẽ lại khi dữ liệu không đổi, chú giải chỉ số bằng bàn phím, tiêu điểm hộp thoại,
// trạng thái lỗi/đang tải, lần chạy trên dải NOC.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { Ago } from "../components/Ago";
import { FormModal } from "../components/Modal";
import { Help, TERMS } from "../components/Term";
import { setPresent } from "../display";
import { share } from "../hooks/share";
import { usePolling } from "../hooks/usePolling";
import { ADMIN, mockFetch, overviewRoutes } from "./mockApi";

const draws = vi.hoisted(() => ({ count: {} as Record<string, number> }));
vi.mock("../components/EChart", async () => {
  const React = await import("react");
  return {
    EChart: ({ label }: { label: string }) => {
      draws.count[label] = (draws.count[label] ?? 0) + 1;
      return React.createElement("div", { role: "img", "aria-label": label });
    },
    token: (_: string, fallback: string) => fallback,
  };
});

afterEach(() => {
  vi.useRealTimers();
  act(() => setPresent(false));
});

const t0 = Date.now();
const iso = (dt: number) => new Date(t0 + dt * 1000).toISOString();
const STEP = { idx: 0, scenario: "cpu", host: "web", params: {}, start_after_s: 0, hold_s: 240, status: "running", root_alert: "HostHighCpu",
               expected_alerts: ["HostHighCpu"], injected_at: iso(-60), recovered_at: null, stop_reason: null, error: null,
               first_detection_s: null, root_detection_s: null, root_resolved_s: null };
const RUN = { id: 12, scenario: "cpu", host: "web", params: {}, status: "running", mode: "measure", case: "cpu web", valid: true, invalid_reasons: [],
              root_alert: "HostHighCpu", expected_alerts: ["HostHighCpu"], requested_by: "admin", requested_at: iso(-61), injected_at: iso(-60),
              recovered_at: null, stop_reason: null, first_detection_s: null, root_detection_s: null, root_resolved_s: null, error: null, hold_s: 240,
              max_total_s: 240, note: null, template_id: null, template_snapshot: null, vm_clock_offset_s: 0, eval_lag_s: 0, config: {}, alerts: [], steps: [STEP] };
const IMPACT = { t0: iso(-60), baseline_s: 300, start: iso(-360), end: iso(0), step_s: 15, metrics_available: true, probes: [], score: 20, level: "low",
                 roles: { root: 0, expected: 0, extra: 0, unrelated: 0 }, parts: {}, missing: [], floor_reasons: [], targets: [],
                 metrics: [{ key: "latency_p95", title: "Latency p95 (demo-app)", unit: "s", bad: "up", baseline: 0.05, current: 0.05, worst: 0.05,
                             change_pct: 0, worst_change_pct: 0, spark: [[1, 0.05], [2, 0.05]] }] };
const event = (id: string) => ({ id, at: iso(-5), kind: "x", severity: "info", step_idx: 0, title: `Sự kiện ${id}`, detail: null });
const SERIES = { start: iso(-360), end: iso(0), step_s: 15, series: [{ metric: "cpu", label: "web", unit: "%", threshold: 85, points: [[1, 5], [2, 96]] }] };
const HOSTS = [{ id: 1, name: "web", address: null, prom_instance: "web", grafana_dashboard_uid: null, description: null, enabled: true, grafana_url: null, services: [] }];

function open(path: string, routes: Record<string, unknown>) {
  sessionStorage.setItem("obslab.token", "tok");
  window.history.pushState({}, "", path);
  const calls = mockFetch({ "GET /api/auth/me": ADMIN, ...routes });
  return { calls, ...render(<App />) };
}
const fail = () => ({ status: 503, body: { error: { code: "x", message: "backend hỏng" } } });

describe("polling không vẽ lại khi dữ liệu không đổi", () => {
  it("share giữ tham chiếu của phần không đổi", () => {
    const a = { x: { n: 1 }, list: [{ id: 1 }, { id: 2 }], gone: 1 };
    expect(share(a, structuredClone(a))).toBe(a);
    const b = share(a, { x: { n: 1 }, list: [{ id: 1 }, { id: 3 }], gone: 1 });
    expect(b).not.toBe(a);
    expect(b.x).toBe(a.x);
    expect(b.list[0]).toBe(a.list[0]);
    expect(b.list[1]).toEqual({ id: 3 });
    expect(share(a, { x: { n: 1 }, list: a.list })).toEqual({ x: { n: 1 }, list: a.list });  // bớt khóa vẫn là đổi
    expect(share([1, 2], [1])).toEqual([1]);
    expect(share({ a: undefined }, { b: undefined })).toEqual({ b: undefined });
    expect(share(null, { a: 1 })).toEqual({ a: 1 });
    expect(share([1], { 0: 1 })).toEqual({ 0: 1 });
  });

  it("hook: nhiều lần tải cùng nội dung chỉ vẽ một lần, đổi nội dung thì vẽ lại", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let value = { n: 1 };
    let fetched = 0;
    function Probe() {
      const renders = useRef(0);
      renders.current++;
      const d = usePolling(async () => { fetched++; return { ...value }; }, [], 3000).data;
      return <p>{`n=${d?.n} vẽ=${renders.current}`}</p>;
    }
    render(<Probe />);
    const first = (await screen.findByText(/n=1/)).textContent;
    await act(async () => { await vi.advanceTimersByTimeAsync(9100); });
    expect(fetched).toBeGreaterThanOrEqual(4);
    expect(screen.getByText(/n=1/).textContent).toBe(first);
    value = { n: 2 };
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    expect(screen.getByText(/n=2/)).toBeInTheDocument();
  });

  it("trang chi tiết: biểu đồ không vẽ lại sau nhiều lần polling, kể cả khi có sự kiện mới", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const events = [event("a")];
    const { calls } = open("/kich-ban-loi/12", {
      "/api/faults/runs/12": RUN, "/api/faults/runs/12/impact": IMPACT, "/api/hosts": HOSTS, "/api/hosts/1/metrics": SERIES,
      "/api/faults/runs/12/timeline": () => ({ body: { now: iso(0), prometheus_available: true, pending: [], events: [...events] } }),
      "/api/alerts": { items: [], total: 0, page: 1, page_size: 20 }, "/api/overview": overviewRoutes()["/api/overview"],
    });
    const chart = "Biểu đồ CPU web quanh lần chạy";
    await screen.findByRole("img", { name: chart });
    await screen.findByRole("img", { name: "Diễn biến Latency p95 (demo-app)" });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    const before = { ...draws.count };
    const polls = () => calls.filter((c) => c.url.pathname === "/api/faults/runs/12").length;
    const n = polls();
    events.push(event("b"));
    await act(async () => { await vi.advanceTimersByTimeAsync(9500); });
    expect(await screen.findByText("Sự kiện b")).toBeInTheDocument();
    expect(polls()).toBeGreaterThanOrEqual(n + 3);
    expect(draws.count).toEqual(before);
  });

  it("chữ thời gian tương đối vẫn tự chạy dù trang không vẽ lại", async () => {
    vi.useFakeTimers();
    render(<Ago at={new Date(Date.now() - 50_000).toISOString()} />);
    expect(screen.getByText("50 giây trước")).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(screen.getByText("1 phút trước")).toBeInTheDocument();
  });
});

describe("chú giải chỉ số", () => {
  it("mở bằng bàn phím, nối aria-describedby, Esc chỉ đóng chú giải", async () => {
    const closed = vi.fn();
    render(<FormModal title="Hộp" submitLabel="Lưu" onSubmit={async () => undefined} onClose={closed}><input aria-label="tên" /><Help term="floor" /></FormModal>);
    const btn = screen.getByRole("button", { name: "Giải thích: Sàn điểm 70" });
    act(() => btn.focus());
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent(TERMS.floor[1]);
    expect(btn).toHaveAccessibleDescription(`${TERMS.floor[0]} ${TERMS.floor[1]}`);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(closed).toHaveBeenCalledOnce();
  });

  it("trang chi tiết có chú giải cho T0, T1, phát hiện, p95, điểm ảnh hưởng, chế độ", async () => {
    open("/kich-ban-loi/12", { "/api/faults/runs/12": RUN, "/api/faults/runs/12/impact": IMPACT });
    await screen.findByRole("img", { name: "Diễn biến Latency p95 (demo-app)" });
    for (const k of ["t0", "t1", "detection", "first", "resolved", "latency_p95", "impact", "roles", "mode", "eval_lag", "clock"] as const) {
      expect(screen.getAllByRole("button", { name: `Giải thích: ${TERMS[k][0]}` }).length).toBeGreaterThan(0);
    }
  });
});

describe("hộp thoại", () => {
  it("đưa tiêu điểm vào trong, Tab quay vòng, đóng thì trả về nút đã mở", async () => {
    const { rerender } = render(<button>mở</button>);
    const opener = screen.getByRole("button", { name: "mở" });
    opener.focus();
    const modal = <FormModal title="Hộp" submitLabel="Lưu" onSubmit={async () => undefined} onClose={() => undefined}><input aria-label="tên" /></FormModal>;
    rerender(<><button>mở</button>{modal}</>);
    const box = screen.getByRole("dialog");
    expect(screen.getByLabelText("tên")).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(within(box).getByRole("button", { name: "Lưu" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByLabelText("tên")).toHaveFocus();
    rerender(<><button>mở</button></>);
    expect(screen.getByRole("button", { name: "mở" })).toHaveFocus();
  });
});

describe("trạng thái lỗi", () => {
  it("chi tiết: từng phần hỏng thì báo lỗi ở đúng phần đó", async () => {
    open("/kich-ban-loi/12", { "/api/faults/runs/12": RUN, "/api/faults/runs/12/impact": fail, "/api/faults/runs/12/timeline": fail, "/api/hosts": fail,
                               "/api/alerts": fail, "/api/overview": fail });
    expect(await screen.findByText("Không tải được số liệu ảnh hưởng: backend hỏng")).toHaveAttribute("role", "alert");
    expect(await screen.findByText("Không tải được luồng sự kiện: backend hỏng")).toBeInTheDocument();
    expect(await screen.findByText("Không tải được danh sách máy: backend hỏng")).toBeInTheDocument();
    expect(await screen.findByText(/Không tải được đủ trạng thái của lab/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "#12 cpu web" })).toBeInTheDocument();
  });

  it("danh sách: lỗi API không bị hiểu nhầm là không có lần chạy", async () => {
    open("/kich-ban-loi", { "/api/faults/runs": fail, "/api/faults/scenarios": fail, "/api/faults/locks": fail, "/api/faults/lab-lock": fail });
    expect(await screen.findByText("Không tải được lần chạy đang hoạt động: backend hỏng")).toBeInTheDocument();
    expect(await screen.findByText("Không tải được danh mục kịch bản: backend hỏng")).toBeInTheDocument();
    expect(await screen.findByText("Không tải được lịch sử: backend hỏng")).toBeInTheDocument();
    expect(screen.queryByText("Không có lần chạy nào đang hoạt động.")).toBeNull();
  });
});

describe("dải trạng thái NOC", () => {
  it("hiện lần chạy đang hoạt động, bấm để mở trang giám sát; hết chạy thì mất", async () => {
    let items: unknown[] = [RUN];
    setPresent(true);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = open("/tong-quan", { ...overviewRoutes(), "/api/faults/runs": () => ({ body: { items, total: items.length, page: 1, page_size: 20 } }) });
    const strip = await screen.findByRole("region", { name: "Trạng thái trung tâm giám sát" });
    const chip = await within(strip).findByRole("link", { name: "Kịch bản lỗi đang chạy: #12 cpu web, Đang gây lỗi" });
    expect(chip).toHaveAttribute("href", "/kich-ban-loi/12");
    expect(chip).toHaveTextContent(/1:0\d/);
    expect(calls.find((c) => c.url.pathname === "/api/faults/runs")!.url.searchParams.get("status")).toBe("pending,running,recovering");
    items = [];
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    await waitFor(() => expect(within(strip).queryByRole("link")).toBeNull());
    fireEvent.keyDown(window, { key: "Escape" });
  });
});
