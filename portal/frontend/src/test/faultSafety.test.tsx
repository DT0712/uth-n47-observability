// Test GĐ4 nâng cấp: cơ chế an toàn (dừng khẩn cấp, đếm ngược tự hủy, nhiều lần chạy cùng lúc, rời trang, xác nhận lab
// thật bằng tên máy, danh sách kiểm tra, khóa lab).
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { hitsFloor } from "../pages/faults/RunTemplateDialog";
import { ADMIN, mockFetch, OPERATOR } from "./mockApi";

const now = Date.now();
const iso = (dt: number) => new Date(now + dt * 1000).toISOString();

const RUN = {
  id: 21, scenario: "cpu", host: "web", params: {}, status: "running", mode: "explore", case: "khám phá: lan truyền",
  valid: true, invalid_reasons: [] as string[], root_alert: "HostHighCpu", expected_alerts: ["HostHighCpu"], requested_by: "admin",
  requested_at: iso(-30), injected_at: iso(-30), recovered_at: null, stop_reason: null as string | null, first_detection_s: null,
  root_detection_s: null, root_resolved_s: null, error: null, hold_s: 600, max_total_s: 600, note: null, template_id: null,
  template_snapshot: null, vm_clock_offset_s: 0, eval_lag_s: 0, config: {}, alerts: [], steps: [], hosts: ["web"],
  abort_code: null as string | null, abort_at: null as string | null, abort_reason: null as string | null, abort_score: 70,
};
const COUNTING = { ...RUN, abort_code: "impact_high", abort_at: iso(12), abort_reason: "Điểm ảnh hưởng người dùng 70 ≥ ngưỡng 70" };
const IMPACT = {
  t0: iso(-30), baseline_s: 300, start: iso(-330), end: iso(0), step_s: 15, metrics_available: true, metrics: [], probes: [],
  roles: { root: 0, expected: 0, extra: 0, unrelated: 0 }, score: 70, level: "high", parts: {}, missing: [], targets: [],
  floor_reasons: [], shared_with: [] as number[],
};
const TIMELINE = { now: iso(0), events: [], pending: [], prometheus_available: true };
const check = (key: string, label: string, ok: boolean, blocking: boolean, detail: string) => ({ key, label, ok, blocking, detail });
const CLEAN = {
  host: "web", clean: true, reasons: [], eval_lag_s: 0.002, vm_clock_offset_s: 0, active_run_id: null, cooldown_left_s: 0,
  checks: [check("lab_lock", "Lab không bị khóa", true, true, "đang mở"), check("eval_lag", "Prometheus đánh giá luật kịp giờ", true, false, "trễ 0.002 s")],
};
const scenarios = (simulated: boolean) => [
  { scenario: "cpu", title: "CPU cao", hosts: ["web", "db"], params: [], root_alert: "HostHighCpu", expected_alerts: [], max_hold_s: 840, simulated },
];
const step = (o: Record<string, unknown>) => ({ params: {}, start_after_s: 0, hold_s: 60, ...o });
const TEMPLATE = {
  id: 7, name: "CPU web rồi dừng nginx", description: null, tags: [], is_builtin: false, version: 1, created_by: "admin",
  created_at: iso(-999), updated_at: iso(-999),
  steps: [step({ scenario: "cpu", host: "db" }), step({ scenario: "service-stop", host: "web", params: { service: "nginx" } })],
  preview: { mode_hint: "explore", measure_ok: false, total_s: 60, hosts: ["db", "web"], steps: [] },
};

function routes(user = ADMIN, extra: Record<string, unknown> = {}, run: Record<string, unknown> = RUN, simulated = true) {
  return {
    "GET /api/auth/me": user, "/api/faults/scenarios": scenarios(simulated), "/api/faults/preflight": CLEAN,
    "GET /api/faults/runs": { items: [], total: 0, page: 1, page_size: 20 }, "/api/faults/runs/21": run,
    "/api/faults/runs/21/impact": IMPACT, "/api/faults/runs/21/timeline": TIMELINE, "/api/hosts": [],
    "/api/alerts": { items: [], total: 0, page: 1, page_size: 20 }, "GET /api/faults/lab-lock": { locked: false, reason: null, locked_by: null, locked_at: null },
    "GET /api/faults/locks": [], "POST /api/faults/emergency-stop": { hosts: [{ host: "web", ok: true, error: null }, { host: "db", ok: true, error: null }], run_ids: [21] },
    ...extra,
  };
}

