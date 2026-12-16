// Test GĐ5 nâng cấp: bộ lọc lịch sử trên URL, xuất theo bộ lọc, thống kê + heatmap, báo cáo lần chạy, chạy lại, so sánh.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { dayStart, toQuery } from "../pages/faults/common";
import { ADMIN, mockFetch, OPERATOR } from "./mockApi";

const RUN = {
  id: 5, scenario: "cpu", host: "web", params: {}, status: "completed", valid: true, invalid_reasons: [], case: "cpu web", mode: "measure",
  root_alert: "HostHighCpu", expected_alerts: ["HostHighCpu"], requested_by: "admin", requested_at: "2026-12-01T07:00:00Z",
  injected_at: "2026-12-01T07:00:01Z", recovered_at: "2026-12-01T07:03:10Z", stop_reason: "root_alert_received",
  first_detection_s: 112, root_detection_s: 112, root_resolved_s: 28, error: null, abort_score: null, abort_code: null, abort_reason: null,
};
const STEP = { idx: 0, scenario: "cpu", host: "web", params: {}, start_after_s: 0, hold_s: 240, root_alert: "HostHighCpu", expected_alerts: [], status: "done",
  injected_at: RUN.injected_at, recovered_at: RUN.recovered_at, stop_reason: "root_alert_received", error: null, first_detection_s: 112,
  root_detection_s: 112, root_resolved_s: 28, vm_clock_offset_s: 0 };
const DETAIL = { ...RUN, hold_s: 240, note: null, vm_clock_offset_s: 0, eval_lag_s: 0, config: {}, alerts: [], steps: [STEP], template_snapshot: null,
  stop_on_alert: false, linger_s: 45 };
const metric = (worst: number) => ({ key: "latency_p95", title: "Latency p95", unit: "s", bad: "up", baseline: 0.05, current: 0.05, worst,
  change_pct: 0, worst_change_pct: 0, spark: [] });
const IMPACT = { t0: RUN.injected_at, baseline_s: 300, start: RUN.injected_at, end: RUN.recovered_at, step_s: 15, metrics_available: true, metrics: [metric(0.2)],
  probes: [], roles: { root: 1, expected: 0, extra: 0, unrelated: 0 }, score: 12, level: "low", parts: {}, missing: [], targets: [], floor_reasons: [],
  shared_with: [], shared_active: false, source: "snapshot", source_note: "Số liệu đã chốt sau khi lần chạy kết thúc." };
const rec = (rule: string, general = false) => ({ rule, general, title: `Việc ${rule}`, condition: `Điều kiện ${rule}`, evidence: `Số liệu ${rule}`, advice: `Nên làm ${rule}` });
const REPORT = {
  run: DETAIL, generated_at: "2026-12-01T08:00:00Z", conclusion: { verdict: "detected", text: "Phát hiện sau 112,0 s bằng HostHighCpu." }, impact: IMPACT,
  abort_reason: null, timeline: [{ id: "run_requested:1", at: RUN.requested_at, kind: "run_requested", severity: "info", step_idx: null, title: "Yêu cầu chạy", detail: null }],
  alerts: [{ role: "root", alertname: "HostHighCpu", instance: "web", host: "web", delay_s: 112, step_idx: 0 }],
  recommendations: [rec("D05-phat-hien-cham"), rec("C01-it-mau", true), rec("C04-runbook", true)], omitted_rules: [],
  reference: { mean: 113.9, suite: "gd3-dot3", n: 5 }, samples: 2,
};
const ABORTED = {
  ...REPORT, run: { ...DETAIL, id: 8, case: "khám phá: 2 bước", mode: "explore", valid: false, root_detection_s: 130 },
  conclusion: { verdict: "aborted", text: "Bị hủy giữa chừng." }, abort_reason: "Điểm ảnh hưởng người dùng 70 đạt ngưỡng 70", reference: null, samples: null,
  impact: { ...IMPACT, score: 70, level: "high", metrics: [metric(1.2)], floor_reasons: ["probe thành công chỉ còn 33%"] },
  alerts: [...REPORT.alerts, { role: "unrelated", alertname: "PostgresDown", instance: "db", host: "db", delay_s: 60, step_idx: null }],
};

