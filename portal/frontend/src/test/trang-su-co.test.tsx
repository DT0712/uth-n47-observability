// Test trang Sự cố bản gọn: định dạng hạn SLA, màu theo mức quá hạn, ô trạng thái, sắp xếp, KPI, thao tác, màn hình nhỏ.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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

// Dùng ở các phần sau
void userEvent;
