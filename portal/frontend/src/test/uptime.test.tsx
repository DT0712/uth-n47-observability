import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "../App";
import { ADMIN, mockFetch } from "./mockApi";

const HOSTS = [
  {
    id: 2,
    name: "web",
    address: "192.168.56.11",
    prom_instance: "web",
    grafana_dashboard_uid: "lab-host",
    description: "VM web",
    enabled: true,
    grafana_url: null,
    services: [
      {
        id: 1,
        host_id: 2,
        name: "demo-app",
        kind: "app",
        prom_labels: { job: "demo-app" },
        probe_instance: "http://web/health",
        grafana_dashboard_uid: "lab-service",
        enabled: true,
        grafana_url: null,
      },
      {
        id: 2,
        host_id: 2,
        name: "nginx",
        kind: "web",
        prom_labels: { job: "nginx" },
        probe_instance: "web:80",
        grafana_dashboard_uid: "lab-nginx",
        enabled: true,
        grafana_url: null,
      },
    ],
  },
];

const METRICS_OK = {
  start: "2026-11-26T06:00:00Z",
  end: "2026-11-26T07:00:00Z",
  step_s: 60,
  series: [
    { metric: "probe_success", label: "", unit: "0/1", threshold: null, points: [[1795672800, 1], [1795674600, 1], [1795676400, 1]] },
    { metric: "probe_duration", label: "", unit: "s", threshold: 0.25, points: [[1795672800, 0.004], [1795674600, 0.005], [1795676400, 0.006]] },
  ],
};

const METRICS_DOWN = {
  start: "2026-11-26T06:00:00Z",
  end: "2026-11-26T07:00:00Z",
  step_s: 60,
  series: [
    { metric: "probe_success", label: "", unit: "0/1", threshold: null, points: [[1795672800, 1], [1795676400, 0]] },
    { metric: "probe_duration", label: "", unit: "s", threshold: 0.25, points: [[1795672800, 0.002], [1795676400, 0.003]] },
  ],
};

function openAt(path: string) {
  sessionStorage.setItem("obslab.token", "tok");
  window.history.pushState({}, "", path);
  return render(<App />);
}

describe("điểm cuối & uptime SLA", () => {
  it("hiển thị thanh trạng thái 60 vạch, tính đúng SLA % và đổi khoảng thời gian trên URL", async () => {
    const calls = mockFetch({
      "GET /api/auth/me": ADMIN,
      "/api/hosts": HOSTS,
      "/api/services/1/metrics": METRICS_OK,
      "/api/services/2/metrics": METRICS_DOWN,
    });
    openAt("/uptime");

    const httpItem = await screen.findByLabelText("Điểm cuối http://web/health");
    expect(within(httpItem).getByText("HTTP")).toBeInTheDocument();
    expect(await within(httpItem).findByText("SLA 100,00 %")).toBeInTheDocument();
    expect(httpItem.querySelectorAll(".uptime-bar")).toHaveLength(60);

    const tcpItem = await screen.findByLabelText("Điểm cuối web:80");
    expect(within(tcpItem).getByText("TCP")).toBeInTheDocument();
    expect(within(tcpItem).getByText("SLA 50,00 %")).toBeInTheDocument();

    const kpis = screen.getByLabelText("Tổng hợp SLA");
    expect(within(kpis).getByText("1/2")).toBeInTheDocument();
    expect(within(kpis).getByText("75,00 %")).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Khoảng thời gian"), "1h");
    await waitFor(() => {
      expect(window.location.search).toContain("range=1h");
      expect(calls.some((c) => c.url.pathname === "/api/services/1/metrics" && c.url.searchParams.get("range") === "1h")).toBe(true);
    });
  });

  it("báo lỗi rõ ràng khi Prometheus không đọc được", async () => {
    mockFetch({
      "GET /api/auth/me": ADMIN,
      "/api/hosts": HOSTS,
      "/api/services/1/metrics": () => ({ status: 503, body: { error: { code: "prometheus_unavailable", message: "Không đọc được Prometheus: timeout" } } }),
      "/api/services/2/metrics": METRICS_OK,
    });
    openAt("/uptime");
    expect(await screen.findByText(/Không đọc được Prometheus nên chưa có dữ liệu probe/)).toBeInTheDocument();
  });
});