const sum = (n: number, runs: number, mean: number | null) => ({ runs, n, few: n < 5, mean, median: mean, p95: mean, min: mean, max: mean, q1: mean, q3: mean, stdev: null });
const points = (n: number, v: number) => Array.from({ length: n }, (_, i) => ({ run_id: 100 + i, at: `2026-12-0${i + 1}T07:00:00Z`, value: v }));
const STATS = {
  min_samples: 5, total: 9, detected: 7, excluded: { explore: 3, unfinished: 1, invalid: 2 },
  cases: [
    { case: "cpu web", scenario: "cpu", host: "web", root_alert: "HostHighCpu", ...sum(5, 5, 120), reference: { mean: 113.9, suite: "gd3-dot3", n: 5 }, points: points(5, 120) },
    { case: "dừng nginx", scenario: "service-stop", host: "web", root_alert: "NginxDown", ...sum(2, 2, 40), reference: { mean: 43.2, suite: "gd3-dot4", n: 5 }, points: points(2, 40) },
    { case: "memory db", scenario: "memory", host: "db", root_alert: "HostHighMemory", ...sum(0, 2, null), reference: null, points: [] },
  ],
  matrix: { hosts: ["web", "db"], columns: [{ key: "cpu", label: "cpu" }, { key: "memory", label: "memory" }, { key: "service-stop:nginx", label: "dừng nginx" }],
    cells: [{ host: "web", column: "cpu", scenario: "cpu", ...sum(5, 5, 120) }, { host: "web", column: "service-stop:nginx", scenario: "service-stop", ...sum(2, 2, 40) },
            { host: "db", column: "memory", scenario: "memory", ...sum(0, 2, null) }] },
};
const CLEAN = { host: "web", clean: true, reasons: [], eval_lag_s: 0, vm_clock_offset_s: 0, active_run_id: null };
const scenarios = (simulated: boolean) => [{ scenario: "cpu", title: "CPU cao", hosts: ["web", "db"], params: [], root_alert: "HostHighCpu", expected_alerts: [], max_hold_s: 840, simulated }];
const PREVIEW = { mode_hint: "measure", measure_ok: true, total_s: 240, hosts: ["web"], steps: [{ ...STEP, end_s: 240 }] };

function routes(extra: Record<string, unknown> = {}, user = ADMIN) {
  return {
    "GET /api/auth/me": user, "/api/faults/scenarios": scenarios(true), "/api/faults/preflight": CLEAN, "/api/faults/locks": [],
    "GET /api/faults/runs": { items: [RUN, { ...RUN, id: 8 }, { ...RUN, id: 9, status: "failed", valid: false }], total: 45, page: 1, page_size: 20 },
    "/api/faults/runs/5": DETAIL, "/api/faults/runs/5/report": REPORT, "/api/faults/runs/8/report": ABORTED, "/api/faults/stats": STATS,
    "/api/faults/templates/validate": PREVIEW, ...extra,
  };
}
function openAt(path: string) {
  sessionStorage.setItem("obslab.token", "tok");
  window.history.pushState({}, "", path);
  return render(<App />);
}
type Calls = ReturnType<typeof mockFetch>;
/** Tham số của lần gọi gần nhất; với danh sách lần chạy thì bỏ qua lời gọi của thẻ Đang chạy (không có page). */
const lastQuery = (calls: Calls, path: string) =>
  Object.fromEntries(calls.filter((c) => c.url.pathname === path && (path !== "/api/faults/runs" || c.url.searchParams.has("page"))).at(-1)!.url.searchParams);

