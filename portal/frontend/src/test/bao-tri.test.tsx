// Lịch bảo trì (BR-15): tab Quản trị, tạo, hủy, cảnh báo silence lệch, badge Bảo trì. Backend giả.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import { until } from "../format";
import { ADMIN, mockFetch } from "./mockApi";

const at = (min: number) => new Date(Date.now() + min * 60000).toISOString();
const window1 = {
  id: 3, host: "web", service: "nginx", matchers: [{ name: "host", value: "web" }, { name: "service", value: "nginx" }],
  starts_at: at(-10), ends_at: at(50.5), reason: "Nâng cấp nginx", state: "active", silence_id: "s1", silence_state: "active",
  created_by: "admin", created_at: at(-10), cancelled_by: null, cancelled_at: null, reconciled_at: null,
};
const HOSTS = [
  { id: 3, name: "web", address: null, prom_instance: "web", description: null, enabled: true, grafana_url: null,
    services: [{ id: 5, host_id: 3, name: "nginx", kind: "web", prom_labels: {}, enabled: true }] },
  { id: 4, name: "db", address: null, prom_instance: "db", description: null, enabled: true, grafana_url: null, services: [] },
];
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, page_size: 25 });

function open(routes: Record<string, unknown>) {
  const calls = mockFetch({ "GET /api/auth/me": ADMIN, "/api/hosts": HOSTS, "/api/users": page([]), "/api/audit": page([]),
                            "/api/runbooks": [], "/api/incidents": page([]), ...routes } as never);
  sessionStorage.setItem("obslab.token", "tok");
  window.history.pushState({}, "", "/quan-tri?tab=bao-tri");
  render(<App />);
  return calls;
}

describe("lịch bảo trì", () => {
  it("liệt kê phạm vi, thời gian còn lại, trạng thái và cảnh báo khi silence bị mất", async () => {
    open({ "/api/maintenance": page([window1, { ...window1, id: 4, host: "db", service: null, silence_state: "missing", reason: "Vá PostgreSQL" }]) });
    const row = (await screen.findByText("Nâng cấp nginx")).closest("tr")!;
    expect(within(row).getByText("nginx")).toHaveClass("chip-mono");
    expect(within(row).getByText("50 phút")).toBeInTheDocument();
    expect(within(row).getByText("Đang hiệu lực")).toBeInTheDocument();
    expect(within(row).queryByText(/Silence/)).toBeNull();
    const row2 = screen.getByText("Vá PostgreSQL").closest("tr")!;
    expect(within(row2).getByText("cả máy")).toBeInTheDocument();
    expect(within(row2).getByText(/Silence không còn trong Alertmanager/)).toBeInTheDocument();
  });

  it("tạo lịch cho một dịch vụ trong 30 phút, hiện nguyên lỗi của backend", async () => {
    const bodies: unknown[] = [];
    let busy = true;
    open({
      "GET /api/maintenance": page([]),
      "POST /api/maintenance": (_u: URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        if (busy) {
          busy = false;
          return { status: 409, body: { error: { code: "maintenance_host_busy", message: "Máy web đang chạy kịch bản lỗi #9" } } };
        }
        return { status: 201, body: window1 };
      },
    });
    await screen.findByText("Không có lịch bảo trì nào.");
    await userEvent.click(await screen.findByRole("button", { name: "Tạo lịch bảo trì" }));
    const dlg = screen.getByRole("dialog", { name: "Tạo lịch bảo trì" });
    await userEvent.selectOptions(within(dlg).getByRole("combobox", { name: "Dịch vụ" }), "5");
    await userEvent.click(within(dlg).getByRole("radio", { name: "30 phút" }));
    await userEvent.type(within(dlg).getByLabelText("Lý do"), "Nâng cấp nginx");
    await userEvent.click(within(dlg).getByRole("button", { name: "Tạo lịch" }));
    expect(await within(dlg).findByText(/đang chạy kịch bản lỗi #9/)).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Tạo lịch" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(bodies[1]).toEqual({ host_id: 3, service_id: 5, starts_at: null, duration_minutes: 30, reason: "Nâng cấp nginx" });
  });

  it("hủy lịch phải xác nhận", async () => {
    let deleted = 0;
    open({ "GET /api/maintenance": page([window1]),
           "DELETE /api/maintenance/3": () => { deleted += 1; return { body: { ...window1, state: "cancelled" } }; } });
    await userEvent.click(await screen.findByRole("button", { name: "Hủy lịch bảo trì web nginx" }));
    expect(deleted).toBe(0);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Hủy lịch bảo trì" }));
    await waitFor(() => expect(deleted).toBe(1));
  });

  it("until đổi khoảng còn lại thành chữ", () => {
    expect(until(new Date(90 * 60000).toISOString(), 0)).toBe("1 giờ 30 phút");
    expect(until(new Date(30000).toISOString(), 0)).toBe("dưới 1 phút");
  });
});
