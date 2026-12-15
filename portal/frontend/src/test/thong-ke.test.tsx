// Trang thống kê sự cố (FR-P28): KPI so với kỳ trước, bảng, bộ lọc trên URL, xuất CSV. Backend giả.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { span, weekLabel } from "../format";
import { weeksAgo } from "../pages/IncidentStatsPage";
import { mockFetch, OPERATOR } from "./mockApi";

const row = (key: string, over: Record<string, unknown> = {}) => ({
  key, incidents: 4, acknowledged: 3, closed: 2, false_positive: 1, false_positive_rate: 0.25, mtta_s: 250, mttr_s: 7500,
  sla_ack_met_rate: 0.5, sla_resolve_met_rate: null, ...over,
});
const stats = (over: Record<string, unknown> = {}) => ({
  from: "2026-10-05T00:00:00Z", to: "2026-11-26T00:00:00Z", tz: "Asia/Ho_Chi_Minh", test_excluded: 7, summary: row("all"),
  by_week: [row("2026-11-16", { incidents: 0, mtta_s: null, mttr_s: null }), row("2026-11-23")],
  by_host: [row("web")], by_alertname: ["A1", "A2", "A3", "A4", "A5", "A6"].map((k) => row(k)), ...over,
});

function open(path: string, body: unknown = stats()) {
  let first = true;
  const calls = mockFetch({
    "GET /api/auth/me": OPERATOR, "/api/hosts": [{ id: 3, name: "web", services: [] }],
    "/api/reports/incident-stats": (u: URL) => {
      const previous = !first && u.searchParams.has("to");
      first = false;
      return { body: previous ? stats({ summary: row("all", { mtta_s: 600, false_positive_rate: null }) }) : body };
    },
  });
  sessionStorage.setItem("obslab.token", "tok");
  window.history.pushState({}, "", path);
  render(<App />);
  return () => calls.filter((c) => c.url.pathname === "/api/reports/incident-stats").map((c) => c.url.searchParams);
}

describe("thống kê sự cố", () => {
  it("hiện KPI kèm kỳ trước, số thử nghiệm bị loại, bảng và top in đậm", async () => {
    const requests = open("/thong-ke-su-co");
    expect(await screen.findByLabelText("MTTA (xác nhận): 4 phút 10 giây (kỳ trước 10 phút)")).toBeInTheDocument();
    expect(screen.getByLabelText("Tỉ lệ báo giả: 25 %")).toBeInTheDocument(); // kỳ trước chưa có số thì không hiện
    expect(screen.getByLabelText(/^Khắc phục đúng SLA: —/)).toBeInTheDocument();
    expect(screen.getByText(/Không tính 7 sự cố thử nghiệm/)).toBeInTheDocument();
    const t = within(screen.getByRole("region", { name: "Theo loại cảnh báo" }));
    expect(t.getByText("A5").tagName).toBe("B");
    expect(t.getByText("A6").tagName).toBe("TD");
    const weeks = within(screen.getByRole("region", { name: "Theo tuần" })).getAllByRole("row");
    expect(weeks[1]).toHaveTextContent("23/11"); // tuần mới nhất lên đầu
    const [now, prev] = requests();
    expect(now.get("from")).toBe(weeksAgo(8).toISOString());
    expect(now.has("to")).toBe(false);
    expect(prev.get("to")).toBe(now.get("from")); // kỳ trước liền kề, cùng 8 tuần
    expect(Date.parse(prev.get("to")!) - Date.parse(prev.get("from")!)).toBe(8 * 7 * 86400000);
    expect(screen.getByRole("link", { name: "Thống kê sự cố" })).toHaveClass("active");
    expect(within(screen.getByRole("navigation", { name: "Menu chính" })).getByRole("link", { name: "Sự cố" })).not.toHaveClass("active");
  });

  it("đổi kỳ và máy thì gọi lại đúng tham số và lưu trên URL; ngày tùy chọn gồm cả ngày cuối", async () => {
    const requests = open("/thong-ke-su-co?ky=tuy-chon&tu=2026-11-01&den=2026-11-10");
    await screen.findByText("A1");
    expect(requests()[0].get("from")).toBe(new Date("2026-11-01T00:00").toISOString());
    expect(requests()[0].get("to")).toBe(new Date("2026-11-11T00:00").toISOString());
    await userEvent.click(screen.getByRole("button", { name: "4 tuần" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Máy" }), "web");
    await waitFor(() => expect(window.location.search).toContain("host=web"));
    await waitFor(() => expect(requests().some((q) => q.get("host") === "web" && q.get("from") === weeksAgo(4).toISOString())).toBe(true));
  });

  it("không có sự cố thì hiện trống, xuất CSV gọi format=csv", async () => {
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const requests = open("/thong-ke-su-co", stats({ summary: row("all", { incidents: 0, mtta_s: null }) }));
    expect(await screen.findByText("Không có sự cố nào trong khoảng này.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Xuất CSV" }));
    await waitFor(() => expect(requests().some((q) => q.get("format") === "csv")).toBe(true));
  });

  it("định dạng khoảng thời gian, tuần và mốc thứ Hai", () => {
    expect([span(null), span(45), span(250), span(600), span(7500)]).toEqual(["—", "45 giây", "4 phút 10 giây", "10 phút", "2 giờ 5 phút"]);
    expect(weekLabel("2026-11-23")).toBe("23/11");
    expect(weeksAgo(1, new Date(2026, 10, 29, 23))).toEqual(new Date(2026, 10, 23)); // Chủ nhật vẫn thuộc tuần từ 23/11
    expect(weeksAgo(2, new Date(2026, 10, 23))).toEqual(new Date(2026, 10, 16));
  });
});
