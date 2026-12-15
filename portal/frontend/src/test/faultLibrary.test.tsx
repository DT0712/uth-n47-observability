// Test GĐ2 nâng cấp: thư viện mẫu kịch bản (lọc, chạy từ mẫu, quyền) và trình tạo (kiểm khô, lỗi tại bước, lưu).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { ADMIN, mockFetch, OPERATOR } from "./mockApi";

const SCENARIOS = [
  { scenario: "cpu", title: "CPU cao", hosts: ["web", "db"], params: [], root_alert: "HostHighCpu", expected_alerts: [], max_hold_s: 840, simulated: true },
  { scenario: "service-stop", title: "Dừng dịch vụ", hosts: ["web", "db"], root_alert: "theo service", expected_alerts: [], max_hold_s: 840, simulated: true,
    root_by_service: { nginx: "NginxDown", postgresql: "PostgresDown" }, service_hosts: { nginx: "web", postgresql: "db" },
    params: [{ name: "service", type: "enum", min: null, max: null, default: null, choices: ["nginx", "postgresql"] }] },
];
const step = (idx: number, o: Record<string, unknown>) => ({ idx, params: {}, start_after_s: 0, hold_s: 60, end_s: 60, root_alert: "HostHighCpu",
                                                              expected_alerts: ["HostHighCpu"], ...o });
const NGINX = { id: 1, name: "Dừng nginx", description: null, tags: ["web"], is_builtin: true, version: 1, created_by: null,
  created_at: "2026-12-15T00:00:00Z", updated_at: "2026-12-15T00:00:00Z",
  steps: [{ scenario: "service-stop", host: "web", params: { service: "nginx" }, start_after_s: 0, hold_s: 240 }],
  preview: { mode_hint: "measure", measure_ok: true, total_s: 240, hosts: ["web"],
             steps: [step(0, { scenario: "service-stop", host: "web", params: { service: "nginx" }, hold_s: 240, end_s: 240, root_alert: "NginxDown" })] } };
const CHAIN = { ...NGINX, id: 7, name: "CPU web rồi dừng PostgreSQL", tags: ["lan"], is_builtin: false, created_by: "admin",
  steps: [{ scenario: "cpu", host: "web", params: {}, start_after_s: 0, hold_s: 60 },
          { scenario: "service-stop", host: "db", params: { service: "postgresql" }, start_after_s: 30, hold_s: 60 }],
  preview: { mode_hint: "explore", measure_ok: false, total_s: 90, hosts: ["web", "db"],
             steps: [step(0, { scenario: "cpu", host: "web" }),
                     step(1, { scenario: "service-stop", host: "db", params: { service: "postgresql" }, start_after_s: 30, end_s: 90, root_alert: "PostgresDown" })] } };
const RUN9 = { id: 9, scenario: "cpu", host: "web", params: {}, status: "running", mode: "explore", case: "khám phá: CPU web rồi dừng PostgreSQL",
  valid: null, invalid_reasons: [], root_alert: "HostHighCpu", expected_alerts: ["HostHighCpu"], requested_by: "admin",
  requested_at: "2026-12-15T00:00:00Z", injected_at: "2026-12-15T00:00:01Z", recovered_at: null, stop_reason: null,
  first_detection_s: null, root_detection_s: null, root_resolved_s: null, error: null, hold_s: 60, note: null, template_id: 7,
  vm_clock_offset_s: 0, eval_lag_s: 0, config: { scrape_interval_s: 15, group_wait_s: 5, for_s: 30, match_labels: { host: "web" } },
  alerts: [], max_total_s: 90, template_snapshot: null,
  steps: [{ idx: 0, scenario: "cpu", host: "web", params: {}, start_after_s: 0, hold_s: 60, status: "running", root_alert: "HostHighCpu",
            expected_alerts: ["HostHighCpu"], injected_at: "2026-12-15T00:00:01Z", recovered_at: null, stop_reason: null, error: null,
            first_detection_s: null, root_detection_s: null, root_resolved_s: null },
          { idx: 1, scenario: "service-stop", host: "db", params: { service: "postgresql" }, start_after_s: 30, hold_s: 60, status: "pending",
            root_alert: "PostgresDown", expected_alerts: ["PostgresDown"], injected_at: null, recovered_at: null, stop_reason: null, error: null,
            first_detection_s: null, root_detection_s: null, root_resolved_s: null }] };
const CLEAN = { host: "web", clean: true, reasons: [], eval_lag_s: 0.002, vm_clock_offset_s: 0, active_run_id: null };