describe("bộ lọc lịch sử trên URL", () => {
  it("đọc bộ lọc từ URL, đổi bộ lọc thì ghi lại URL và về trang 1", async () => {
    const calls = mockFetch(routes());
    openAt("/kich-ban-loi?host=web&from=2026-12-01&to=2026-12-02&page=2");
    const card = await screen.findByRole("region", { name: "Lịch sử lần chạy" });
    await within(card).findByText("45 lần khớp bộ lọc");
    expect(lastQuery(calls, "/api/faults/runs")).toEqual({
      host: "web", from: new Date(2026, 11, 1).toISOString(), to: new Date(2026, 11, 3).toISOString(), page: "2", page_size: "20" });
    expect(within(card).getByLabelText("Lọc máy")).toHaveValue("web");
    expect(within(card).getByLabelText("Đến ngày")).toHaveValue("2026-12-02");
    await userEvent.selectOptions(within(card).getByLabelText("Lọc chế độ"), "measure");
    await waitFor(() => expect(window.location.search).toBe("?host=web&from=2026-12-01&to=2026-12-02&mode=measure"));
    await waitFor(() => expect(lastQuery(calls, "/api/faults/runs")).toMatchObject({ mode: "measure", page: "1" }));
    await userEvent.click(within(card).getByRole("button", { name: "Xóa bộ lọc" }));
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("thẻ Đang chạy hỏi riêng lần chạy đang hoạt động, không phụ thuộc bộ lọc", async () => {
    const calls = mockFetch(routes());
    openAt("/kich-ban-loi?status=failed");
    expect(await screen.findByText("Không có lần chạy nào đang hoạt động.")).toBeInTheDocument();
    expect(calls.some((c) => c.url.pathname === "/api/faults/runs" && c.url.searchParams.get("status") === "pending,running,recovering")).toBe(true);
  });

  it("xuất CSV theo đúng bộ lọc; không lọc thì lấy mọi chế độ và trạng thái", async () => {
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() }));
    const calls = mockFetch(routes({ "/api/reports/fault-runs": () => ({ body: "x" }) }));
    openAt("/kich-ban-loi?scenario=cpu&valid=false");
    await userEvent.click(await screen.findByRole("button", { name: "Xuất CSV" }));
    await waitFor(() => expect(calls.some((c) => c.url.pathname === "/api/reports/fault-runs")).toBe(true));
    expect(lastQuery(calls, "/api/reports/fault-runs")).toEqual({ format: "csv", scenario: "cpu", valid: "false", valid_only: "false", mode: "all", status: "all" });
    await userEvent.click(screen.getByRole("checkbox", { name: "CSV thêm cột lý do hủy, chế độ, trạng thái" }));
    await userEvent.click(screen.getByRole("button", { name: "Xuất CSV" }));
    await waitFor(() => expect(lastQuery(calls, "/api/reports/fault-runs")).toMatchObject({ format: "csv", extended: "1" }));
    await userEvent.click(screen.getByRole("button", { name: "Xuất Markdown" }));
    await waitFor(() => expect(lastQuery(calls, "/api/reports/fault-runs")).toMatchObject({ format: "md" }));
    expect(lastQuery(calls, "/api/reports/fault-runs")).not.toHaveProperty("extended");
  });

  it("không chụp được số liệu ảnh hưởng thì ghi rõ, không để trống hay hiện 0 điểm", async () => {
    const note = "Không có số liệu: Prometheus không có dữ liệu của khoảng thời gian này.";
    mockFetch(routes({ "/api/faults/runs/7/report": { ...REPORT, impact: { ...IMPACT, metrics: [], score: null, level: null, source: "none", unavailable: "no_data", source_note: note } } }));
    openAt("/kich-ban-loi/7/bao-cao");
    expect(await screen.findByText("Không có số liệu")).toBeInTheDocument();
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.queryByText(/\/100/)).toBeNull();
    expect(screen.queryByRole("table", { name: "Chỉ số ảnh hưởng" })).toBeNull();
  });

  it("số liệu gián đoạn thì báo cáo cảnh báo điểm có thể thấp hơn", async () => {
    mockFetch(routes({ "/api/faults/runs/7/report": { ...REPORT, impact: { ...IMPACT, gap_s: 75 } } }));
    openAt("/kich-ban-loi/7/bao-cao");
    expect(await screen.findByText("Số liệu bị gián đoạn, điểm có thể thấp hơn thực tế (khoảng trống dài nhất 75 s).")).toBeInTheDocument();
  });

  it("baseline dính lần chạy trước thì báo cáo ghi rõ", async () => {
    mockFetch(routes({ "/api/faults/runs/7/report": { ...REPORT, impact: { ...IMPACT, baseline_affected_by: 6 } } }));
    openAt("/kich-ban-loi/7/bao-cao");
    expect(await screen.findByText("Baseline bị ảnh hưởng bởi lần chạy #6, % thay đổi có thể sai.")).toBeInTheDocument();
  });

  it("thiếu một chỉ số thì ô đó ghi không có số liệu", async () => {
    mockFetch(routes({ "/api/faults/runs/7/report": { ...REPORT, impact: { ...IMPACT, metrics: [{ ...metric(0), baseline: null, worst: null }], missing: ["latency_p95"] } } }));
    openAt("/kich-ban-loi/7/bao-cao");
    const table = await screen.findByRole("table", { name: "Chỉ số ảnh hưởng" });
    expect(within(table).getAllByText("không có số liệu")).toHaveLength(2);
  });

  it("ngày sai định dạng thì bỏ qua; 'đến ngày' tính cả ngày đó", () => {
    expect(dayStart("hôm nay")).toBeUndefined();
    expect(toQuery({ from: "x", to: "2026-12-31" })).toEqual({ from: undefined, to: new Date(2027, 0, 1).toISOString() });
  });

  it("chọn đúng hai lần chạy mới so sánh được", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi");
    const btn = await screen.findByRole("button", { name: "So sánh (0/2)" });
    expect(btn).toBeDisabled();
    await userEvent.click(await screen.findByLabelText("Chọn #5 để so sánh"));
    await userEvent.click(screen.getByLabelText("Chọn #8 để so sánh"));
    expect(screen.getByLabelText("Chọn #9 để so sánh")).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "So sánh (2/2)" }));
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/kich-ban-loi/so-sanh?a=5&b=8"));
  });
});