function openAt(path: string) {
  sessionStorage.setItem("obslab.token", "tok");
  window.history.pushState({}, "", path);
  return render(<App />);
}
const posts = (calls: { url: URL; init: RequestInit }[], path: string, method = "POST") =>
  calls.filter((c) => c.init.method === method && c.url.pathname === path);

const HOTKEY = "{Control>}{Shift>}X{/Shift}{/Control}";
const emergency = () => screen.queryByRole("dialog", { name: "Dừng khẩn cấp tất cả?" });

describe("dừng khẩn cấp tất cả", () => {
  it("Ctrl+Shift+X mở hộp xác nhận; Enter không phải mặc định, gõ DUNG rồi Enter mới dừng", async () => {
    const calls = mockFetch(routes());
    openAt("/kich-ban-loi/21");
    await screen.findByRole("button", { name: "Dừng khẩn cấp tất cả" });
    await userEvent.keyboard(HOTKEY);
    const dlg = await screen.findByRole("dialog", { name: "Dừng khẩn cấp tất cả?" });
    expect(posts(calls, "/api/faults/emergency-stop")).toHaveLength(0);  // chưa xác nhận thì chưa gọi
    expect(within(dlg).getByLabelText(/^Gõ DUNG/)).toHaveFocus();
    await userEvent.keyboard("{Enter}");  // chưa gõ gì
    await userEvent.keyboard("DUN{Enter}");  // gõ thiếu
    expect(posts(calls, "/api/faults/emergency-stop")).toHaveLength(0);
    expect(dlg).toBeInTheDocument();
    await userEvent.keyboard("G{Enter}");
    expect(await screen.findByText("Đã gỡ lỗi trên web, db; dừng lần chạy #21")).toBeInTheDocument();
    expect(posts(calls, "/api/faults/emergency-stop")).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("bấm nút Dừng tất cả thì dừng, không cần gõ", async () => {
    const calls = mockFetch(routes());
    openAt("/kich-ban-loi");
    await userEvent.click(await screen.findByRole("button", { name: "Dừng khẩn cấp tất cả" }));
    await userEvent.click(await screen.findByRole("button", { name: "Dừng tất cả" }));
    await waitFor(() => expect(posts(calls, "/api/faults/emergency-stop")).toHaveLength(1));
  });

  it("phím tắt không nhận khi đang ở input, textarea, select, contenteditable; Shift+S cũ không còn mở", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi");
    await userEvent.click(await screen.findByLabelText("Ghi chú (tùy chọn)"));
    await userEvent.keyboard(HOTKEY);
    expect(emergency()).toBeNull();
    const combo = { key: "X", code: "KeyX", ctrlKey: true, shiftKey: true };
    const box = document.createElement("div");
    box.innerHTML = '<textarea></textarea><select></select><div contenteditable="true"><b>chữ</b></div><button aria-haspopup="listbox"></button>';
    document.body.append(box);
    for (const el of box.querySelectorAll("textarea, select, [contenteditable], b, button")) {
      fireEvent.keyDown(el, combo);
      expect(emergency(), el.tagName).toBeNull();
    }
    box.remove();
    fireEvent.keyDown(document.body, { key: "S", code: "KeyS", shiftKey: true });
    fireEvent.keyDown(document.body, { key: "x", code: "KeyX", ctrlKey: true });
    fireEvent.keyDown(document.body, { ...combo, altKey: true });
    expect(emergency()).toBeNull();
    fireEvent.keyDown(document.body, combo);
    expect(emergency()).toBeInTheDocument();
  });

  it("bảng Phím tắt ghi tổ hợp mới", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi");
    await userEvent.click(await screen.findByRole("button", { name: /Phím tắt/ }));
    const dlg = await screen.findByRole("dialog", { name: "Phím tắt nhanh" });
    expect(within(dlg).getByText("Ctrl+Shift+X").parentElement).toHaveTextContent("Dừng khẩn cấp mọi kịch bản lỗi");
    expect(within(dlg).queryByText("Shift+S")).toBeNull();
  });

  it("nút mở hộp, Esc bỏ qua", async () => {
    const calls = mockFetch(routes());
    openAt("/kich-ban-loi");
    await screen.findByLabelText("Ghi chú (tùy chọn)");
    await userEvent.click(screen.getByRole("button", { name: "Dừng khẩn cấp tất cả" }));
    await screen.findByRole("dialog", { name: "Dừng khẩn cấp tất cả?" });
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posts(calls, "/api/faults/emergency-stop")).toHaveLength(0);
  });

  it("một VM không trả lời: hộp thoại giữ lại và nêu tên máy", async () => {
    mockFetch(routes(ADMIN, { "POST /api/faults/emergency-stop": {
      hosts: [{ host: "web", ok: false, error: "web: quá 15 s không phản hồi" }, { host: "db", ok: true, error: null }], run_ids: [21] } }));
    openAt("/kich-ban-loi");
    await userEvent.click(await screen.findByRole("button", { name: "Dừng khẩn cấp tất cả" }));
    await userEvent.click(await screen.findByRole("button", { name: "Dừng tất cả" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Chưa gỡ được trên web (web: quá 15 s không phản hồi)");
    expect(screen.getByRole("button", { name: "Dừng tất cả" })).toBeEnabled();  // bấm lại được
  });

  it("operator không có nút và phím tắt", async () => {
    mockFetch(routes(OPERATOR));
    openAt("/kich-ban-loi/21");
    await screen.findByRole("heading", { name: /#21/, level: 1 });
    fireEvent.keyDown(window, { key: "X", code: "KeyX", ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole("button", { name: "Dừng khẩn cấp tất cả" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("tự hủy", () => {
  it("đếm ngược trước khi tự hủy, có lý do và nút dừng ngay", async () => {
    const calls = mockFetch(routes(ADMIN, { "POST /api/faults/runs/21/stop": { ...RUN, status: "recovering", stop_reason: "admin_stopped" } }, COUNTING));
    openAt("/kich-ban-loi/21");
    expect(await screen.findByText("Lần chạy sắp bị tự hủy: Điểm ảnh hưởng người dùng 70 ≥ ngưỡng 70.")).toBeInTheDocument();
    const left = Number(screen.getByRole("timer").textContent!.replace(" s", ""));
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(12);
    await waitFor(() => expect(Number(screen.getByRole("timer").textContent!.replace(" s", ""))).toBeLessThan(left));
    await userEvent.click(screen.getByRole("button", { name: "Dừng ngay" }));
    await waitFor(() => expect(posts(calls, "/api/faults/runs/21/stop")).toHaveLength(1));
  });

  it("đã tự hủy: hiện lý do, không còn đếm ngược", async () => {
    mockFetch(routes(ADMIN, {}, { ...COUNTING, abort_at: iso(-20), status: "completed", stop_reason: "impact_high", valid: false,
                                  recovered_at: iso(-20), invalid_reasons: ["Bị hủy giữa chừng"] }));
    openAt("/kich-ban-loi/21");
    expect(await screen.findByText("Đã tự hủy")).toBeInTheDocument();
    expect(screen.getByText(/Tự hủy: ảnh hưởng người dùng cao/)).toBeInTheDocument();
    expect(screen.queryByRole("timer")).toBeNull();
    expect(screen.queryByRole("button", { name: "Dừng khẩn cấp tất cả" })).toBeNull();  // đã xong
  });

  it("VM chưa trả lời khi hủy: nói rõ đang thử lại", async () => {
    mockFetch(routes(ADMIN, {}, { ...COUNTING, abort_code: "emergency_stop", abort_reason: "Dừng khẩn cấp tất cả", stop_reason: "emergency_stop" }));
    openAt("/kich-ban-loi/21");
    expect(await screen.findByText("Đang dừng khẩn cấp")).toBeInTheDocument();
    expect(screen.getByText(/VM chưa trả lời, portal đang thử gỡ lại/)).toBeInTheDocument();
  });

  it("có lần chạy khác: banner điểm tính chung toàn lab", async () => {
    mockFetch(routes(ADMIN, { "/api/faults/runs/21/impact": { ...IMPACT, shared_with: [22], shared_active: true } }));
    openAt("/kich-ban-loi/21");
    const note = await screen.findByRole("note", { name: "Nhiều lần chạy cùng lúc" });
    expect(note).toHaveTextContent("Đang có lần chạy khác, điểm ảnh hưởng tính chung toàn lab (#22). Lần chạy này không tự hủy theo mức ảnh hưởng.");
    expect(within(note).getByRole("link", { name: "#22" })).toHaveAttribute("href", "/kich-ban-loi/22");
  });

  it("lần chạy khác đã xong nhưng trùng thời gian: không nói là đang chạy", async () => {
    mockFetch(routes(ADMIN, { "/api/faults/runs/21/impact": { ...IMPACT, shared_with: [20], shared_active: false } }));
    openAt("/kich-ban-loi/21");
    expect(await screen.findByRole("note", { name: "Nhiều lần chạy cùng lúc" }))
      .toHaveTextContent("Có lần chạy khác trùng hoặc sát thời gian, điểm ảnh hưởng tính chung toàn lab (#20).");
  });

  it("chạy một mình: không có banner", async () => {
    mockFetch(routes());
    openAt("/kich-ban-loi/21");
    expect(await screen.findByLabelText(/^Ảnh hưởng người dùng: 70/)).toBeInTheDocument();
    expect(screen.queryByRole("note", { name: "Nhiều lần chạy cùng lúc" })).toBeNull();
    expect(screen.queryByRole("timer")).toBeNull();
  });
});

describe("rời trang lúc đang có lần chạy", () => {
  it("hỏi khi ra khỏi phần Kịch bản lỗi và khi đóng tab; đi lại trong phần này thì không", async () => {
    mockFetch(routes());
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    openAt("/kich-ban-loi/21");
    await screen.findByRole("heading", { name: /#21/, level: 1 });
    await userEvent.click(screen.getByRole("link", { name: "Sự cố" }));
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("Lần chạy #21 đang hoạt động"));
    expect(window.location.pathname).toBe("/kich-ban-loi/21");
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    ask.mockClear();
    await userEvent.click(within(document.querySelector(".breadcrumb") as HTMLElement).getByRole("link", { name: "Kịch bản lỗi" }));
    await waitFor(() => expect(window.location.pathname).toBe("/kich-ban-loi"));
    expect(ask).not.toHaveBeenCalled();
  });

  it("lần chạy đã xong thì không hỏi", async () => {
    mockFetch(routes(ADMIN, {}, { ...RUN, status: "completed", stop_reason: "hold_expired", recovered_at: iso(-5) }));
    const ask = vi.spyOn(window, "confirm");
    openAt("/kich-ban-loi/21");
    await screen.findByRole("heading", { name: /#21/, level: 1 });
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("trước khi chạy", () => {
  it("lab thật: chỉ chạy khi gõ đúng tên máy", async () => {
    const calls = mockFetch(routes(ADMIN, { "POST /api/faults/runs": () => ({ status: 202, body: RUN }) }, RUN, false));
    openAt("/kich-ban-loi");
    const box = await screen.findByLabelText('Gõ "web" để xác nhận');
    await userEvent.type(box, "db");
    await userEvent.click(screen.getByRole("button", { name: "Chạy" }));
    expect(await screen.findByText('Lab thật: gõ đúng tên máy "web" trước khi chạy.')).toBeInTheDocument();
    expect(posts(calls, "/api/faults/runs")).toHaveLength(0);
    await userEvent.clear(box);
    await userEvent.type(box, "web");
    await userEvent.click(screen.getByRole("button", { name: "Chạy" }));
    await waitFor(() => expect(posts(calls, "/api/faults/runs")).toHaveLength(1));
    expect(JSON.parse(String(posts(calls, "/api/faults/runs")[0].init.body)).confirm_hosts).toEqual(["web"]);  // backend kiểm lại
    expect(box).toHaveValue("");  // lần sau phải gõ lại
  });

  it("danh sách kiểm tra đạt/không đạt; mục không chặn thì vẫn chạy được", async () => {
    mockFetch(routes(ADMIN, { "/api/faults/preflight": { ...CLEAN, clean: false, reasons: ["x"], checks: [
      CLEAN.checks[0], check("alerts", "Không có cảnh báo đang hoạt động", false, false, "Cảnh báo đang hoạt động: HostHighCpu(db, firing)")] } }));
    openAt("/kich-ban-loi");
    const list = await screen.findByRole("group", { name: "Điều kiện đo trên web" });
    expect(await within(list).findByRole("listitem", { name: "Lab không bị khóa: đạt, đang mở" })).toBeInTheDocument();
    expect(within(list).getByRole("listitem", { name: /^Không có cảnh báo đang hoạt động: không đạt, .*HostHighCpu/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Chạy" })).toBeEnabled();
  });

  it("lần chạy gần nhất kết thúc chưa đủ 5 phút: chỉ nhắc, điều kiện vẫn đạt và vẫn chạy được", async () => {
    const note = "Lần chạy #14 kết thúc chưa đủ 5 phút: % thay đổi trong phần Ảnh hưởng có thể sai. Nên chờ thêm 126 s";
    mockFetch(routes(ADMIN, { "/api/faults/preflight": { ...CLEAN, warnings: [note] } }));
    openAt("/kich-ban-loi");
    const group = await screen.findByRole("group", { name: "Điều kiện đo trên web" });
    expect(within(await within(group).findByRole("list", { name: "Lưu ý, không chặn" })).getByRole("listitem")).toHaveTextContent(note);
    expect(group).toHaveTextContent("Điều kiện đo trên web: đạt");
    expect(screen.getByRole("button", { name: "Chạy" })).toBeEnabled();
  });

  it("mục chặn (đang nghỉ giữa hai lần chạy) thì khóa nút", async () => {
    mockFetch(routes(ADMIN, { "/api/faults/preflight": { ...CLEAN, clean: false, reasons: ["nghỉ"], cooldown_left_s: 40, checks: [
      check("cooldown", "Đã qua thời gian nghỉ", false, true, "VM web vừa gỡ lỗi, nghỉ thêm 40 s")] } }));
    openAt("/kich-ban-loi");
    expect(await screen.findByRole("button", { name: "Máy web đang nghỉ (40 s)" })).toBeDisabled();
    expect(screen.getByText("Chưa chạy được trên web:", { exact: false })).toBeInTheDocument();
  });

  it("chạy mẫu khám phá: gõ tên từng máy, gửi ngưỡng tự hủy; tắt thì gửi null", async () => {
    const calls = mockFetch(routes(ADMIN, { "GET /api/faults/templates": [TEMPLATE],
      "POST /api/faults/runs": () => ({ status: 202, body: RUN }) }, RUN, false));
    openAt("/kich-ban-loi/thu-vien");
    const card = await screen.findByRole("region", { name: `Mẫu ${TEMPLATE.name}` });
    await userEvent.click(within(card).getByRole("button", { name: "Chạy" }));
    const dlg = await screen.findByRole("dialog", { name: `Chạy: ${TEMPLATE.name}` });
    expect(within(dlg).getByLabelText("Ngưỡng điểm (1–100)")).toHaveValue(70);
    const warning = "Kịch bản này dự kiến sẽ tự hủy ngay vì chạm sàn điểm 70.";
    expect(within(dlg).getByText(warning)).toBeInTheDocument();
    const score = within(dlg).getByLabelText("Ngưỡng điểm (1–100)");
    fireEvent.change(score, { target: { value: "71" } });
    expect(within(dlg).queryByText(warning)).toBeNull();  // trên sàn thì không cảnh báo
    fireEvent.change(score, { target: { value: "50" } });
    expect(within(dlg).getByText(warning)).toBeInTheDocument();
    await userEvent.type(within(dlg).getByLabelText('Gõ "db" để xác nhận'), "db");
    await userEvent.click(within(dlg).getByRole("button", { name: "Chạy" }));
    expect(await within(dlg).findByText(/gõ đúng tên máy "db", "web"/)).toBeInTheDocument();  // còn thiếu web
    expect(posts(calls, "/api/faults/runs")).toHaveLength(0);
    await userEvent.type(within(dlg).getByLabelText('Gõ "web" để xác nhận'), "web");
    await userEvent.click(within(dlg).getByLabelText("Tự hủy khi điểm ảnh hưởng người dùng đạt ngưỡng"));
    expect(within(dlg).queryByText(warning)).toBeNull();  // tắt tự hủy thì không cảnh báo
    await userEvent.click(within(dlg).getByRole("button", { name: "Chạy" }));
    await waitFor(() => expect(posts(calls, "/api/faults/runs")).toHaveLength(1));
    expect(JSON.parse(String(posts(calls, "/api/faults/runs")[0].init.body))).toMatchObject({ template_id: 7, mode: "explore", abort_score: null,
      confirm_hosts: ["db", "web"] });
  });

  it("kịch bản chạm sàn điểm: dừng nginx, hoặc demo-app và postgresql cùng dừng", () => {
    const stop = (service: string, start_after_s = 0) => ({ scenario: "service-stop", host: "web", params: { service }, start_after_s, hold_s: 60 });
    expect(hitsFloor([stop("nginx", 120)])).toBe(true);
    expect(hitsFloor([stop("demo-app")])).toBe(false);  // còn 2/3 probe
    expect(hitsFloor([stop("postgresql")])).toBe(false);
    expect(hitsFloor([stop("demo-app"), stop("postgresql", 30)])).toBe(true);
    expect(hitsFloor([stop("demo-app"), stop("postgresql", 60)])).toBe(false);  // nối tiếp, không trùng
  });
});

describe("khóa lab", () => {
  it("admin khóa phải ghi lý do", async () => {
    const calls = mockFetch(routes(ADMIN, { "PUT /api/faults/lab-lock": { locked: true, reason: "đo baseline", locked_by: "admin", locked_at: iso(0) } }));
    openAt("/kich-ban-loi");
    await userEvent.click(await screen.findByRole("button", { name: "Khóa lab" }));
    const dlg = await screen.findByRole("dialog", { name: "Khóa lab" });
    await userEvent.click(within(dlg).getByRole("button", { name: "Khóa lab" }));
    expect(await within(dlg).findByRole("alert")).toHaveTextContent("Ghi lý do");
    await userEvent.type(within(dlg).getByLabelText("Lý do"), "đo baseline");
    await userEvent.click(within(dlg).getByRole("button", { name: "Khóa lab" }));
    await waitFor(() => expect(posts(calls, "/api/faults/lab-lock", "PUT")).toHaveLength(1));
    expect(JSON.parse(String(posts(calls, "/api/faults/lab-lock", "PUT")[0].init.body))).toEqual({ locked: true, reason: "đo baseline" });
  });

  it("operator thấy lab đang bị khóa nhưng không mở được", async () => {
    mockFetch(routes(OPERATOR, { "GET /api/faults/lab-lock": { locked: true, reason: "đo baseline", locked_by: "admin", locked_at: iso(0) } }));
    openAt("/kich-ban-loi");
    expect(await screen.findByText("Lab đang bị khóa")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mở khóa lab" })).toBeNull();
  });
});
