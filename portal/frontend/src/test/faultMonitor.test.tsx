// Test GĐ3 nâng cấp: giám sát trực tiếp lần chạy (pha, đếm ngược, ảnh hưởng, luồng sự kiện, sơ đồ lab, biểu đồ có mốc).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import { ADMIN, mockFetch } from "./mockApi";

const now = Date.now();
const iso = (dt: number) => new Date(now + dt * 1000).toISOString();

const RUN = {
  id: 12, scenario: "service-stop", host: "web", params: { service: "nginx" }, status: "running", mode: "measure", case: "dừng nginx",
  valid: true, invalid_reasons: [], root_alert: "NginxDown", expected_alerts: ["NginxDown", "EndpointDown"], requested_by: "admin",
  requested_at: iso(-61), injected_at: iso(-60), recovered_at: null, stop_reason: null, first_detection_s: 39.4, root_detection_s: 39.4,
  root_resolved_s: null, error: null, hold_s: 240, max_total_s: 240, note: null, template_id: null, template_snapshot: null,
  vm_clock_offset_s: 0, eval_lag_s: 0, config: { scrape_interval_s: 15, match_labels: { host: "web" } },
  alerts: [{ alert_episode_id: 1, alertname: "NginxDown", instance: "web", role: "root", delay_s: 39.4, received_at: iso(-21), step_idx: 0 }],
  steps: [{ idx: 0, scenario: "service-stop", host: "web", params: { service: "nginx" }, start_after_s: 0, hold_s: 240, status: "running",
            root_alert: "NginxDown", expected_alerts: ["NginxDown"], injected_at: iso(-60), recovered_at: null, stop_reason: null,
            error: null, first_detection_s: 39.4, root_detection_s: 39.4, root_resolved_s: null }],
};
const metric = (key: string, title: string, unit: string, bad: string, baseline: number, current: number, change: number | null) => ({
  key, title, unit, bad, baseline, current, worst: current, change_pct: change, worst_change_pct: change,
  spark: [[now / 1000 - 300, baseline], [now / 1000, current]] });
const IMPACT = {
  t0: iso(-60), baseline_s: 300, start: iso(-360), end: iso(0), step_s: 15, metrics_available: true,
  metrics: [metric("probe_success", "Probe thành công", "ratio", "down", 1, 1 / 3, -66.7),
            metric("error_ratio", "Tỷ lệ lỗi 5xx (demo-app)", "ratio", "up", 0, 0, null),
            metric("latency_p95", "Latency p95 (demo-app)", "s", "up", 0.047, 0.094, 100),
            metric("request_rate", "Lưu lượng nginx", "rps", "down", 6.2, 0, -100)],
  probes: [{ instance: "db:5432", value: 1 }, { instance: "http://web/health", value: 0 }, { instance: "web:80", value: 0 }],
  roles: { root: 1, expected: 1, extra: 0, unrelated: 1 }, score: 70, level: "high",
  parts: { probe_success: 20, request_rate: 20, error_ratio: 0, latency_p95: 4.5, spread: 5 }, missing: [],
  floor_reasons: ["probe thành công chỉ còn 33%", "lưu lượng nginx giảm 100%"],
  targets: [{ key: "up-nginx", title: "Dịch vụ nginx", unit: "up", bad: "down", threshold: null, baseline: 1, current: 0, worst: 0,
              change_pct: -100, worst_change_pct: -100, breached: true, worst_breached: true, spark: [[now / 1000 - 300, 1], [now / 1000, 0]] }],
};
const ev = (id: string, dt: number, severity: string, title: string, kind = "x") =>
  ({ id, at: iso(dt), kind, severity, step_idx: 0, title, detail: null });
const TIMELINE = {
  now: iso(0), prometheus_available: true,
  pending: [{ alertname: "EndpointDown", instance: "web:80", host: "web", severity: "critical" }],
  events: [ev("a", -61, "info", "Bắt đầu lần chạy #12: dừng nginx"), ev("b", -60, "warning", "Bước 1: dừng nginx trên web: gây lỗi"),
           ev("c", -26, "critical", "Prometheus bắn NginxDown (web)"), ev("d", -21, "critical", "Portal nhận NginxDown (web)")],
};
const HOSTS = [
  { id: 1, name: "web", address: null, prom_instance: "web", grafana_dashboard_uid: null, description: null, enabled: true, grafana_url: null,
    services: [{ id: 11, host_id: 1, name: "nginx", kind: "web", prom_labels: { service: "nginx" }, probe_instance: "web:80",
                 grafana_dashboard_uid: null, enabled: true, grafana_url: null }] },
];
const SERIES = { start: iso(-360), end: iso(0), step_s: 15, series: [
  { metric: "up", label: "", unit: "0/1", threshold: null, points: [[now / 1000 - 120, 1], [now / 1000, 0]] },
  { metric: "probe_success", label: "", unit: "0/1", threshold: null, points: [[now / 1000 - 120, 1], [now / 1000, 0]] },
  { metric: "probe_duration", label: "", unit: "s", threshold: null, points: [[now / 1000, 0.01]] }] };
