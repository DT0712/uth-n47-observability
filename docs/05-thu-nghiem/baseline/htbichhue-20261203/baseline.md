# Kết quả đo baseline

- Cửa sổ: **2026-12-02 01:35 → 2026-12-03 01:35** giờ máy (24.00 giờ; UTC 2026-12-01T18:35:56.374+00:00 → 2026-12-02T18:35:56.374+00:00), bước 15 s
- Nhãn: baseline-24h-htbichhue
- Mẫu có lỗi giả lập đang bật: **0**
- Vòng đánh giá luật bị lỡ (Windows ngủ/đứng): **0.000**
- Khoảng trống dữ liệu dài nhất: **20 s** (bình thường ≈ 15 s)
- Kết luận: **dữ liệu sạch, dùng được**

## Chất lượng dữ liệu (theo mẫu `up{job="node"}`)

| Máy ảo | Độ phủ mẫu | Mẫu down | Khoảng trống dài nhất (s) |
|---|---|---|---|
| db | 100.00 % | 1 | 16 |
| monitor | 100.00 % | 0 | 20 |
| web | 100.00 % | 0 | 16 |

## Cảnh báo đã bắn trong cửa sổ (ngưỡng hiện hành)

Không có.

Mỗi cảnh báo ở đây là một **báo giả** với ngưỡng hiện hành (không có lỗi giả lập nào).

## Theo từng máy ảo

| Máy ảo | Chỉ số | Series | Đơn vị | TB | p99 | Max | Cơ học |
|---|---|---|---|---|---|---|---|
| monitor | filesystem_usage_percent | instance=monitor,mountpoint=/,job=node | % | 29.262 | 29.427 | 30.982 | 37.179 |
| monitor | filesystem_usage_percent | instance=monitor,mountpoint=/boot,job=node | % | 11.344 | 11.344 | 11.344 | 13.613 |
| monitor | filesystem_usage_percent | instance=monitor,mountpoint=/mnt/labdisk,job=node | % | 7.360 | 7.360 | 7.360 | 8.832 |
| monitor | host_cpu_usage_percent | instance=monitor | % | 28.494 | 47.558 | 61.779 | 74.135 |
| monitor | host_memory_usage_percent | instance=monitor,job=node | % | 41.286 | 43.512 | 50.055 | 60.066 |
| web | endpoint_probe_duration_seconds | instance=http://web/health,service=demo-app,job=blackbox-http | s | 0.041 | 0.107 | 0.560 | 0.672 |
| web | filesystem_usage_percent | instance=web,mountpoint=/,job=node | % | 21.188 | 21.217 | 21.217 | 25.461 |
| web | filesystem_usage_percent | instance=web,mountpoint=/boot,job=node | % | 11.344 | 11.344 | 11.344 | 13.613 |
| web | filesystem_usage_percent | instance=web,mountpoint=/mnt/labdisk,job=node | % | 7.360 | 7.360 | 7.360 | 8.832 |
| web | host_cpu_usage_percent | instance=web | % | 12.169 | 14.976 | 45.823 | 54.987 |
| web | host_memory_usage_percent | instance=web,job=node | % | 40.015 | 43.457 | 59.417 | 71.301 |
| web | service_error_ratio | instance=web,service=demo-app | ratio | 0.000 | 0.000 | 0.000 | 0.000 |
| web | service_latency_p95_seconds | instance=web,service=demo-app | s | 0.048 | 0.066 | 0.431 | 0.517 |
| web | service_request_rate_rps | instance=web,service=demo-app | rps | 1.569 | 1.755 | 1.845 | 0.551 |
| db | filesystem_usage_percent | instance=db,mountpoint=/,job=node | % | 21.736 | 21.738 | 21.738 | 26.086 |
| db | filesystem_usage_percent | instance=db,mountpoint=/boot,job=node | % | 11.344 | 11.344 | 11.344 | 13.613 |
| db | filesystem_usage_percent | instance=db,mountpoint=/mnt/labdisk,job=node | % | 7.360 | 7.360 | 7.360 | 8.832 |
| db | host_cpu_usage_percent | instance=db | % | 10.633 | 13.935 | 48.118 | 57.742 |
| db | host_memory_usage_percent | instance=db,job=node | % | 25.596 | 25.805 | 39.829 | 47.795 |
| db | postgres_connections_usage_percent | instance=db,service=postgresql | % | 2.022 | 3.000 | 3.000 | 3.600 |

## Theo từng chỉ số (gộp mọi series) và ngưỡng gợi ý

