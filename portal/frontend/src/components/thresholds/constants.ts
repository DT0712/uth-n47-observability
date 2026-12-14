export interface ThresholdMeta {
  label: string;
  unit: string;
  description: string;
  tuningTip: string;
  min: number;
  max: number;
  step: number;
  safeMin: number;
  safeMax: number;
}

export const THRESHOLD_META: Record<string, ThresholdMeta> = {
  host_cpu_usage_percent: {
    label: "CPU của máy",
    unit: "%",
    description: "Tỉ lệ sử dụng CPU trung bình trên toàn bộ các nhân xử lý của máy chủ.",
    tuningTip: "Nếu báo giả do tác vụ nền (cronjob, backup), hãy tăng ngưỡng lên 5–10% hoặc tăng thời gian duy trì (for).",
    min: 50,
    max: 99,
    step: 1,
    safeMin: 75,
    safeMax: 88,
  },
  host_memory_usage_percent: {
    label: "RAM của máy",
    unit: "%",
    description: "Phần trăm bộ nhớ vật lý (RAM) đang bị chiếm dụng, loại trừ vùng đệm có thể giải phóng.",
    tuningTip: "Linux thường tận dụng RAM làm cache; chỉ nên nâng ngưỡng nếu hệ thống không bị swap.",
    min: 60,
    max: 99,
    step: 1,
    safeMin: 80,
    safeMax: 92,
  },
  filesystem_usage_percent: {
    label: "Dung lượng đĩa đã dùng",
    unit: "%",
    description: "Tỉ lệ dung lượng phân vùng ổ cứng chính đã được sử dụng.",
    tuningTip: "Nên giữ ngưỡng an toàn ở mức 80–85% để kịp dọn dẹp log hoặc mở rộng ổ đĩa.",
    min: 60,
    max: 98,
    step: 1,
    safeMin: 80,
    safeMax: 90,
  },
  endpoint_probe_duration_seconds: {
    label: "Thời gian probe HTTP",
    unit: "s",
    description: "Tổng thời gian phản hồi từ lúc gửi yêu cầu kiểm tra sức khỏe HTTP đến khi nhận đủ dữ liệu.",
    tuningTip: "Nếu mạng nội bộ thỉnh thoảng dao động nhẹ, có thể nới thêm 0.5s – 1s.",
    min: 0.05,
    max: 5,
    step: 0.05,
    safeMin: 0.2,
    safeMax: 1.0,
  },
  service_latency_p95_seconds: {
    label: "Độ trễ p95 của demo app",
    unit: "s",
    description: "95% số lượng request của ứng dụng hoàn thành nhanh hơn mức thời gian này.",
    tuningTip: "Phản ánh trải nghiệm thực tế của người dùng; chỉ nâng ngưỡng nếu đã tối ưu truy vấn DB.",
    min: 0.05,
    max: 5,
    step: 0.05,
    safeMin: 0.2,
    safeMax: 0.8,
  },
  service_error_ratio: {
    label: "Tỉ lệ lỗi 5xx",
    unit: "tỉ lệ (0–1)",
    description: "Tỉ lệ các request trả về mã lỗi máy chủ (HTTP 500–599) trên tổng số request.",
    tuningTip: "Ví dụ 0.05 tương đương 5% request lỗi. Không nên đặt quá cao để tránh bỏ sót sự cố nghiêm trọng.",
    min: 0.01,
    max: 0.5,
    step: 0.01,
    safeMin: 0.02,
    safeMax: 0.08,
  },
  service_min_request_rate_rps: {
    label: "Lưu lượng tối thiểu xét lỗi",
    unit: "req/s",
    description: "Ngưỡng lưu lượng truy cập tối thiểu để kích hoạt quy tắc tính tỉ lệ lỗi, tránh báo giả lúc vắng khách.",
    tuningTip: "Tăng giá trị này nếu hệ thống hay báo giả vào ban đêm khi lượng truy cập thấp.",
    min: 0.1,
    max: 20,
    step: 0.1,
    safeMin: 0.5,
    safeMax: 5,
  },
  postgres_connections_usage_percent: {
    label: "Kết nối PostgreSQL",
    unit: "%",
    description: "Phần trăm số lượng kết nối hiện tại so với giới hạn max_connections của cơ sở dữ liệu.",
    tuningTip: "Nếu ứng dụng dùng connection pool (PgBouncer/HikariCP), hãy căn chỉnh khớp với kích thước pool.",
    min: 50,
    max: 98,
    step: 1,
    safeMin: 70,
    safeMax: 85,
  },
};

export const ALERT_TO_METRIC: Record<string, string> = {
  HostHighCpu: "host_cpu_usage_percent",
  HostHighMemory: "host_memory_usage_percent",
  HostDiskSpaceLow: "filesystem_usage_percent",
  FilesystemAlmostFull: "filesystem_usage_percent",
  EndpointSlow: "endpoint_probe_duration_seconds",
  ServiceHighLatency: "service_latency_p95_seconds",
  ServiceHighErrorRate: "service_error_ratio",
  PostgresTooManyConnections: "postgres_connections_usage_percent",
};

export const REPORT_RANGES = [
  { value: "7", label: "7 ngày qua" },
  { value: "30", label: "30 ngày qua" },
  { value: "all", label: "Toàn bộ" },
];
