// Test giao diện: đăng nhập, phân quyền menu, trang tổng quan (dữ liệu giả, không cần backend).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { api, ApiError, setToken, setUnauthorizedHandler } from "../api/client";
import { App } from "../App";
import { ADMIN, mockFetch, OPERATOR, overviewData, overviewRoutes } from "./mockApi";

function openAt(path: string) {
  window.history.pushState({}, "", path);
  return render(<App />);
}

describe("client", () => {
  it("gắn token và đổi lỗi JSON thành ApiError có thông báo tiếng Việt", async () => {
    const calls = mockFetch({ "/api/x": () => ({ status: 409, body: { error: { code: "incident_still_firing", message: "Còn firing" } } }) });
    setToken("abc");
    const err = (await api("/api/x").catch((e) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("incident_still_firing");
    expect(err.message).toBe("Còn firing");
    expect(new Headers(calls[0].init.headers).get("Authorization")).toBe("Bearer abc");
    setToken(null);
  });

  it("401 gọi hàm đăng xuất", async () => {
    mockFetch({ "/api/x": () => ({ status: 401, body: { error: { code: "token_expired", message: "Hết hạn" } } }) });
    let called = false;
    setToken("abc");
    setUnauthorizedHandler(() => (called = true));
    await api("/api/x").catch(() => null);
    expect(called).toBe(true);
    setUnauthorizedHandler(null);
    setToken(null);
  });
});

describe("đăng nhập", () => {
  it("chưa đăng nhập thì về trang đăng nhập; đăng nhập đúng thì vào tổng quan", async () => {
    const calls = mockFetch({
      ...overviewRoutes(),
      "POST /api/auth/login": { access_token: "tok", token_type: "bearer", expires_at: "2026-11-26T08:00:00Z", user: ADMIN },
    });
    openAt("/tong-quan");
    await userEvent.type(await screen.findByLabelText("Tên đăng nhập"), "admin");
    await userEvent.type(screen.getByLabelText("Mật khẩu"), "admin-pass");
    await userEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    expect(await screen.findByRole("link", { name: "Tổng quan" })).toHaveClass("active");
    expect(sessionStorage.getItem("obslab.token")).toBe("tok");
    await waitFor(() => {
      const overviewCall = calls.find((c) => c.url.pathname === "/api/overview");
      expect(overviewCall && new Headers(overviewCall.init.headers).get("Authorization")).toBe("Bearer tok");
    });
  });

  it("đăng nhập sai hiện thông báo của backend", async () => {
    mockFetch({ "POST /api/auth/login": () => ({ status: 401, body: { error: { code: "invalid_credentials",
      message: "Sai tên đăng nhập hoặc mật khẩu, hoặc tài khoản đã bị khóa" } } }) });
    openAt("/dang-nhap");
    await userEvent.type(await screen.findByLabelText("Tên đăng nhập"), "admin");
    await userEvent.type(screen.getByLabelText("Mật khẩu"), "sai");
    await userEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sai tên đăng nhập");
  });

  it("bị tạm khóa (429): đếm ngược theo Retry-After, khóa nút", async () => {
    mockFetch({ "POST /api/auth/login": () => ({ status: 429, headers: { "Retry-After": "125" },
      body: { error: { code: "too_many_login_attempts", message: "Đăng nhập sai quá nhiều lần. Thử lại sau khoảng 3 phút" } } }) });
    openAt("/dang-nhap");
    await userEvent.type(await screen.findByLabelText("Tên đăng nhập"), "admin");
    await userEvent.type(screen.getByLabelText("Mật khẩu"), "sai");
    await userEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("tạm bị khóa");
    expect(alert).toHaveTextContent(/Thử lại sau 2:0[4-6]/);
    expect(screen.getByRole("button", { name: /Thử lại sau/ })).toBeDisabled();
  });

  it("mất kết nối: báo bằng tiếng Việt", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    openAt("/dang-nhap");
    await userEvent.type(await screen.findByLabelText("Tên đăng nhập"), "admin");
    await userEvent.type(screen.getByLabelText("Mật khẩu"), "x{Enter}");  // Enter để đăng nhập
    expect(await screen.findByRole("alert")).toHaveTextContent("Mất kết nối tới máy chủ portal");
  });

  it("thiếu mật khẩu thì nhắc, không gọi API", async () => {
    const calls = mockFetch({});
    openAt("/dang-nhap");
    await userEvent.type(await screen.findByLabelText("Tên đăng nhập"), "admin{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Nhập đủ tên đăng nhập và mật khẩu");
    expect(calls.some((c) => c.url.pathname === "/api/auth/login")).toBe(false);
  });

  it("ẩn/hiện mật khẩu, cảnh báo Caps Lock, ghi nhớ tên đăng nhập", async () => {
    mockFetch({ ...overviewRoutes(), "POST /api/auth/login": () => ({ body: { access_token: "tok", token_type: "bearer",
      expires_at: "2026-11-26T08:00:00Z", user: ADMIN } }) });
    openAt("/dang-nhap");
    const pass = await screen.findByLabelText("Mật khẩu");
    expect(pass).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Hiện mật khẩu" }));
    expect(pass).toHaveAttribute("type", "text");
    await userEvent.click(screen.getByRole("button", { name: "Ẩn mật khẩu" }));
    expect(pass).toHaveAttribute("type", "password");
    await userEvent.type(pass, "{CapsLock}A");
    expect(screen.getByText("Caps Lock đang bật")).toBeInTheDocument();
    await userEvent.type(pass, "{CapsLock}");
    await userEvent.clear(pass);
    await userEvent.type(screen.getByLabelText("Tên đăng nhập"), "admin");
    await userEvent.type(pass, "admin-pass");
    await userEvent.click(screen.getByLabelText("Ghi nhớ tên đăng nhập"));
    await userEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
    await waitFor(() => expect(window.location.pathname).toBe("/tong-quan"));
    expect(localStorage.getItem("obslab.rememberUser")).toBe("admin");
  });

  it("đã ghi nhớ thì điền sẵn tên đăng nhập", async () => {
    localStorage.setItem("obslab.rememberUser", "op1");
    mockFetch({});
    openAt("/dang-nhap");
    expect(await screen.findByLabelText("Tên đăng nhập")).toHaveValue("op1");
    expect(screen.getByLabelText("Ghi nhớ tên đăng nhập")).toBeChecked();
    localStorage.removeItem("obslab.rememberUser");
  });

  it("đăng xuất xóa token và về trang đăng nhập", async () => {
    mockFetch(overviewRoutes());
    sessionStorage.setItem("obslab.token", "tok");
    openAt("/tong-quan");
    await userEvent.click(await screen.findByRole("button", { name: "Tài khoản" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Đăng xuất" }));
    expect(await screen.findByLabelText("Tên đăng nhập")).toBeInTheDocument();
    expect(sessionStorage.getItem("obslab.token")).toBeNull();
  });
});

describe("tổng quan", () => {
  it("hiện ô KPI, dịch vụ, bảng máy chủ, sự cố và đồng hồ độ trễ", async () => {
    mockFetch(overviewRoutes());
    sessionStorage.setItem("obslab.token", "tok");
    openAt("/tong-quan");
    expect(await screen.findByLabelText("Máy đang giám sát: 2")).toBeInTheDocument();
    expect(screen.getByLabelText("Máy DOWN: 1")).toBeInTheDocument();
    expect(screen.getByLabelText("Sự cố chưa đóng: 1")).toBeInTheDocument();
    expect(screen.getByLabelText("Kịch bản lỗi đang chạy: 0")).toBeInTheDocument();  // số 0, không phải chữ
    expect(screen.getByText("1/2 dịch vụ đang chạy")).toBeInTheDocument();
    expect(screen.getByLabelText(/Thời gian phát hiện TB: 47,9 s/)).toBeInTheDocument();
    const servers = screen.getByRole("region", { name: "Tình trạng máy chủ" });
    const webRow = within(servers).getByText("web").closest("tr")!;
    expect(within(webRow).getByText("DOWN")).toBeInTheDocument();
    const incidents = screen.getByRole("region", { name: "Sự cố hiện tại" });
    expect(within(incidents).getByText("Nghiêm trọng")).toBeInTheDocument();
    expect(within(incidents).getByText("Mở")).toHaveClass("badge-sm", "st-open");
    expect(within(incidents).getByText("firing")).toHaveClass("badge-sm", "st-firing");
    expect(await screen.findByLabelText("demo-app p95: 47 ms")).toBeInTheDocument();
    expect(screen.getByLabelText("Sự cố theo mức độ: tổng 1")).toBeInTheDocument();
  });

  it("sự cố thử nghiệm: vẫn đếm trong KPI nhưng ghi tách riêng, có nhãn trong bảng", async () => {
    const data = overviewData();
    data.open_incidents = { ...data.open_incidents, total: 4, test: 1 };
    data.latest_incidents = [...data.latest_incidents,
      { ...data.latest_incidents[0], id: 8, alertname: "HostHighCpu", fault_run_id: 12 }];
    mockFetch({ ...overviewRoutes(), "/api/overview": data });
    sessionStorage.setItem("obslab.token", "tok");
    openAt("/tong-quan");
    expect(await screen.findByLabelText("Sự cố chưa đóng: 4 (1 thử nghiệm)")).toBeInTheDocument();
    const incidents = screen.getByRole("region", { name: "Sự cố hiện tại" });
    const row = within(incidents).getByText("HostHighCpu").closest("tr")!;
    expect(within(row).getByText("thử nghiệm")).toHaveClass("badge-sm", "st-test");
    expect(within(within(incidents).getByText("NginxDown").closest("tr")!).queryByText("thử nghiệm")).toBeNull();
  });

  it("không có Prometheus: báo rõ, máy hiện 'Không rõ' chứ không phải DOWN, sự cố vẫn hiện", async () => {
    mockFetch(overviewRoutes(ADMIN, false));
    sessionStorage.setItem("obslab.token", "tok");
    openAt("/tong-quan");
    // Ba chỗ cần Prometheus: biểu đồ chính, thẻ Độ trễ, bảng máy chủ — mỗi chỗ nói rõ một lần
    expect((await screen.findAllByText(/Không đọc được Prometheus/)).length).toBeGreaterThan(2);
    const servers = screen.getByRole("region", { name: "Tình trạng máy chủ" });
    expect(within(servers).getAllByText("Không rõ")).toHaveLength(2);
    expect(within(servers).queryByText("DOWN")).toBeNull();
    expect(screen.getByLabelText("Sự cố chưa đóng: 1")).toBeInTheDocument();
    expect(screen.getByText("Chưa có dữ liệu")).toBeInTheDocument();  // thẻ Dịch vụ, không phải "0/2"
    expect(screen.queryByText(/dịch vụ đang chạy/)).toBeNull();
  });

  it("donut tính mọi sự cố chưa đóng, cùng bộ lọc với ô KPI", async () => {
    const calls = mockFetch(overviewRoutes());
    sessionStorage.setItem("obslab.token", "tok");
    openAt("/tong-quan?host=web&service=nginx");
    expect(await screen.findByLabelText("Sự cố theo mức độ: tổng 1")).toBeInTheDocument();
    const call = calls.find((c) => c.url.pathname === "/api/incidents")!;
    expect(Object.fromEntries(call.url.searchParams)).toEqual({ status: "open,acknowledged", host: "web", service: "nginx",
                                                                page_size: "200" });
    expect(screen.getByText("Chưa đóng, tính cả sự cố thử nghiệm")).toBeInTheDocument();
  });

  it("chip lọc và khoảng thời gian nằm trên URL và được gửi lên API", async () => {
    const calls = mockFetch(overviewRoutes());
    sessionStorage.setItem("obslab.token", "tok");
    openAt("/tong-quan");
    await screen.findByLabelText("Máy đang giám sát: 2");
    await userEvent.selectOptions(screen.getByLabelText("Lọc theo máy"), "web");
    await userEvent.selectOptions(screen.getByLabelText("Khoảng thời gian"), "6h");
    await waitFor(() => expect(window.location.search).toContain("host=web"));
    expect(window.location.search).toContain("range=6h");
    await waitFor(() => expect(calls.some((c) => c.url.pathname === "/api/overview/series"
      && c.url.searchParams.get("range") === "6h" && c.url.searchParams.get("host") === "web")).toBe(true));
    expect(screen.getByRole("button", { name: "Bỏ lọc máy web" })).toBeInTheDocument();
  });

  it("operator không thấy menu Quản trị", async () => {
    mockFetch(overviewRoutes(OPERATOR));
    sessionStorage.setItem("obslab.token", "tok");
    openAt("/tong-quan");
    await screen.findByRole("link", { name: "Tổng quan" });
    expect(screen.queryByRole("link", { name: "Quản trị" })).toBeNull();
  });

  it("hiện trạng thái sức khỏe hệ thống ở Sidebar và cảnh báo firing liên kết sang sự cố", async () => {
    const routes = overviewRoutes();
    const okData = {
      ...routes["/api/overview"],
      hosts: routes["/api/overview"].hosts.map((h) => ({ ...h, up: true })),
      open_incidents: { total: 0, critical: 0, warning: 0, firing: 0, test: 0 },
    };
    mockFetch({
      ...routes,
      "/api/overview": okData,
      "/api/health": { status: "ok", database: true, prometheus: true, version: "1.2.0", time: "2026-11-26T07:00:00Z" },
      "/api/alerts": {
        items: [{ id: 10, alertname: "NginxDown", instance: "web", host: "web", service: "nginx", severity: "critical",
                  status: "firing", starts_at: "2026-11-26T06:55:00Z", first_received_at: "2026-11-26T06:55:10Z", incident_id: 7 }],
        total: 1, page: 1, page_size: 20,
      },
    });
    sessionStorage.setItem("obslab.token", "tok");
    openAt("/tong-quan");
    expect(await screen.findByText("Hệ thống sẵn sàng")).toBeInTheDocument();
    expect(screen.getByText(/2\/2 máy chủ UP/)).toBeInTheDocument();
    const nginxLinks = screen.getAllByRole("link", { name: /NginxDown/ });
    expect(nginxLinks.some((el) => el.getAttribute("href") === "/su-co/7")).toBe(true);
  });
});
