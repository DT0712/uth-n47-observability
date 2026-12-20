// Test trang Sự cố bản gọn: định dạng hạn SLA, màu theo mức quá hạn, ô trạng thái, sắp xếp, KPI, thao tác, màn hình nhỏ.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { IncidentStateCell } from "../components/Badges";
import { DueCell } from "../components/Sla";
import { exactTime, SLA_SEVERE_OVERDUE_S, slaRemaining, slaSevere, spanShort } from "../format";
import type { IncidentSummary } from "../types";
import { ADMIN, mockFetch } from "./mockApi";

const NOW = Date.now();
const at = (s: number) => new Date(NOW + s * 1000).toISOString();
const MIN = 60, H = 3600, DAY = 86400;

export function inc(over: Partial<IncidentSummary> = {}): IncidentSummary {
  return {
    id: 7, alertname: "NginxDown", instance: "web", host: "web", service: "nginx", severity: "critical", status: "open",
    firing: true, is_false_positive: false, fault_run_id: null, episode_count: 1, summary: "Nginx dừng", firing_since: at(-200 * MIN),
    last_fired_at: at(-5 * MIN), opened_at: at(-15 * DAY), acknowledged_at: null, in_progress_at: null, closed_at: null, assignee: null,
    sla: { ack: { due_at: at(-5 * MIN), state: "breached", remaining_s: -300 }, resolve: { due_at: at(30 * MIN), state: "ok", remaining_s: 1800 } },
    ...over,
  };
}

const common = {
  "GET /api/auth/me": ADMIN,
  "/api/hosts": [{ id: 3, name: "web", services: [] }],
  "/api/runbooks": [],
  "/api/users/assignable": [{ id: 1, username: "admin", is_active: true }, { id: 2, username: "op1", is_active: true }],
};
const page = (items: IncidentSummary[], total = items.length) => ({ items, total, page: 1, page_size: 25 });

function openAt(path: string) {
  sessionStorage.setItem("obslab.token", "tok");
  window.history.pushState({}, "", path);
  return render(<App />);
}

describe("định dạng hạn SLA", () => {
  it.each([
    [12 * H + 39 * MIN, "12 g 39 ph"], [15 * DAY + H + 50 * MIN, "15 ngày 1 g"], [2 * DAY + 5 * MIN, "2 ngày"], [3 * H, "3 g"],
    [59 * MIN + 59, "59 ph"], [59, "dưới 1 ph"], [0, "dưới 1 ph"], [-(12 * H + 39 * MIN), "12 g 39 ph"],
  ])("%i giây -> %s", (s, text) => expect(spanShort(s)).toBe(text));

  it("Còn / Quá theo dấu", () => {
    expect(slaRemaining(2 * H + 10 * MIN)).toBe("Còn 2 g 10 ph");
    expect(slaRemaining(-(12 * H + 39 * MIN))).toBe("Quá 12 g 39 ph");
    expect(slaRemaining(-(15 * DAY + H))).toBe("Quá 15 ngày 1 g");
  });

  it("chỉ nghiêm trọng khi quá ngưỡng VÀ mức độ cao", () => {
    expect(slaSevere(SLA_SEVERE_OVERDUE_S + 1, "critical")).toBe(true);
    expect(slaSevere(SLA_SEVERE_OVERDUE_S + 1, "warning")).toBe(true);
    expect(slaSevere(SLA_SEVERE_OVERDUE_S, "critical")).toBe(false);
    expect(slaSevere(99 * DAY, "info")).toBe(false);
  });

  it("thời điểm chính xác dd/MM/yyyy HH:mm", () => {
    expect(exactTime(new Date(2026, 11, 5, 9, 7).toISOString())).toBe("05/12/2026 09:07");
    expect(exactTime(null)).toBe("—");
  });
});

