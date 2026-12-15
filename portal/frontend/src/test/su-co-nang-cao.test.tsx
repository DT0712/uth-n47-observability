// Test nâng cấp xử lý sự cố phần 1: người phụ trách (BR-10), đang xử lý (BR-11), SLA (BR-12). Backend giả.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import { countdown } from "../format";
import { ADMIN, mockFetch } from "./mockApi";

const future = (s: number) => new Date(Date.now() + s * 1000).toISOString();
const past = (s: number) => new Date(Date.now() - s * 1000).toISOString();

const base = {
  id: 7, alertname: "NginxDown", instance: "web", host: "web", service: "nginx", severity: "critical",
  status: "open", firing: true, is_false_positive: false, fault_run_id: null, episode_count: 1, summary: "Nginx dừng",
  opened_at: past(240), acknowledged_at: null, in_progress_at: null, closed_at: null, assignee: null, tta_s: null, ttr_s: null,
  sla: { ack: { due_at: future(60), state: "at_risk", remaining_s: 60 }, resolve: { due_at: future(1560), state: "ok", remaining_s: 1560 } },
};

function detail(over: Record<string, unknown> = {}) {
  return {
    ...base, acknowledged_by: null, in_progress_by: null, closed_by: null, assigned_at: null, resolved_at: null,
    false_positive_reason: null, conclusion: null, can_close: false, grafana_url: null, runbook: null, episodes: [],
    events: [{ id: 1, at: base.opened_at, user: null, type: "opened", content: "Nginx dừng" }],
    ...over,
  };
}

function common() {
  return {
    "GET /api/auth/me": ADMIN,
    "/api/hosts": [{ id: 3, name: "web", services: [] }],
    "/api/runbooks": [],
    "/api/users/assignable": [{ id: 1, username: "admin", is_active: true }, { id: 2, username: "op1", is_active: true }],
  };
}

function openAt(path: string) {
  sessionStorage.setItem("obslab.token", "tok");
  window.history.pushState({}, "", path);
  return render(<App />);
}

describe("danh sách sự cố: người phụ trách và hạn", () => {
  it("hiện cột người phụ trách, hạn SLA; tab nhanh gửi đúng bộ lọc", async () => {
    const mine = { ...base, id: 8, status: "acknowledged", acknowledged_at: past(100),
                   assignee: { id: 1, username: "admin", is_active: true },
                   sla: { ack: { due_at: past(10), state: "met", remaining_s: null }, resolve: { due_at: past(5), state: "breached", remaining_s: -5 } } };
    const calls = mockFetch({ ...common(), "/api/incidents": (url: URL) => ({
      body: { items: url.searchParams.get("page_size") === "1" ? [] : [base, mine], total: 2, page: 1, page_size: 25 } }) });
    openAt("/su-co");
    const row = (await screen.findAllByText("NginxDown", { selector: "td b" }))[0].closest("tr")!;
    expect(within(row).getByRole("button", { name: "Nhận sự cố #7" })).toBeInTheDocument();
    expect(within(row).getByText("Còn dưới 1 ph").parentElement).toHaveClass("due-at_risk");
    expect(within(row).getByText("SLA xác nhận")).toBeInTheDocument();
    const row2 = screen.getAllByText("NginxDown", { selector: "td b" })[1].closest("tr")!;
    expect(within(row2).getByText("admin")).toBeInTheDocument();
    expect(within(row2).getByText("Quá dưới 1 ph").parentElement).toHaveClass("due-breached");

    await userEvent.click(screen.getByRole("tab", { name: /Sự cố của tôi/ }));
    await waitFor(() => expect(window.location.search).toContain("assignee=me"));
    const last = () => calls.filter((c) => c.url.pathname === "/api/incidents" && c.url.searchParams.get("page_size") === "25").at(-1)!;
    await waitFor(() => expect(last().url.searchParams.get("assignee")).toBe("me"));
    await userEvent.click(screen.getByRole("tab", { name: /Cần chú ý SLA/ }));
    await waitFor(() => expect(last().url.searchParams.get("sla")).toBe("attention"));
    expect(last().url.searchParams.get("assignee")).toBeNull();
    expect(screen.getByRole("tab", { name: /Cần chú ý SLA/ })).toHaveAttribute("aria-selected", "true");
  });

  it("đếm ngược hiển thị phút:giây và giờ", () => {
    expect(countdown(275)).toBe("4:35");
    expect(countdown(4800)).toBe("1 giờ 20");
    expect(countdown(-190)).toBe("quá 3:10");
    expect(countdown(-(14 * 24 + 23) * 3600)).toBe("quá 14 ngày 23 giờ");
  });
});

