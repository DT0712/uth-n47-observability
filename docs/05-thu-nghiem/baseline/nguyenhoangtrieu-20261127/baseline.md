# Kết quả đo baseline

- Cửa sổ: **2026-11-26 20:38 → 2026-11-27 20:38** giờ máy (24.00 giờ; UTC 2026-11-26T13:38:44.000+00:00 → 2026-11-27T13:38:44.000+00:00), bước 15 s
- Nhãn: baseline-24h-nguyenhoangtrieu
- Mẫu có lỗi giả lập đang bật: **0**
- Vòng đánh giá luật bị lỡ (Windows ngủ/đứng): **0.000**
- Khoảng trống dữ liệu dài nhất: **17 s** (bình thường ≈ 15 s)
- Kết luận: **dữ liệu sạch, dùng được**

## Chất lượng dữ liệu (theo mẫu `up{job="node"}`)

| Máy ảo | Độ phủ mẫu | Mẫu down | Khoảng trống dài nhất (s) |
|---|---|---|---|
| db | 100.00 % | 0 | 15 |
| monitor | 100.00 % | 0 | 17 |
| web | 100.00 % | 0 | 15 |

## Cảnh báo đã bắn trong cửa sổ (ngưỡng hiện hành)

Không có.

Mỗi cảnh báo ở đây là một **báo giả** với ngưỡng hiện hành (không có lỗi giả lập nào).

## Theo từng máy ảo

| Máy ảo | Chỉ số | Series | Đơn vị | TB | p99 | Max | Cơ học |
|---|---|---|---|---|---|---|---|
| monitor | filesystem_usage_percent | instance=monitor,mountpoint=/,job=node | % | 25.880 | 26.014 | 26.020 | 31.224 |
| monitor | filesystem_usage_percent | instance=monitor,mountpoint=/boot,job=node | % | 11.344 | 11.344 | 11.344 | 13.613 |
| monitor | filesystem_usage_percent | instance=monitor,mountpoint=/mnt/labdisk,job=node | % | 7.360 | 7.360 | 7.360 | 8.832 |
| monitor | host_cpu_usage_percent | instance=monitor | % | 3.105 | 9.798 | 39.165 | 46.998 |
| monitor | host_memory_usage_percent | instance=monitor,job=node | % | 33.212 | 35.224 | 38.525 | 46.231 |
| web | endpoint_probe_duration_seconds | instance=http://web/health,service=demo-app,job=blackbox-http | s | 0.006 | 0.010 | 0.063 | 0.075 |
| web | filesystem_usage_percent | instance=web,mountpoint=/,job=node | % | 21.121 | 21.149 | 21.149 | 25.379 |
| web | filesystem_usage_percent | instance=web,mountpoint=/boot,job=node | % | 11.344 | 11.344 | 11.344 | 13.613 |
| web | filesystem_usage_percent | instance=web,mountpoint=/mnt/labdisk,job=node | % | 7.360 | 7.360 | 7.360 | 8.832 |
| web | host_cpu_usage_percent | instance=web | % | 2.717 | 3.735 | 18.800 | 22.560 |
| web | host_memory_usage_percent | instance=web,job=node | % | 39.301 | 42.829 | 59.567 | 71.481 |
| web | service_error_ratio | instance=web,service=demo-app | ratio | 0.000 | 0.000 | 0.000 | 0.000 |
| web | service_latency_p95_seconds | instance=web,service=demo-app | s | 0.046 | 0.048 | 0.048 | 0.058 |
| web | service_request_rate_rps | instance=web,service=demo-app | rps | 1.591 | 1.778 | 1.867 | 0.633 |
| db | filesystem_usage_percent | instance=db,mountpoint=/,job=node | % | 21.703 | 21.713 | 21.713 | 26.055 |
| db | filesystem_usage_percent | instance=db,mountpoint=/boot,job=node | % | 11.344 | 11.344 | 11.344 | 13.613 |
| db | filesystem_usage_percent | instance=db,mountpoint=/mnt/labdisk,job=node | % | 7.360 | 7.360 | 7.360 | 8.832 |
| db | host_cpu_usage_percent | instance=db | % | 2.042 | 2.928 | 12.541 | 15.049 |
| db | host_memory_usage_percent | instance=db,job=node | % | 25.384 | 25.627 | 28.446 | 34.136 |
| db | postgres_connections_usage_percent | instance=db,service=postgresql | % | 2.002 | 2.000 | 3.000 | 3.600 |

## Theo từng chỉ số (gộp mọi series) và ngưỡng gợi ý

| Chỉ số | Đơn vị | Series | Mẫu | TB | p99 | Max | σ | Ngưỡng hiện hành | Cơ học | Ngưỡng gợi ý | Lý do |
|---|---|---|---|---|---|---|---|---|---|---|---|
| host_cpu_usage_percent | % | 3 | 17283 | 2.621 | 8.343 | 39.165 | 1.294 | 85 (baselined) | 46.998 | **85** | giữ: bình thường không chạm (max×1,2 / p99+3σ ≤ ngưỡng hiện hành) |
| host_memory_usage_percent | % | 3 | 17283 | 32.632 | 42.703 | 59.567 | 5.747 | 90 (baselined) | 71.481 | **90** | giữ: bình thường không chạm (max×1,2 / p99+3σ ≤ ngưỡng hiện hành) |
| filesystem_usage_percent | % | 9 | 51849 | 13.869 | 25.978 | 26.020 | 6.704 | 90 (baselined) | 31.224 | **90** | giữ: bình thường không chạm (max×1,2 / p99+3σ ≤ ngưỡng hiện hành) |
| postgres_connections_usage_percent | % | 1 | 5761 | 2.002 | 2.000 | 3.000 | 0.039 | 80 (baselined) | 3.600 | **80** | giữ: bình thường không chạm (max×1,2 / p99+3σ ≤ ngưỡng hiện hành) |
| endpoint_probe_duration_seconds | s | 1 | 5761 | 0.006 | 0.010 | 0.063 | 0.002 | 0.25 (baselined) | 0.075 | **0.076** | đệm trên mức bình thường; đối chiếu SLO trước khi chốt |
| service_latency_p95_seconds | s | 1 | 5761 | 0.046 | 0.048 | 0.048 | 0.001 | 0.25 (baselined) | 0.058 | **0.058** | đệm trên mức bình thường; đối chiếu SLO trước khi chốt |
| service_error_ratio | ratio | 1 | 5761 | 0.000 | 0.000 | 0.000 | 0.000 | 0.05 (baselined) | 0.000 | **0.05** | giữ: không có lỗi nào trong baseline, chọn theo SLO |
| service_request_rate_rps | rps | 1 | 5761 | 1.591 | 1.778 | 1.867 | 0.085 | 0.6 (baselined) | 0.633 | **0.633** | một nửa lưu lượng thấp nhất |
| endpoint_probe_success | 0/1 | 3 | 17283 | 1.000 | 1.000 | 1.000 | 0.000 | — |  |  |  |
| host_load1_per_core |  | 3 | 17283 | 0.020 | 0.240 | 1.375 | 0.059 | — |  |  |  |
| host_network_rx_Bps | B/s | 3 | 17283 | 1607.397 | 3401.543 | 50734.978 | 1636.361 | — |  |  |  |
| host_network_tx_Bps | B/s | 3 | 17283 | 1605.621 | 2700.870 | 113923.942 | 1788.003 | — |  |  |  |
| nginx_active_connections |  | 1 | 5761 | 2.041 | 3.000 | 4.000 | 0.219 | — |  |  |  |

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