describe("ô Hạn và ô Trạng thái", () => {
  const due = (over: Partial<IncidentSummary>) => render(<DueCell inc={inc(over)} now={NOW} />).container.firstElementChild!;
  const sla = (resolveS: number, state: "ok" | "breached" | "met", remaining = true) => ({
    ack: { due_at: at(-DAY), state: "met" as const, remaining_s: null },
    resolve: { due_at: at(resolveS), state, remaining_s: remaining ? resolveS : null } });

  it("quá nhẹ màu cam, quá lâu ở mức cao màu đỏ, mức thấp vẫn cam", () => {
    const light = due({});
    expect(light).toHaveClass("due-breached");
    expect(light).toHaveTextContent("Quá 5 phSLA xác nhận");
    expect(light.getAttribute("title")).toMatch(/^Hạn: \d\d\/\d\d\/\d{4} \d\d:\d\d$/);
    const late = { status: "acknowledged" as const, acknowledged_at: at(-3 * DAY), sla: sla(-2 * DAY, "breached") };
    expect(due(late)).toHaveClass("due-severe");
    expect(due({ ...late, severity: "info" })).toHaveClass("due-breached");
  });

  it("sự cố đã đóng: đạt hạn hoặc trễ bao lâu", () => {
    const closed = { status: "closed" as const, firing: false, acknowledged_at: at(-2 * DAY), closed_at: at(-H) };
    expect(due({ ...closed, sla: sla(0, "met", false) })).toHaveTextContent("Đạt hạnSLA khắc phục");
    expect(due({ ...closed, sla: sla(-3 * H, "breached", false) })).toHaveTextContent("Trễ 2 gSLA khắc phục");
  });

  it("đang kích hoạt: chấm + chữ + thời lượng; đã hết thì ghi lần cuối", () => {
    const { rerender } = render(<IncidentStateCell inc={inc()} now={NOW} />);
    expect(screen.getByText("Mở")).toHaveClass("st-open");
    expect(screen.getByText("Đang kích hoạt · 3 g 20 ph")).toHaveClass("firing-state", "on");
    rerender(<IncidentStateCell inc={inc({ firing: false, firing_since: null, last_fired_at: at(-2 * H) })} now={NOW} />);
    expect(screen.queryByText(/Đang kích hoạt/)).toBeNull();
    expect(screen.getByText("Lần cuối 2 giờ trước")).toBeInTheDocument();
  });
});

describe("bảng sự cố", () => {
  it("vạch đỏ chỉ cho Nghiêm trọng đang kích hoạt; máy trùng instance chỉ hiện một lần", async () => {
    mockFetch({ ...common, "/api/incidents": page([inc(), inc({ id: 8, alertname: "PostgresDown", firing: false, host: "db", instance: "db:5432" }),
                                                   inc({ id: 9, alertname: "HostHighCpu", severity: "warning" })]) });
    openAt("/su-co");
    const row = async (name: string) => (await screen.findByText(name, { selector: "td b" })).closest("tr")!;
    expect(await row("NginxDown")).toHaveClass("row-urgent");
    expect(await row("PostgresDown")).not.toHaveClass("row-urgent");
    expect(await row("HostHighCpu")).not.toHaveClass("row-urgent");
    expect(within(await row("NginxDown")).getAllByText("web")).toHaveLength(1);
    expect(within(await row("PostgresDown")).getByText("db:5432")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText("Nginx dừng")[0]).toHaveAttribute("title", "Nginx dừng"));
  });
});