describe("chi tiết sự cố: nhận xử lý, giao việc, bắt đầu xử lý", () => {
  it("Nhận xử lý gửi user_id của mình; Bắt đầu xử lý gọi /start", async () => {
    let state = detail();
    const calls = mockFetch({
      ...common(),
      "GET /api/incidents/7": () => ({ body: state }),
      "POST /api/incidents/7/assign": () => {
        state = detail({ status: "acknowledged", acknowledged_at: past(0), acknowledged_by: "admin", tta_s: 240,
                         assignee: { id: 1, username: "admin", is_active: true }, assigned_at: past(0),
                         sla: { ...base.sla, ack: { due_at: future(60), state: "met", remaining_s: null } },
                         events: [...detail().events, { id: 2, at: past(0), user: "admin", type: "acknowledged", content: null },
                                  { id: 3, at: past(0), user: "admin", type: "assigned", content: null,
                                    data: { from_user: null, to_user: "admin" } }] });
        return { body: state };
      },
      "POST /api/incidents/7/start": () => {
        state = detail({ ...state, status: "in_progress", in_progress_at: past(0), in_progress_by: "admin" });
        return { body: state };
      },
    });
    openAt("/su-co/7");
    expect(await screen.findByText("Sắp quá hạn")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Nhận xử lý" }));
    expect(await screen.findByText("Bạn đã nhận xử lý sự cố #7")).toBeInTheDocument();
    const post = calls.find((c) => c.url.pathname === "/api/incidents/7/assign")!;
    expect(JSON.parse(String(post.init.body))).toEqual({ user_id: 1 });
    expect(await screen.findByText("admin nhận xử lý")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nhận xử lý" })).toBeNull();  // đã là của mình
    expect(screen.getByText("Đạt")).toBeInTheDocument();
    expect(screen.getByText("4 phút")).toBeInTheDocument();  // TTA

    await userEvent.click(screen.getByRole("button", { name: "Bắt đầu xử lý" }));
    expect(await screen.findByText("Đang xử lý")).toHaveClass("st-in_progress");
    expect(screen.getByRole("button", { name: "Bắt đầu xử lý" })).toBeDisabled();
  });

  it("Giao cho… chọn người và gửi lời nhắn; Bỏ giao gửi null", async () => {
    let state: Record<string, unknown> = detail({ status: "acknowledged", acknowledged_at: past(30), assignee: { id: 1, username: "admin", is_active: true } });
    const calls = mockFetch({
      ...common(),
      "GET /api/incidents/7": () => ({ body: state }),
      "POST /api/incidents/7/assign": (_u: URL, init: RequestInit) => {
        const b = JSON.parse(String(init.body));
        state = { ...state, assignee: b.user_id === null ? null : { id: 2, username: "op1", is_active: true } };
        return { body: state };
      },
    });
    openAt("/su-co/7");
    await userEvent.click(await screen.findByRole("button", { name: "Giao cho…" }));
    const dialog = await screen.findByRole("dialog", { name: "Giao sự cố #7" });
    expect(within(dialog).getAllByRole("radio")[0]).toBeDisabled();  // người đang phụ trách
    await userEvent.click(within(dialog).getAllByRole("radio")[1]);
    await userEvent.type(within(dialog).getByLabelText(/Lời nhắn/), "Ca sau xử lý");
    await userEvent.click(within(dialog).getByRole("button", { name: "Giao" }));
    expect(await screen.findByText("Đã giao sự cố #7 cho op1")).toBeInTheDocument();
    const body = () => JSON.parse(String(calls.filter((c) => c.url.pathname === "/api/incidents/7/assign").at(-1)!.init.body));
    expect(body()).toEqual({ user_id: 2, note: "Ca sau xử lý" });
    await userEvent.click(await screen.findByRole("button", { name: "Bỏ giao" }));
    await waitFor(() => expect(body()).toEqual({ user_id: null }));
  });

  it("người phụ trách đã bị khóa thì gạch ngang; dòng thời gian ghi giao việc và nhãn hàng loạt", async () => {
    mockFetch({
      ...common(),
      "GET /api/incidents/7": detail({
        status: "acknowledged", acknowledged_at: past(30), assignee: { id: 5, username: "op9", is_active: false },
        events: [{ id: 1, at: past(30), user: "admin", type: "acknowledged", content: null, data: { bulk: true } },
                 { id: 2, at: past(20), user: "admin", type: "assigned", content: "nhờ xem", data: { from_user: null, to_user: "op9" } }],
      }),
    });
    openAt("/su-co/7");
    expect((await screen.findAllByText("op9"))[0].closest(".assignee")).toHaveClass("locked");
    expect(screen.getByText("admin giao cho op9: nhờ xem")).toBeInTheDocument();
    expect(screen.getByText("hàng loạt")).toBeInTheDocument();
  });
});

describe("quản trị SLA", () => {
  it("bảng chính sách và sửa trong hộp thoại", async () => {
    const pols = [
      { severity: "critical", ack_minutes: 5, resolve_minutes: 30, warn_percent: 80, updated_at: null, updated_by: null },
      { severity: "warning", ack_minutes: 15, resolve_minutes: 120, warn_percent: 80, updated_at: null, updated_by: null },
      { severity: "info", ack_minutes: 60, resolve_minutes: 480, warn_percent: 80, updated_at: null, updated_by: null },
    ];
    const calls = mockFetch({
      ...common(),
      "/api/users": { items: [ADMIN], total: 1, page: 1, page_size: 100 },
      "/api/audit": { items: [], total: 0, page: 1, page_size: 1 },
      "GET /api/sla-policies": pols,
      "PUT /api/sla-policies/critical": (_u: URL, init: RequestInit) => ({ body: { ...pols[0], ...JSON.parse(String(init.body)) } }),
    });
    openAt("/quan-tri?tab=sla");
    const row = (await screen.findByText("30 phút")).closest("tr")!;
    expect(within(row).getByText("5 phút")).toBeInTheDocument();
    await userEvent.click(within(row).getByRole("button", { name: "Sửa" }));
    const ack = await screen.findByLabelText("Hạn xác nhận (phút)");
    await userEvent.clear(ack);
    await userEvent.type(ack, "10");
    await userEvent.click(screen.getByRole("button", { name: "Lưu" }));
    expect(await screen.findByText("Đã lưu SLA mức critical")).toBeInTheDocument();
    const put = calls.find((c) => c.init.method === "PUT")!;
    expect(JSON.parse(String(put.init.body))).toEqual({ ack_minutes: 10, resolve_minutes: 30, warn_percent: 80 });
  });
});

describe("chi tiết sự cố: chỉ số quanh sự cố và sự cố liên quan", () => {
  const t0 = Date.parse("2026-11-26T07:00:00Z") / 1000;
  const metrics = {
    start: "2026-11-26T06:45:00Z", end: "2026-11-26T07:26:00Z", step_s: 30, metrics_available: true, truncated: false,
    series: [
      { metric: "up", label: "", unit: "0/1", threshold: null, points: [[t0 - 60, 1], [t0, 0]] },
      { metric: "request_rate", label: "", unit: "rps", threshold: null, points: [[t0 - 60, 2], [t0, 0]] },
    ],
    markers: [{ kind: "opened", at: "2026-11-26T07:00:00Z", label: "Mở sự cố" },
              { kind: "resolved", at: "2026-11-26T07:11:00Z", label: "Hết cảnh báo" }],
  };

  it("vẽ biểu đồ theo loại cảnh báo, có vạch Mở / Hết cảnh báo và vùng tô; liệt kê sự cố liên quan", async () => {
    const related = [{ ...base, id: 9, alertname: "HostHighCpu", severity: "warning", offset_s: 180 },
                     { ...base, id: 4, alertname: "EndpointSlow", severity: "warning", offset_s: -300 }];
    mockFetch({ ...common(), "GET /api/incidents/7": detail({ related }), "GET /api/incidents/7/metrics": metrics });
    openAt("/su-co/7");
    const chart = await screen.findByRole("img", { name: "Request/giây quanh sự cố" });
    expect(screen.getByRole("img", { name: "Trạng thái up (1 = up) quanh sự cố" })).toBeInTheDocument();
    const option = JSON.parse(chart.getAttribute("data-option")!);
    const s0 = option.series[0];
    expect(s0.markLine.data.map((d: { label: { formatter: string } }) => d.label.formatter)).toEqual(["Mở sự cố", "Hết cảnh báo"]);
    expect(s0.markArea.data[0].map((d: { xAxis: number }) => d.xAxis)).toEqual([t0 * 1000, (t0 + 660) * 1000]);

    const card = screen.getByText("Sự cố liên quan").closest("section")!;
    expect(within(card).getByRole("link", { name: "#9 HostHighCpu" })).toHaveAttribute("href", "/su-co/9");
    expect(within(card).getByText("+3 phút")).toBeInTheDocument();
    expect(within(card).getByText("−5 phút")).toBeInTheDocument();
  });

  it("không có sự cố liên quan thì ẩn thẻ; Prometheus lỗi thì báo nhẹ", async () => {
    mockFetch({ ...common(), "GET /api/incidents/7": detail({ related: [] }),
                "GET /api/incidents/7/metrics": { ...metrics, metrics_available: false, series: [] } });
    openAt("/su-co/7");
    expect(await screen.findByText(/Không đọc được Prometheus nên chưa vẽ được biểu đồ/)).toBeInTheDocument();
    expect(screen.queryByText("Sự cố liên quan")).toBeNull();
  });
});

describe("thao tác hàng loạt và xuất CSV", () => {
  const rows = [{ ...base, id: 11 }, { ...base, id: 12, alertname: "HostHighCpu" }, { ...base, id: 13, alertname: "PostgresDown", status: "closed" }];
  const list = { items: rows, total: 3, page: 1, page_size: 25 };

  it("chọn tất cả (trừ sự cố đã đóng), xác nhận; phần lỗi được liệt kê và vẫn giữ chọn", async () => {
    const calls = mockFetch({ ...common(), "/api/incidents": list,
      "POST /api/incidents/bulk": { action: "acknowledge", succeeded: 1, skipped: 0, failed: 1,
        results: [{ id: 11, outcome: "ok", code: null, message: null },
                  { id: 12, outcome: "failed", code: "incident_closed", message: "Sự cố đã đóng, không thể thao tác thêm" }] } });
    openAt("/su-co?status=all");
    expect(await screen.findByLabelText("Chọn sự cố #13")).toBeDisabled();
    expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull();
    await userEvent.click(screen.getByLabelText("Chọn sự cố #11"));
    expect(window.location.pathname).toBe("/su-co");  // bấm ô chọn không mở chi tiết
    await userEvent.click(screen.getByLabelText("Chọn tất cả trang này"));
    const bar = screen.getByRole("region", { name: "Thao tác hàng loạt" });
    expect(within(bar).getByText("Đã chọn 2")).toBeInTheDocument();
    await userEvent.click(within(bar).getByRole("button", { name: "Xác nhận" }));
    expect(await screen.findByText("Đã xác nhận 1 sự cố, 1 không thực hiện được")).toBeInTheDocument();
    const post = calls.find((c) => c.url.pathname === "/api/incidents/bulk")!;
    expect(JSON.parse(String(post.init.body))).toEqual({ action: "acknowledge", ids: [11, 12] });
    expect(screen.getByText(/Sự cố đã đóng, không thể thao tác thêm/)).toBeInTheDocument();
    expect(screen.getByLabelText("Chọn sự cố #12")).toBeChecked();
    expect(screen.getByLabelText("Chọn sự cố #11")).not.toBeChecked();
  });

  it("đóng hàng loạt bắt buộc kết luận; đổi bộ lọc thì bỏ chọn", async () => {
    const calls = mockFetch({ ...common(), "/api/incidents": list,
      "POST /api/incidents/bulk": { action: "close", succeeded: 1, skipped: 0, failed: 0, results: [{ id: 11, outcome: "ok", code: null, message: null }] } });
    openAt("/su-co?status=all");
    await userEvent.click(await screen.findByLabelText("Chọn sự cố #11"));
    await userEvent.click(screen.getByRole("button", { name: "Đóng…" }));
    const dialog = screen.getByRole("dialog", { name: "Đóng 1 sự cố" });
    const submit = within(dialog).getByRole("button", { name: "Đóng sự cố" });
    expect(submit).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText("Kết luận chung"), "Bảo trì định kỳ");
    await userEvent.click(submit);
    expect(await screen.findByText("Đã đóng 1 sự cố")).toBeInTheDocument();
    expect(JSON.parse(String(calls.find((c) => c.url.pathname === "/api/incidents/bulk")!.init.body)))
      .toEqual({ action: "close", ids: [11], conclusion: "Bảo trì định kỳ" });
    await userEvent.click(screen.getByLabelText("Chọn sự cố #12"));
    await userEvent.click(screen.getByRole("tab", { name: /Sự cố của tôi/ }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Thao tác hàng loạt" })).toBeNull());
  });

  it("xuất CSV gửi đúng bộ lọc, không gửi phân trang; lỗi thì báo", async () => {
    const calls = mockFetch({ ...common(), "/api/incidents": list,
      "/api/incidents/export": () => ({ status: 422, body: { error: { code: "export_too_large", message: "Hãy thu hẹp bộ lọc." } } }) });
    openAt("/su-co?host=web&assignee=me&sort=due");
    await userEvent.click(await screen.findByRole("button", { name: "Xuất CSV" }));
    expect(await screen.findByText("Không xuất được CSV: Hãy thu hẹp bộ lọc.")).toBeInTheDocument();
    const q = Object.fromEntries(calls.find((c) => c.url.pathname === "/api/incidents/export")!.url.searchParams);
    expect(q).toEqual({ status: "open,acknowledged,in_progress", host: "web", assignee: "me", sort: "due", test: "false" });
  });
});
