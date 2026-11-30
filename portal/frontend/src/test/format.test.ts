import { describe, expect, it } from "vitest";
import { metricAxis, metricValue, pct } from "../format";

describe("định dạng số hiển thị", () => {
  it("dùng dấu phẩy thập phân và đơn vị tách khỏi số", () => {
    expect(pct(39.24)).toBe("39,2 %");
    expect(metricValue("%", 39.24)).toBe("39,2 %");
    expect(metricValue("rps", 1.2)).toBe("1,2 req/s");
  });

  it("tỉ lệ 0–1 luôn hiển thị dưới dạng phần trăm", () => {
    expect(metricValue("ratio", 0.05)).toBe("5 %");
    expect(metricAxis("ratio", 0.05)).toBe("5 %");
  });

  it("thời gian dưới 1 giây hiển thị bằng ms, từ 1 giây bằng s", () => {
    expect(metricValue("s", 0.048)).toBe("48 ms");
    expect(metricValue("s", 1.5)).toBe("1,5 s");
    expect(metricAxis("s", 0.25)).toBe("250 ms");
  });

  it("giá trị thiếu là gạch, không phải 0", () => {
    expect(metricValue("%", null)).toBe("—");
    expect(metricValue("%", undefined)).toBe("—");
  });
});