describe("mặc định, sắp xếp, KPI", () => {
  const real = { total: 9, critical: 3, warning: 5, firing: 4, unassigned: 6, mine: 2, sla_breached: 7, sla_attention: 8 };
  const test = { total: 2, critical: 1, warning: 1, firing: 2, unassigned: 2, mine: 0, sla_breached: 1, sla_attention: 1 };
  const routes = { ...common, "/api/incidents/summary": { real, test },
    "/api/reports/incident-stats": { summary: { mtta_s: 130, mttr_s: 7500 } },
    "/api/incidents": (url: URL) => ({ body: page([inc()], url.searchParams.get("test") === "true" ? 2 : 1) }) };
  const lastList = (calls: ReturnType<typeof mockFetch>) =>
    calls.filter((c) => c.url.pathname === "/api/incidents" && c.url.searchParams.get("page_size") === "25").at(-1)!.url.searchParams;

  it("mặc định ưu tiên xử lý; đổi sắp xếp thì lên URL và được nhớ", async () => {
    const calls = mockFetch(routes);
    const { unmount } = openAt("/su-co");
    await screen.findByText("NginxDown", { selector: "td b" });
    expect(lastList(calls).get("sort")).toBe("priority");
    await userEvent.selectOptions(screen.getByLabelText("Sắp xếp"), "-opened_at");
    await waitFor(() => expect(window.location.search).toContain("sort=-opened_at"));
    unmount();
    openAt("/su-co");
    await screen.findByText("NginxDown", { selector: "td b" });
    expect(lastList(calls).get("sort")).toBe("-opened_at");
    expect(screen.getByLabelText("Sắp xếp")).toHaveValue("-opened_at");
  });

  it("giá trị sắp xếp đã lưu không hợp lệ thì về mặc định", async () => {
    localStorage.setItem("obslab.incidents.sort", "xau");
    const calls = mockFetch(routes);
    openAt("/su-co");
    await screen.findByText("NginxDown", { selector: "td b" });
    expect(lastList(calls).get("sort")).toBe("priority");
  });

  it("KPI không tính thử nghiệm; bấm thì lọc, bấm lại thì bỏ lọc; tab nhanh theo bộ lọc thử nghiệm", async () => {
    const calls = mockFetch(routes);
    openAt("/su-co");
    expect(await screen.findByLabelText("Chưa có người phụ trách: 6")).toBeInTheDocument();
    expect(await screen.findByLabelText("MTTA: 2 ph (30 ngày gần nhất)")).toBeInTheDocument();
    expect(screen.getByLabelText("MTTR: 2 g 5 ph (30 ngày gần nhất)")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Chưa có người/ })).toHaveTextContent("(6)");
    await userEvent.click(screen.getByLabelText("Nghiêm trọng: 3"));
    await waitFor(() => expect(lastList(calls).get("severity")).toBe("critical"));
    expect(lastList(calls).get("test")).toBe("false");
    expect(lastList(calls).get("status")).toBe("open,acknowledged,in_progress");
    expect(screen.getByLabelText("Nghiêm trọng: 3")).toHaveAttribute("aria-current", "true");
    await userEvent.click(screen.getByLabelText("Nghiêm trọng: 3"));
    await waitFor(() => expect(window.location.search).toBe(""));
    await userEvent.click(await screen.findByRole("button", { name: "Hiện" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: /Chưa có người/ })).toHaveTextContent("(8)"));
    expect(screen.getByLabelText("Chưa có người phụ trách: 6")).toBeInTheDocument();
    expect(screen.queryByText(/Đang ẩn/)).toBeNull();
  });
});