describe("trang thống kê", () => {
  it("ghi n, cảnh báo ít mẫu khi n < 5, số lần không tính và chênh lệch với GĐ3", async () => {
    mockFetch(routes({}, OPERATOR));
    openAt("/kich-ban-loi/thong-ke");
    const table = await screen.findByRole("table", { name: "Thống kê theo trường hợp" });
    const row = (name: string) => within(table).getByRole("row", { name: new RegExp(name) });
    expect(within(row("cpu web")).queryByText("ít mẫu")).toBeNull();
    expect(row("cpu web")).toHaveTextContent("5 / 5");
    expect(row("cpu web")).toHaveTextContent("+6,1");
    expect(within(row("dừng nginx")).getByText("ít mẫu")).toBeInTheDocument();
    expect(within(row("memory db")).getByText("ít mẫu")).toBeInTheDocument();
    expect(row("memory db")).toHaveTextContent("0 / 2");
    expect(screen.getByLabelText(/Không tính: 6 .*3 khám phá, 2 không hợp lệ, 1 chưa hoàn tất/)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Boxplot: .*dừng nginx trung vị 40 s, n = 2 · ít mẫu/ })).toBeInTheDocument();
    expect(screen.getByText("Không có lần nào phát hiện được: memory db.")).toBeInTheDocument();
  });

  it("heatmap: ô không có dữ liệu để trống, ô có dữ liệu dẫn tới lịch sử đã lọc", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi/thong-ke?from=2026-12-01");
    expect(await screen.findByRole("img", { name: /Heatmap/ })).toBeInTheDocument();
    const rows = within(screen.getByRole("table", { name: "Máy × kịch bản", hidden: true })).getAllByRole("row", { hidden: true });
    const web = within(rows[1]).getAllByRole("cell", { hidden: true });
    expect(web[0]).toHaveTextContent("120 sn = 5/5");
    expect(web[1]).toBeEmptyDOMElement();
    expect(web[2]).toHaveTextContent("ít mẫu");
    expect(within(rows[2]).getAllByRole("cell", { hidden: true })[1]).toHaveTextContent("không phát hiện");
    expect(within(web[0]).getByRole("link", { hidden: true })).toHaveAttribute("href",
      "/kich-ban-loi?scenario=cpu&host=web&status=completed&mode=measure&valid=true&from=2026-12-01");
  });

  it("xu hướng: đổi trường hợp ghi lên URL; chỉ gửi bộ lọc mà trang này có", async () => {
    const calls = mockFetch(routes());
    openAt("/kich-ban-loi/thong-ke?host=web&mode=explore");
    expect(await screen.findByRole("img", { name: /Xu hướng cpu web/ })).toBeInTheDocument();
    expect(lastQuery(calls, "/api/faults/stats")).toEqual({ host: "web" });
    await userEvent.selectOptions(screen.getByLabelText("Trường hợp"), "dừng nginx");
    expect(await screen.findByRole("img", { name: /Xu hướng dừng nginx: 40 s, 40 s/ })).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("case")).toBe("dừng nginx");
  });

  it("không có lần đo nào thì nói rõ", async () => {
    mockFetch(routes({ "/api/faults/stats": { ...STATS, total: 0, detected: 0, cases: [], matrix: { ...STATS.matrix, cells: [] } } }));
    openAt("/kich-ban-loi/thong-ke");
    expect(await screen.findByText("Chưa có lần chạy đo hợp lệ nào khớp bộ lọc.")).toBeInTheDocument();
  });
});