function openAt(path: string) {
  sessionStorage.setItem("obslab.token", "tok");
  window.history.pushState({}, "", path);
  return render(<App />);
}

describe("thư viện kịch bản", () => {
  it("thẻ mẫu, mẫu dựng sẵn chỉ nhân bản, chạy mẫu khám phá bằng template_id", async () => {
    const calls = mockFetch({
      "GET /api/auth/me": ADMIN, "/api/faults/scenarios": SCENARIOS, "/api/faults/preflight": CLEAN,
      "GET /api/faults/templates": [NGINX, CHAIN],
      "POST /api/faults/runs": () => ({ status: 202, body: { id: 9, scenario: "cpu", host: "web", params: {}, status: "running", mode: "explore",
                                                                 case: "khám phá: CPU web rồi dừng PostgreSQL" } }),
      "/api/faults/runs/9": RUN9,
    });
    openAt("/kich-ban-loi/thu-vien");
    expect(await screen.findByRole("region", { name: "Mẫu Dừng nginx" })).toBeInTheDocument();
    const chain = screen.getByRole("region", { name: "Mẫu CPU web rồi dừng PostgreSQL" });
    expect(within(chain).getByText("Khám phá")).toBeInTheDocument();
    expect(within(chain).getByRole("listitem", { name: /Bước 2: dừng postgresql trên db, giây 30–90/ })).toBeInTheDocument();
    // mẫu dựng sẵn: không có nút sửa/xóa
    const nginx = screen.getByRole("region", { name: "Mẫu Dừng nginx" });
    expect(within(nginx).queryByRole("button", { name: /Sửa mẫu/ })).toBeNull();
    expect(within(nginx).getByRole("button", { name: "Nhân bản mẫu Dừng nginx" })).toBeInTheDocument();

    await userEvent.click(within(chain).getByRole("button", { name: "Chạy" }));
    const dlg = await screen.findByRole("dialog", { name: "Chạy: CPU web rồi dừng PostgreSQL" });
    expect(within(dlg).getByText(/2 bước trên web, db/)).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Chạy" }));
    await waitFor(() => expect(calls.some((c) => c.init.method === "POST" && c.url.pathname === "/api/faults/runs")).toBe(true));
    const post = calls.find((c) => c.init.method === "POST" && c.url.pathname === "/api/faults/runs")!;
    expect(JSON.parse(String(post.init.body))).toMatchObject({ template_id: 7, mode: "explore" });
    const stepsCard = await screen.findByRole("region", { name: "Các bước (2)" });
    expect(within(stepsCard).getByText("Chờ tới giờ")).toBeInTheDocument();
    expect(within(stepsCard).getByRole("listitem", { name: /Bước 1: cpu trên web.*\(Đang gây lỗi\)/ })).toBeInTheDocument();
  });

  it("operator chỉ xem, không có nút chạy/tạo", async () => {
    mockFetch({ "GET /api/auth/me": OPERATOR, "/api/faults/scenarios": SCENARIOS, "GET /api/faults/templates": [NGINX, CHAIN] });
    openAt("/kich-ban-loi/thu-vien");
    expect(await screen.findByRole("region", { name: "Mẫu Dừng nginx" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Chạy" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Tạo kịch bản" })).toBeNull();
  });
});