describe("thao tác nhanh", () => {
  const err = { error: { code: "x", message: "Backend từ chối" } };
  const row = async (name: string) => (await screen.findByText(name, { selector: "td b" })).closest("tr")!;
  const menuOf = async (id: number) => {
    await userEvent.click(screen.getByRole("button", { name: `Thao tác khác với sự cố #${id}` }));
    return within(screen.getByRole("menu")).getAllByRole("menuitem").map((b) => b.textContent);
  };

  it("chỉ hiện nút hợp lệ theo trạng thái", async () => {
    const me = { id: 1, username: "admin", is_active: true };
    mockFetch({ ...common, "/api/incidents": page([
      inc({ id: 1 }), inc({ id: 2, status: "acknowledged", firing: false }), inc({ id: 3, status: "in_progress", assignee: me, is_false_positive: true }),
      inc({ id: 4, status: "closed", firing: false })]) });
    openAt("/su-co?status=all");
    await screen.findAllByText("NginxDown", { selector: "td b" });
    expect(await menuOf(1)).toEqual(["Xác nhận", "Đánh dấu báo giả", "Mở chi tiết"]);  // còn kích hoạt: chưa đóng được
    expect(await menuOf(2)).toEqual(["Nhận xử lý", "Đóng", "Đánh dấu báo giả", "Mở chi tiết"]);
    expect(await menuOf(3)).toEqual(["Đóng", "Mở chi tiết"]);
    expect(await menuOf(4)).toEqual(["Mở chi tiết"]);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(window.location.pathname).toBe("/su-co");
  });

  it("Nhận: đổi ngay trước khi backend trả lời; lỗi thì trả lại như cũ và báo", async () => {
    let reply: (v: Response) => void = () => {};
    const calls = mockFetch({ ...common, "/api/incidents": page([inc()]) });
    const base = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => String(url).endsWith("/assign")
      ? new Promise<Response>((r) => { calls.push({ url: new URL(url, "http://x"), init: init! }); reply = r; }) : base(url, init));
    openAt("/su-co");
    await userEvent.click(await screen.findByRole("button", { name: "Nhận sự cố #7" }));
    expect(window.location.pathname).toBe("/su-co");
    expect(within(await row("NginxDown")).getByText("Đã xác nhận")).toBeInTheDocument();
    expect(within(await row("NginxDown")).getByText("admin")).toBeInTheDocument();
    expect(JSON.parse(String(calls.at(-1)!.init.body))).toEqual({ user_id: 1 });
    reply(new Response(JSON.stringify(err), { status: 409 }));
    expect(await screen.findByText("Sự cố #7: Backend từ chối")).toBeInTheDocument();
    expect(within(await row("NginxDown")).getByText("Mở")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nhận sự cố #7" })).toBeEnabled();
  });

  it("đóng từ dòng cần kết luận; backend từ chối thì hộp thoại giữ chữ đã nhập", async () => {
    let ok = false;
    const calls = mockFetch({ ...common, "/api/incidents": page([inc({ firing: false })]),
      "POST /api/incidents/7/close": () => (ok ? { body: inc() } : { status: 409, body: err }) });
    openAt("/su-co");
    await userEvent.click(await screen.findByRole("button", { name: "Đóng sự cố #7" }));
    const dialog = screen.getByRole("dialog", { name: "Đóng sự cố #7" });
    await userEvent.type(within(dialog).getByLabelText("Kết luận"), "Đã bật lại Nginx");
    await userEvent.click(within(dialog).getByRole("button", { name: "Đóng sự cố" }));
    expect(await within(dialog).findByText("Backend từ chối")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Kết luận")).toHaveValue("Đã bật lại Nginx");
    ok = true;
    await userEvent.click(within(dialog).getByRole("button", { name: "Đóng sự cố" }));
    expect(await screen.findByText("Đã đóng sự cố #7")).toBeInTheDocument();
    expect(JSON.parse(String(calls.filter((c) => c.url.pathname.endsWith("/close")).at(-1)!.init.body))).toEqual({ conclusion: "Đã bật lại Nginx" });
  });

  it("hàng loạt: gán người phụ trách và đánh dấu báo giả gửi đúng dữ liệu", async () => {
    const calls = mockFetch({ ...common, "/api/incidents": page([inc({ id: 11 }), inc({ id: 12, alertname: "HostHighCpu" })]),
      "POST /api/incidents/bulk": (_: URL, init: RequestInit) => {
        const b = JSON.parse(String(init.body));
        return { body: { action: b.action, succeeded: 2, skipped: 0, failed: 0, results: b.ids.map((id: number) => ({ id, outcome: "ok" })) } };
      } });
    const sent = () => JSON.parse(String(calls.filter((c) => c.url.pathname.endsWith("/bulk")).at(-1)!.init.body));
    openAt("/su-co");
    await userEvent.click(await screen.findByLabelText("Chọn tất cả trang này"));
    await userEvent.click(screen.getByRole("button", { name: "Gán người phụ trách…" }));
    let dialog = screen.getByRole("dialog", { name: "Giao 2 sự cố" });
    await userEvent.click(await within(dialog).findByRole("radio", { name: /op1/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Giao" }));
    expect(await screen.findByText("Đã giao 2 sự cố")).toBeInTheDocument();
    expect(sent()).toEqual({ action: "assign", ids: [11, 12], user_id: 2 });
    await userEvent.click(screen.getByLabelText("Chọn sự cố #12"));
    await userEvent.click(screen.getByRole("button", { name: "Đánh dấu báo giả…" }));
    dialog = screen.getByRole("dialog", { name: "Đánh dấu 1 sự cố là báo giả" });
    await userEvent.type(within(dialog).getByLabelText("Lý do chung"), "Tải đột biến ngắn");
    await userEvent.click(within(dialog).getByRole("button", { name: "Đánh dấu báo giả" }));
    await waitFor(() => expect(sent()).toEqual({ action: "false_positive", ids: [12], reason: "Tải đột biến ngắn" }));
  });
});

describe("màn hình nhỏ và chọn cột", () => {
  /** Giả bề rộng cửa sổ cho matchMedia("(max-width: Npx)"). */
  const width = (px: number) => vi.stubGlobal("matchMedia", (q: string) => ({
    matches: px <= Number(/max-width: (\d+)px/.exec(q)?.[1] ?? -1), media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  const heads = () => screen.getAllByRole("columnheader").map((h) => h.textContent).filter(Boolean);

  it("màn hình rộng đủ cột; hẹp thì ẩn cột phụ, bật lại được và được nhớ", async () => {
    mockFetch({ ...common, "/api/incidents": page([inc()]) });
    const wide = openAt("/su-co");
    await screen.findByText("NginxDown", { selector: "td b" });
    expect(heads()).toEqual(["Mức độ", "Cảnh báo", "Máy / instance", "Trạng thái", "Người phụ trách", "Hạn", "Số đợt", "Tóm tắt", "Mở lúc"]);
    wide.unmount();
    width(1200);
    const narrow = openAt("/su-co");
    await screen.findByText("NginxDown", { selector: "td b" });
    expect(heads()).toEqual(["Mức độ", "Cảnh báo", "Máy / instance", "Trạng thái", "Người phụ trách", "Hạn", "Mở lúc"]);
    await userEvent.click(screen.getByRole("button", { name: "Cột" }));
    const menu = within(screen.getByRole("group", { name: "Cột hiển thị" }));
    await userEvent.click(menu.getByLabelText("Tóm tắt"));
    await userEvent.click(menu.getByLabelText("Mở lúc"));
    const now = ["Mức độ", "Cảnh báo", "Máy / instance", "Trạng thái", "Người phụ trách", "Hạn", "Tóm tắt"];
    expect(heads()).toEqual(now);
    narrow.unmount();
    openAt("/su-co");
    await screen.findByText("NginxDown", { selector: "td b" });
    expect(heads()).toEqual(now);
  });

  it("điện thoại: mỗi sự cố một thẻ, vẫn chọn, nhận việc và mở menu được", async () => {
    width(390);
    const calls = mockFetch({ ...common, "/api/incidents": page([inc(), inc({ id: 8, alertname: "HostHighCpu", severity: "warning" })]),
                              "POST /api/incidents/7/assign": inc() });
    openAt("/su-co");
    const card = (await screen.findByText("NginxDown", { selector: "li b" })).closest("li")!;
    expect(screen.queryByRole("table")).toBeNull();
    expect(card).toHaveClass("row-urgent");
    expect(within(card).getByText("Quá 5 ph")).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Nhận sự cố #7" }));
    await waitFor(() => expect(calls.some((c) => c.url.pathname === "/api/incidents/7/assign")).toBe(true));
    await userEvent.click(screen.getByLabelText("Chọn tất cả trang này"));
    expect(screen.getByRole("region", { name: "Thao tác hàng loạt" })).toHaveTextContent("Đã chọn 2");
    await userEvent.click(within(card).getByRole("button", { name: /Thao tác khác/ }));
    expect(screen.getByRole("menuitem", { name: "Đánh dấu báo giả" })).toBeInTheDocument();
  });
});

describe("cảnh báo thử của check_lab", () => {
  it("có nhãn Thử nghiệm dù không gắn kịch bản lỗi", async () => {
    mockFetch({ ...common, "/api/incidents": page([inc({ alertname: "LabTestAlert", severity: "info", is_test: true }), inc({ id: 8 })]) });
    openAt("/su-co?test=all");
    const row = (await screen.findByText("LabTestAlert", { selector: "td b" })).closest("tr")!;
    expect(within(row).getByText("Thử nghiệm")).toHaveAttribute("title", "Cảnh báo thử của công cụ check_lab");
    expect(within(screen.getByText("NginxDown", { selector: "td b" }).closest("tr")!).queryByText("Thử nghiệm")).toBeNull();
  });
});