describe("báo cáo lần chạy", () => {
  it("đủ các phần; mỗi khuyến nghị ghi luật sinh ra nó; in bằng window.print", async () => {
    mockFetch(routes({}, OPERATOR));
    const print = vi.fn();
    vi.stubGlobal("print", print);
    openAt("/kich-ban-loi/5/bao-cao");
    expect(await screen.findByRole("heading", { level: 1, name: "Báo cáo lần chạy #5: cpu web" })).toBeInTheDocument();
    for (const name of ["Kết luận", "Ảnh hưởng người dùng", "Cảnh báo theo vai trò", "Khuyến nghị", "Dòng thời gian"]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
    const items = within(screen.getByRole("list", { name: "Danh sách khuyến nghị" })).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Luật D05-phat-hien-cham: Điều kiện D05-phat-hien-cham");
    expect(within(items[0]).queryByText("luật chung")).toBeNull();
    expect(within(items[1]).getByText("luật chung")).toBeInTheDocument();
    expect(screen.getByText("ít mẫu")).toBeInTheDocument();
    expect(screen.queryByText("Lý do bị hủy:")).toBeNull();
    expect(screen.queryByRole("button", { name: /Chạy lại/ })).toBeNull(); // operator
    await userEvent.click(screen.getByRole("button", { name: "In" }));
    expect(print).toHaveBeenCalledOnce();
  });

  it("lần chạy bị hủy: có lý do hủy, điểm tệ nhất và lý do sàn điểm", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi/8/bao-cao");
    expect(await screen.findByText("Bị hủy giữa chừng")).toBeInTheDocument();
    expect(screen.getByText(/Điểm ảnh hưởng người dùng 70 đạt ngưỡng 70/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Ảnh hưởng người dùng" })).getByText("70")).toBeInTheDocument();
    expect(screen.getByText(/Áp sàn 70 điểm vì probe thành công chỉ còn 33%/)).toBeInTheDocument();
  });

  it("lần chạy chưa kết thúc: hiện thông báo của backend", async () => {
    mockFetch(routes({ "/api/faults/runs/5/report": () => ({ status: 409, body: { error: { code: "fault_not_finished", message: "Lần chạy chưa kết thúc nên chưa có báo cáo" } } }) }));
    openAt("/kich-ban-loi/5/bao-cao");
    expect(await screen.findByText(/Lần chạy chưa kết thúc nên chưa có báo cáo/)).toBeInTheDocument();
  });
});

describe("chạy lại với cấu hình này", () => {
  it("điền sẵn cấu hình cũ, vẫn qua preflight và xác nhận tên máy, gửi rerun_of", async () => {
    const calls = mockFetch(routes({
      "/api/faults/scenarios": scenarios(false),
      "POST /api/faults/runs": () => ({ status: 202, body: { ...RUN, id: 11, status: "running" } }),
    }));
    const posts = () => calls.filter((c) => c.url.pathname === "/api/faults/runs" && c.init.method === "POST");
    openAt("/kich-ban-loi/5");
    await userEvent.click(await screen.findByRole("button", { name: "Chạy lại với cấu hình này" }));
    const dlg = await screen.findByRole("dialog", { name: "Chạy: lại #5 cpu web" });
    expect(within(dlg).getByLabelText("Giữ thêm sau cảnh báo gốc (giây)")).toHaveValue(45);
    expect(within(dlg).getByLabelText(/Gỡ sớm từng bước/)).not.toBeChecked();
    await waitFor(() => expect(calls.some((c) => c.url.pathname === "/api/faults/preflight")).toBe(true));
    await userEvent.click(within(dlg).getByRole("button", { name: "Chạy" }));
    expect(await within(dlg).findByText(/gõ đúng tên máy "web"/)).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    await userEvent.type(within(dlg).getByLabelText(/"web"/), "web");
    await userEvent.click(within(dlg).getByRole("button", { name: "Chạy" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    const body = JSON.parse(String(posts()[0].init.body));
    expect(body).toMatchObject({ rerun_of: 5, mode: "measure", linger_s: 45, stop_on_alert: false, confirm_hosts: ["web"], note: "Chạy lại #5" });
    expect(body).not.toHaveProperty("template_id");
  });
});

describe("so sánh hai lần chạy", () => {
  it("hai báo cáo cạnh nhau, bảng chênh lệch B − A và cảnh báo khi không cùng loại", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi/so-sanh?a=5&b=8");
    const table = await screen.findByRole("table", { name: "Bảng chênh lệch" });
    const row = (name: RegExp) => within(table).getByRole("row", { name });
    expect(row(/^Phát hiện/)).toHaveTextContent("112 s130 s+18 s");
    expect(row(/^Điểm ảnh hưởng/)).toHaveTextContent("1270+58");
    expect(row(/^Latency p95/)).toHaveTextContent("200 ms1.20 s+1.00 s");
    expect(row(/Không liên quan/)).toHaveTextContent("01+1");
    expect(screen.getByText(/Hai trường hợp khác nhau/)).toBeInTheDocument();
    expect(screen.getByText(/#8 là lần chạy khám phá/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Lần chạy A" })).getByText("Phát hiện được")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Lần chạy B" })).getByText("Bị hủy giữa chừng")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Đổi chỗ A và B" }));
    await waitFor(() => expect(window.location.search).toBe("?a=8&b=5"));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Bảng chênh lệch" })).getByRole("row", { name: /^Phát hiện/ })).toHaveTextContent("130 s112 s−18 s"));
  });

  it("mới chọn một lần chạy: nhắc chọn lần còn lại", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi/so-sanh?a=5");
    expect(await screen.findByText("Chọn lần chạy B ở thanh trên.")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Bảng chênh lệch" })).toBeNull();
  });
});
