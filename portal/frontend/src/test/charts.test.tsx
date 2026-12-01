import { describe, expect, it } from "vitest";
import { seriesColor } from "../components/charts";
import { soloUrl } from "../grafana";

describe("màu biểu đồ", () => {
  it("mỗi máy một màu riêng, cố định bất kể thứ tự đường", () => {
    const colors = ["monitor", "web", "db"].map((h, i) => seriesColor(h, i));
    expect(new Set(colors).size).toBe(3);
    expect(seriesColor("web", 0)).toBe(seriesColor("web", 2));
    expect(seriesColor("db", 5)).toBe(colors[2]);
  });

  it("dịch vụ và probe có màu riêng, khác màu máy", () => {
    const hosts = new Set(["monitor", "web", "db"].map((h, i) => seriesColor(h, i)));
    expect(hosts.has(seriesColor("demo-app", 0))).toBe(false);
    expect(hosts.has(seriesColor("http://web/health", 1))).toBe(false);
  });

  it("panel Grafana nhúng đồng bộ theme sáng/tối", () => {
    const dark = new URL(soloUrl("http://127.0.0.1:3000/d/lab-host/host", 9, "1h", "dark"));
    const light = new URL(soloUrl("http://127.0.0.1:3000/d/lab-host/host", 9, "1h", "light"));
    expect(dark.searchParams.get("theme")).toBe("dark");
    expect(light.searchParams.get("theme")).toBe("light");
  });
});