describe("trình tạo kịch bản", () => {
  it("kiểm khô báo lỗi tại bước, sửa xong thì lưu", async () => {
    let validates = 0;
    const calls = mockFetch({
      "GET /api/auth/me": ADMIN, "/api/faults/scenarios": SCENARIOS, "GET /api/faults/templates": [NGINX],
      "POST /api/faults/templates/validate": (_u: URL, init: RequestInit) => {
        validates++;
        const steps = JSON.parse(String(init.body)).steps as { start_after_s: number }[];
        if (steps.length === 2 && steps[1].start_after_s < 250) {
          return { status: 422, body: { error: { code: "validation_error", message: "Dữ liệu không hợp lệ",
            details: [{ field: "steps.1.start_after_s", message: "Bước 2 chồng lên bước 1 trên web" }] } } };
        }
        return { body: steps.length === 1 ? NGINX.preview : CHAIN.preview };
      },
      "POST /api/faults/templates": (_u: URL, init: RequestInit) => ({ status: 201, body: { ...CHAIN, ...JSON.parse(String(init.body)) } }),
    });
    openAt("/kich-ban-loi/thu-vien/moi");
    await userEvent.type(await screen.findByLabelText("Tên kịch bản"), "Thử lan truyền");
    await waitFor(() => expect(validates).toBeGreaterThan(0));
    await userEvent.click(screen.getByRole("button", { name: "Thêm bước" }));
    const s2 = screen.getByRole("listitem", { name: "Bước 2" });
    const after = within(s2).getByLabelText("Bắt đầu sau (giây)");
    await userEvent.clear(after);
    await userEvent.type(after, "100");
    // chọn máy web để chồng lên bước 1
    expect(await within(s2).findByText("Bước 2 chồng lên bước 1 trên web")).toBeInTheDocument();
    await userEvent.clear(after);
    await userEvent.type(after, "260");
    await waitFor(() => expect(within(s2).queryByText("Bước 2 chồng lên bước 1 trên web")).toBeNull());
    expect(await screen.findByText("Khám phá")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Lưu kịch bản" }));
    await waitFor(() => expect(calls.some((c) => c.init.method === "POST" && c.url.pathname === "/api/faults/templates")).toBe(true));
    const body = JSON.parse(String(calls.find((c) => c.init.method === "POST" && c.url.pathname === "/api/faults/templates")!.init.body));
    expect(body.name).toBe("Thử lan truyền");
    expect(body.steps).toHaveLength(2);
    expect(body.steps[1]).toMatchObject({ start_after_s: 260, host: "db" });
    expect(body.steps[0]).not.toHaveProperty("key");
  });
});

describe("trình tạo: rời trang và kiểm khô về muộn", () => {
  const base = { "GET /api/auth/me": ADMIN, "/api/faults/scenarios": SCENARIOS, "GET /api/faults/templates": [NGINX] };

  it("có thay đổi chưa lưu thì hỏi trước khi rời trang", async () => {
    mockFetch({ ...base, "POST /api/faults/templates/validate": NGINX.preview });
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    openAt("/kich-ban-loi/thu-vien/moi");
    // chưa sửa gì: rời trang không hỏi
    await screen.findByLabelText("Tên kịch bản");
    await userEvent.type(screen.getByLabelText("Tên kịch bản"), "x");
    const back = screen.getByRole("link", { name: "Thư viện" });
    await userEvent.click(back);
    expect(ask).toHaveBeenCalledWith("Kịch bản có thay đổi chưa lưu. Rời trang và bỏ thay đổi?");
    expect(window.location.pathname).toBe("/kich-ban-loi/thu-vien/moi");
    ask.mockReturnValue(true);
    await userEvent.click(back);
    await waitFor(() => expect(window.location.pathname).toBe("/kich-ban-loi/thu-vien"));
    ask.mockRestore();
  });

  it("không sửa gì thì rời trang không hỏi", async () => {
    mockFetch({ ...base, "POST /api/faults/templates/validate": NGINX.preview });
    const ask = vi.spyOn(window, "confirm");
    openAt("/kich-ban-loi/thu-vien/moi");
    await screen.findByLabelText("Tên kịch bản");
    await userEvent.click(screen.getByRole("link", { name: "Thư viện" }));
    await waitFor(() => expect(window.location.pathname).toBe("/kich-ban-loi/thu-vien"));
    expect(ask).not.toHaveBeenCalled();
    ask.mockRestore();
  });

  it("kết quả kiểm khô của request cũ về muộn bị bỏ", async () => {
    let n = 0;
    let releaseFirst: () => void = () => {};
    mockFetch({ ...base, "POST /api/faults/templates/validate": () => ({ body: NGINX.preview }) });
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname !== "/api/faults/templates/validate") return inner(input, init);
      n++;
      if (n === 1) {  // request đầu: chậm, trả lỗi
        await new Promise<void>((r) => { releaseFirst = r; });
        return new Response(JSON.stringify({ error: { code: "validation_error", message: "Dữ liệu không hợp lệ",
          details: [{ field: "steps.0.hold_s", message: "LỖI CŨ" }] } }), { status: 422 });
      }
      return new Response(JSON.stringify(NGINX.preview), { status: 200 });
    });
    openAt("/kich-ban-loi/thu-vien/moi");
    await waitFor(() => expect(n).toBe(1));
    const hold = screen.getByLabelText(/Giữ lỗi/);
    await userEvent.clear(hold);
    await userEvent.type(hold, "90");
    await waitFor(() => expect(n).toBeGreaterThanOrEqual(2));
    expect(await screen.findByText("Hợp lệ (đã kiểm ở backend, chưa đụng VM)")).toBeInTheDocument();
    releaseFirst();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("LỖI CŨ")).toBeNull();
    expect(screen.getByText("Hợp lệ (đã kiểm ở backend, chưa đụng VM)")).toBeInTheDocument();
  });
});