const ALERTS = { items: [{ id: 3, alertname: "NginxDown", instance: "web", host: "web", service: "nginx", severity: "critical", status: "firing",
                           starts_at: iso(-26), first_received_at: iso(-21), incident_id: 4 }], total: 1, page: 1, page_size: 20 };

function routes(extra: Record<string, unknown> = {}) {
  return {
    "GET /api/auth/me": ADMIN, "/api/faults/runs/12": RUN, "/api/faults/runs/12/impact": IMPACT,
    "/api/faults/runs/12/timeline": TIMELINE, "/api/hosts": HOSTS, "/api/services/11/metrics": SERIES, "/api/alerts": ALERTS,
    ...extra,
  };
}

function openAt(path: string) {
  sessionStorage.setItem("obslab.token", "tok");
  window.history.pushState({}, "", path);
  return render(<App />);
}

describe("giám sát trực tiếp lần chạy", () => {
  it("pha, đếm ngược, ảnh hưởng và đếm vai trò", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi/12");
    const phases = await screen.findByRole("list", { name: "Các pha của lần chạy" });
    expect(within(phases).getByText("Gây lỗi").closest("li")).toHaveAttribute("aria-current", "step");
    const bar = screen.getByRole("progressbar", { name: "Thời gian lần chạy" });
    expect(Number(bar.getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(59);
    expect(bar).toHaveAttribute("aria-valuemax", "240");
    expect(await screen.findByLabelText("Ảnh hưởng người dùng: 70 ( /100 · cao)")).toBeInTheDocument();
    expect(screen.getByLabelText("Probe thành công: 33%, thay đổi -66.7%")).toBeInTheDocument();
    expect(screen.getByLabelText("Lưu lượng nginx: 0.0 req/s, thay đổi -100.0%")).toBeInTheDocument();
    expect(screen.getByLabelText("Tỷ lệ lỗi 5xx (demo-app): 0.0%, thay đổi —")).toBeInTheDocument();
    expect(screen.getByText("Mức cao vì probe thành công chỉ còn 33%; lưu lượng nginx giảm 100%.")).toBeInTheDocument();
    const target = screen.getByRole("group", { name: "Tải trên đối tượng bị gây lỗi" });
    expect(within(target).getByRole("group", { name: "Dịch vụ nginx: đã dừng, dịch vụ dừng" })).toBeInTheDocument();
    const roles = screen.getByRole("list", { name: "Cảnh báo theo vai trò" });
    expect(within(roles).getByLabelText("Không liên quan: 1")).toBeInTheDocument();
    // biểu đồ của dịch vụ bị dừng, có mốc lần chạy
    expect(await screen.findByRole("img", { name: "Biểu đồ nginx: probe quanh lần chạy" })).toBeInTheDocument();
  });

  it("luồng sự kiện: pending, lọc mức độ, tự cuộn và Về mới nhất", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi/12");
    const list = await screen.findByRole("list", { name: "Sự kiện của lần chạy" });
    await within(list).findByText("Portal nhận NginxDown (web)");
    expect(within(screen.getByRole("list", { name: "Cảnh báo đang pending" })).getByText("EndpointDown")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Nghiêm trọng" }));
    expect(within(list).queryByText("Portal nhận NginxDown (web)")).toBeNull();
    expect(within(list).getByText("Bước 1: dừng nginx trên web: gây lỗi")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Nghiêm trọng" }));
    // người dùng cuộn lên: tạm dừng tự cuộn, hiện nút Về mới nhất
    Object.defineProperty(list, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(list, "clientHeight", { configurable: true, value: 300 });
    list.scrollTop = 100;
    fireEvent.scroll(list);
    const latest = await screen.findByRole("button", { name: "Về mới nhất" });
    await userEvent.click(latest);
    expect(list.scrollTop).toBe(1000);
    expect(screen.queryByRole("button", { name: "Về mới nhất" })).toBeNull();
  });

  it("sơ đồ lab: trạng thái theo cảnh báo, chọn node bằng danh sách", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi/12");
    const nodes = await screen.findByRole("list", { name: "Các node của lab" });
    const nginx = await within(nodes).findByRole("button", { name: /^nginx.*nghiêm trọng, bị gây lỗi$/ });
    await userEvent.click(nginx);
    const panel = screen.getByRole("region", { name: "Chi tiết node nginx" });
    expect(within(panel).getByText("NginxDown")).toBeInTheDocument();
    expect(within(panel).getByText("probe web:80")).toBeInTheDocument();
    expect(nginx).toHaveAttribute("aria-pressed", "true");
  });

  it("thẻ Ảnh hưởng cảnh báo khi số liệu bị gián đoạn", async () => {
    mockFetch(routes({ "/api/faults/runs/12/impact": { ...IMPACT, gap_s: 60 } }));
    openAt("/kich-ban-loi/12");
    expect(await screen.findByText(/Số liệu bị gián đoạn, điểm có thể thấp hơn thực tế/)).toBeInTheDocument();
  });

  it("thẻ Ảnh hưởng ghi rõ baseline đã thu ngắn và lần chạy làm lệch", async () => {
    mockFetch(routes({ "/api/faults/runs/12/impact": { ...IMPACT, baseline_s: 84, baseline_affected_by: 11 } }));
    openAt("/kich-ban-loi/12");
    expect(await screen.findByText("Baseline bị ảnh hưởng bởi lần chạy #11, % thay đổi có thể sai.")).toBeInTheDocument();
    expect(screen.getByText("So với trung bình 1,4 phút trước lúc gây lỗi")).toBeInTheDocument();
  });

  it("Prometheus lỗi và lần chạy chưa gây lỗi vẫn hiển thị được", async () => {
    mockFetch(routes({
      "/api/faults/runs/12": { ...RUN, status: "pending", injected_at: null, steps: [{ ...RUN.steps[0], status: "pending", injected_at: null }] },
      "/api/faults/runs/12/impact": { ...IMPACT, t0: null, start: null, end: null, metrics: [], probes: [], score: null, level: null,
                                      metrics_available: false, parts: { spread: 0 }, targets: [], floor_reasons: [] },
      "/api/faults/runs/12/timeline": { ...TIMELINE, pending: [], prometheus_available: false, events: [TIMELINE.events[0]] },
    }));
    openAt("/kich-ban-loi/12");
    expect(await screen.findByText("Không đọc được Prometheus: chưa tính được chỉ số ảnh hưởng.")).toBeInTheDocument();
    expect(screen.getByLabelText("Ảnh hưởng người dùng: —")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Chỉ số của đối tượng bị gây lỗi" })).toBeNull();
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Các pha của lần chạy" })).getByText("Chuẩn bị").closest("li"))
      .toHaveAttribute("aria-current", "step"));
  });

  it("kịch bản CPU: điểm người dùng thấp nhưng ô đối tượng báo vượt ngưỡng", async () => {
    mockFetch(routes({
      "/api/faults/runs/12/impact": { ...IMPACT, score: 0, level: "low", floor_reasons: [], targets: [
        { key: "cpu-web", title: "CPU web", unit: "%", bad: "up", threshold: 85, baseline: 2.8, current: 96, worst: 96, change_pct: 3328,
          worst_change_pct: 3328, breached: true, worst_breached: true, spark: [[now / 1000 - 300, 2.8], [now / 1000, 96]] }] },
    }));
    openAt("/kich-ban-loi/12");
    expect(await screen.findByLabelText("Ảnh hưởng người dùng: 0 ( /100 · thấp)")).toBeInTheDocument();
    const row = screen.getByRole("group", { name: "CPU web: 96.0%, vượt ngưỡng" });
    expect(row).toHaveTextContent("trước: 2.8% · tệ nhất: 96.0% · ngưỡng: 85.0%");
    expect(screen.queryByText(/^Mức cao vì/)).toBeNull();
  });

  it("sơ đồ lab ghi rõ cảnh báo không do lần chạy này; cảnh báo của lần chạy thì không", async () => {
    const own = { ...ALERTS.items[0], id: 1 };  // id 1 = alert_episode_id đã khớp với lần chạy
    const old = { ...ALERTS.items[0], id: 9, alertname: "EndpointSlow", service: "demo-app", severity: "warning", starts_at: iso(-2400) };
    mockFetch(routes({ "/api/alerts": { ...ALERTS, items: [own, old], total: 2 } }));
    openAt("/kich-ban-loi/12");
    const note = await screen.findByRole("note", { name: "Cảnh báo không do lần chạy này" });
    expect(within(note).getAllByRole("listitem")).toHaveLength(1);
    expect(note).toHaveTextContent(/demo-app: EndpointSlow \(web\), từ .*, có từ trước lần chạy/);
    const nodes = screen.getByRole("list", { name: "Các node của lab" });
    expect(within(nodes).getByRole("button", { name: /^nginx/ })).toHaveAttribute("title", expect.stringContaining("thuộc lần chạy này"));
  });
});