| Chỉ số | Đơn vị | Series | Mẫu | TB | p99 | Max | σ | Ngưỡng hiện hành | Cơ học | Ngưỡng gợi ý | Lý do |
|---|---|---|---|---|---|---|---|---|---|---|---|
| host_cpu_usage_percent | % | 3 | 17283 | 17.099 | 42.591 | 61.779 | 8.904 | 85 (baselined) | 74.135 | **85** | giữ: bình thường không chạm (max×1,2 / p99+3σ ≤ ngưỡng hiện hành) |
| host_memory_usage_percent | % | 3 | 17283 | 35.632 | 43.413 | 59.417 | 7.181 | 90 (baselined) | 71.301 | **90** | giữ: bình thường không chạm (max×1,2 / p99+3σ ≤ ngưỡng hiện hành) |
| filesystem_usage_percent | % | 9 | 51849 | 14.256 | 29.381 | 30.982 | 7.433 | 90 (baselined) | 37.179 | **90** | giữ: bình thường không chạm (max×1,2 / p99+3σ ≤ ngưỡng hiện hành) |
| postgres_connections_usage_percent | % | 1 | 5761 | 2.022 | 3.000 | 3.000 | 0.145 | 80 (baselined) | 3.600 | **80** | giữ: bình thường không chạm (max×1,2 / p99+3σ ≤ ngưỡng hiện hành) |
| endpoint_probe_duration_seconds | s | 1 | 5761 | 0.041 | 0.107 | 0.560 | 0.024 | 0.25 (baselined) | 0.672 | **0.68** | đệm trên mức bình thường; đối chiếu SLO trước khi chốt |
| service_latency_p95_seconds | s | 1 | 5761 | 0.048 | 0.066 | 0.431 | 0.009 | 0.25 (baselined) | 0.517 | **0.52** | đệm trên mức bình thường; đối chiếu SLO trước khi chốt |
| service_error_ratio | ratio | 1 | 5761 | 0.000 | 0.000 | 0.000 | 0.000 | 0.05 (baselined) | 0.000 | **0.05** | giữ: không có lỗi nào trong baseline, chọn theo SLO |
| service_request_rate_rps | rps | 1 | 5761 | 1.569 | 1.755 | 1.845 | 0.084 | 0.6 (baselined) | 0.551 | **0.551** | một nửa lưu lượng thấp nhất |
| endpoint_probe_success | 0/1 | 3 | 17283 | 1.000 | 1.000 | 1.000 | 0.000 | — |  |  |  |
| host_load1_per_core |  | 3 | 17282 | 0.258 | 1.305 | 3.170 | 0.266 | — |  |  |  |
| host_network_rx_Bps | B/s | 3 | 17283 | 1604.326 | 3500.520 | 63230.165 | 1647.195 | — |  |  |  |
| host_network_tx_Bps | B/s | 3 | 17283 | 1603.680 | 2720.502 | 3167.674 | 942.884 | — |  |  |  |
| nginx_active_connections |  | 1 | 5761 | 2.082 | 3.000 | 3.000 | 0.288 | — |  |  |  |

## Quy tắc gợi ý

- **Cơ học** = max(p99 + 3σ, max × 1,2) của từng series với ngưỡng trên; min × 0,5 với lưu lượng tối thiểu. Ở bảng
  theo chỉ số lấy series khắt khe nhất (vì mỗi chỉ số chỉ có một ngưỡng chung). Đây là mức thấp nhất mà baseline này
  không báo giả.
- **Sức chứa** (CPU, RAM, đĩa, kết nối PostgreSQL): giữ ngưỡng hiện hành nếu cơ học không vượt nó, ngược lại nâng lên
  cơ học. Không hạ ngưỡng xuống sát mức bình thường: ngưỡng sức chứa báo khi sắp hết tài nguyên, không phải khi khác thường.
  Đĩa gần như không đổi trong 24 giờ, nên phân phối % không nói được tốc độ đầy.
- **Chất lượng dịch vụ** (thời gian probe, p95 latency, tỉ lệ lỗi): cơ học làm tròn lên. Nhóm đối chiếu với SLO; nếu SLO
  thấp hơn mức bình thường thì vấn đề là năng lực hệ thống, không phải ngưỡng.
- Khi đã chốt: sửa `monitor/prometheus/rules/thresholds.yml` (`threshold_status: baselined`, ghi `basis`), chạy
  `python tools/reload.py`, ghi lý do vào `docs/05-thu-nghiem/`.
