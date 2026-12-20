// Kiểu dữ liệu khớp docs/02-thiet-ke/api/openapi.yaml (chỉ những phần frontend dùng).

export type Role = "admin" | "operator";
export type Severity = "critical" | "warning" | "info";

export interface User {
  id: number;
  username: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  expires_at: string;
  user: User;
}

export interface OverviewService {
  id: number;
  name: string;
  up: boolean | null;
  probe_ok: boolean | null;
  open_incidents: number;
}

export interface OverviewHost {
  id: number;
  name: string;
  up: boolean | null;
  cpu_percent: number | null;
  memory_percent: number | null;
  disk_percent: number | null;
  network_rx_bps: number | null;
  network_tx_bps: number | null;
  uptime_s: number | null;
  in_maintenance?: boolean; // đang có lịch bảo trì hiệu lực (BR-15)
  open_incidents: number;
  grafana_url: string | null;
  services: OverviewService[];
}

export type IncidentStatus = "open" | "acknowledged" | "in_progress" | "closed";
export type SlaStateName = "ok" | "at_risk" | "breached" | "met";
/** Một hạn SLA (BR-12): remaining_s âm khi đã quá hạn; null khi đã xong. */
export interface SlaState { due_at: string; state: SlaStateName; remaining_s: number | null }
export interface UserRef { id: number; username: string; is_active: boolean }

export interface IncidentSummary {
  id: number;
  alertname: string;
  instance: string;
  host: string | null;
  service: string | null;
  severity: Severity;
  status: IncidentStatus;
  firing: boolean;
  is_false_positive: boolean;
  /** Khác rỗng: sự cố thử nghiệm do lần chạy kịch bản lỗi này gây ra (BR-09). */
  fault_run_id: number | null;
  is_test?: boolean;  // sự cố thử nghiệm (BR-09): do kịch bản lỗi hoặc cảnh báo thử của check_lab
  episode_count: number;
  summary: string | null;
  /** Lúc bắt đầu kích hoạt; rỗng khi cảnh báo đã hết. */
  firing_since?: string | null;
  /** Lần cuối biết cảnh báo còn kích hoạt. */
  last_fired_at?: string | null;
  opened_at: string;
  acknowledged_at: string | null;
  in_progress_at?: string | null;
  closed_at: string | null;
  assignee?: UserRef | null;
  tta_s?: number | null;
  ttr_s?: number | null;
  sla?: { ack: SlaState | null; resolve: SlaState | null } | null;
}

/** Số sự cố chưa đóng; test: sự cố thử nghiệm, không cộng vào KPI. */
export interface IncidentCounts {
  total: number; critical: number; warning: number; firing: number; unassigned: number; mine: number;
  sla_breached: number; sla_attention: number;
}
export interface IncidentOverview { real: IncidentCounts; test: IncidentCounts }

export interface Overview {
  generated_at: string;
  metrics_available: boolean;
  hosts: OverviewHost[];
  /** test: số sự cố thử nghiệm (BR-09), đã tính trong total. */
  open_incidents: { total: number; critical: number; warning: number; firing: number; test: number;
                    mine?: number; sla_at_risk?: number; sla_breached?: number };
  latest_incidents: IncidentSummary[];
  faults_running: number;
  detection_mean_s: number | null;
}

export interface MetricSeries {
  metric: string;
  label: string;
  unit: string;
  threshold: number | null;
  points: [number, number | null][];
}

export interface MetricSeriesSet {
  start: string;
  end: string;
  step_s: number;
  series: MetricSeries[];
}

export interface OverviewSeries {
  range: string;
  step_s: number;
  metrics_available: boolean;
  cpu: MetricSeriesSet;
  memory: MetricSeriesSet;
  requests: MetricSeriesSet;
  latency: MetricSeriesSet;
  latency_now: { name: string; value_s: number | null; threshold_s: number | null }[];
  uptime: { service_id: number; ratio: number | null }[];
}

export interface AlertEpisode {
  id: number;
  alertname: string;
  instance: string;
  host: string | null;
  service: string | null;
  severity: Severity;
  status: "firing" | "resolved";
  starts_at: string;
  first_received_at: string;
  incident_id: number | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface IncidentEvent {
  id: number;
  at: string;
  user: string | null;
  type: "opened" | "episode_firing" | "episode_resolved" | "acknowledged" | "note" | "false_positive" | "closed" | "fault_run"
    | "assigned" | "in_progress";
  content: string | null;
  /** fault_run: thông tin lần chạy; assigned: from_user/to_user; acknowledged/closed: bulk. */
  data?: FaultRunEventData | AssignEventData | { bulk?: boolean; reconciled?: boolean; reopened?: boolean; maintenance_id?: number;
    episode_id?: number; starts_at?: string; ends_at?: string } | null;
}

export interface FaultRunEventData { fault_run_id: number; case: string; scenario: string; target_host: string; injected_at: string; role: string }
export interface AssignEventData { from_user: string | null; to_user: string | null }

export interface IncidentMetrics extends MetricSeriesSet {
  metrics_available: boolean;
  truncated: boolean;
  markers: { kind: "opened" | "resolved" | "acknowledged" | "closed" | "episode_firing"; at: string; label: string }[];
}

/** Một dòng thống kê (FR-P28). Tỉ lệ từ 0 tới 1; null khi chưa có sự cố nào để tính. */
export interface IncidentStatsRow {
  key: string;
  incidents: number;
  acknowledged: number;
  closed: number;
  false_positive: number;
  false_positive_rate: number | null;
  mtta_s: number | null;
  mttr_s: number | null;
  sla_ack_met_rate: number | null;
  sla_resolve_met_rate: number | null;
}
export interface IncidentStats {
  from: string;
  to: string;
  tz: string;
  test_excluded: number;
  summary: IncidentStatsRow;
  by_week: IncidentStatsRow[];
  by_host: IncidentStatsRow[];
  by_alertname: IncidentStatsRow[];
}

/** Lịch bảo trì = một silence trong Alertmanager (BR-15); silence_state "missing" = bị xóa ngoài portal. */
export interface Maintenance {
  id: number;
  host: string;
  service: string | null;
  matchers: { name: string; value: string }[];
  starts_at: string;
  ends_at: string;
  reason: string;
  state: "scheduled" | "active" | "expired" | "cancelled";
  silence_id: string;
  silence_state: "pending" | "active" | "expired" | "missing" | "unknown";
  created_by: string;
  created_at: string;
  cancelled_by: string | null;
  cancelled_at: string | null;
  reconciled_at: string | null;
}

/** Kết quả thao tác hàng loạt (BR-14): skipped = đã ở trạng thái đích. */
export interface BulkResult {
  action: string; succeeded: number; skipped: number; failed: number;
  results: { id: number; outcome: "ok" | "skipped" | "failed"; code: string | null; message: string | null }[];
}

export interface SlaPolicy {
  severity: Severity;
  ack_minutes: number;
  resolve_minutes: number;
  warn_percent: number;
  updated_at: string | null;
  updated_by: string | null;
}

export interface FalsePositiveReport {
  from: string | null;
  to: string | null;
  incidents: number;
  test_excluded: number;
  total: number;
  false_positive: number;
  rate: number | null;
  by_alertname: { alertname: string; total: number; false_positive: number; rate: number | null }[];
}

export interface AlertEpisodeFull extends AlertEpisode {
  fingerprint: string;
  ends_at: string | null;
  resolved_received_at: string | null;
  labels: Record<string, string>;
  annotations: Record<string, string>;
}

export interface RunbookSummary {
  alertname: string;
  title: string;
  severity: string | null;
  category: string | null;
  status: "draft" | "reviewed";
  loaded_at: string;
}

export interface Runbook extends RunbookSummary {
  body_md: string;
  source_path: string;
}

export interface IncidentDetail extends IncidentSummary {
  acknowledged_by: string | null;
  in_progress_by?: string | null;
  closed_by: string | null;
  assigned_at?: string | null;
  resolved_at?: string | null;
  /** Cùng máy, mở lệch ≤ 10 phút (BR-13); offset_s = lệch so với sự cố này. */
  related?: (IncidentSummary & { offset_s: number })[];
  false_positive_reason: string | null;
  conclusion: string | null;
  can_close: boolean;
  episodes: AlertEpisodeFull[];
  events: IncidentEvent[];
  runbook: RunbookSummary | null;
  grafana_url: string | null;
}

export interface HostItem {
  id: number;
  name: string;
  services: { id: number; name: string }[];
}

export interface ServiceDetail {
  id: number;
  host_id: number;
  name: string;
  kind: "web" | "app" | "database" | "other";
  prom_labels: Record<string, string>;
  probe_instance: string | null;
  grafana_dashboard_uid: string | null;
  enabled: boolean;
  grafana_url: string | null;
}

export interface HostDetail {
  id: number;
  name: string;
  address: string | null;
  prom_instance: string;
  grafana_dashboard_uid: string | null;
  description: string | null;
  enabled: boolean;
  grafana_url: string | null;
  services: ServiceDetail[];
}

export interface Threshold {
  name: string;
  value: number | null;
  status: "provisional" | "baselined";
  basis: string;
}

export interface FaultParam {
  name: string;
  type: "integer" | "enum";
  min: number | null;
  max: number | null;
  default: number | string | null;
  choices: string[];
}

export interface FaultScenario {
  scenario: string;
  title: string;
  hosts: string[];
  params: FaultParam[];
  root_alert: string;
  expected_alerts: string[];
  max_hold_s: number;
  simulated?: boolean; // chỉ backend mới có: thiếu trường này = backend cũ, không cho chạy
  root_by_service?: Record<string, string>; // service-stop: cảnh báo gốc theo service
  service_hosts?: Record<string, string>;   // service-stop: máy chứa service
}

export interface Preflight {
  host: string;
  clean: boolean;
  reasons: string[];
  eval_lag_s: number | null;
  vm_clock_offset_s: number | null;
  active_run_id: number | null;
  cooldown_left_s?: number;
  checks?: PreflightCheck[]; // thiếu khi backend là bản cũ
  warnings?: string[]; // chỉ để báo: không chặn, không làm lần chạy mất hợp lệ
}

/** Một mục kiểm tra trước khi chạy. blocking: không đạt thì backend từ chối; còn lại vẫn chạy nhưng không hợp lệ. */
export interface PreflightCheck {
  key: string;
  label: string;
  ok: boolean;
  blocking: boolean;
  detail: string;
}

export interface EmergencyStopResult {
  hosts: { host: string; ok: boolean; error: string | null }[];
  run_ids: number[];
}

export interface LabLockState {
  locked: boolean;
  reason: string | null;
  locked_by: string | null;
  locked_at: string | null;
}

export type FaultRunStatus = "pending" | "running" | "recovering" | "completed" | "failed" | "cancelled";

export interface FaultRun {
  id: number;
  scenario: string;
  host: string;
  params: Record<string, string | number>;
  status: FaultRunStatus;
  valid: boolean;
  invalid_reasons: string[];
  root_alert: string;
  expected_alerts: string[];
  requested_by: string | null;
  requested_at: string;
  injected_at: string | null;
  recovered_at: string | null;
  stop_reason: string | null;
  first_detection_s: number | null;
  root_detection_s: number | null;
  root_resolved_s: number | null;
  error: string | null;
  // Kịch bản nhiều bước (backend mới); thiếu = lần chạy đo một bước như cũ
  mode?: FaultRunMode;
  case?: string;
  hosts?: string[];
  step_count?: number;
  template_id?: number | null;
  abort_reason?: string | null;
  // Tự hủy: có abort_at mà stop_reason khác abort_code = đang đếm ngược; bằng nhau = đã hủy
  abort_code?: string | null;
  abort_at?: string | null;
  abort_score?: number | null;
  max_total_s?: number | null;
}

export type FaultRunMode = "measure" | "explore";

/** Một bước khi tạo mẫu/lần chạy: một lỗi cơ bản trên một máy, bắt đầu sau start_after_s giây, giữ hold_s giây. */
export interface FaultStepInput {
  scenario: string;
  host: string;
  params: Record<string, string | number>;
  start_after_s: number;
  hold_s: number;
}

export interface StepPreview extends FaultStepInput {
  idx: number;
  end_s: number;
  root_alert: string;
  expected_alerts: string[];
}

/** Kết quả kiểm khô: chế độ gợi ý, tổng thời gian, máy dùng, cảnh báo mong đợi từng bước. */
export interface StepsPreview {
  mode_hint: FaultRunMode;
  measure_ok: boolean;
  total_s: number;
  hosts: string[];
  steps: StepPreview[];
}

export interface FaultTemplate {
  id: number;
  name: string;
  description: string | null;
  tags: string[];
  steps: FaultStepInput[];
  is_builtin: boolean;
  version: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  preview: StepsPreview | null; // null: mẫu không còn hợp lệ
}
export type FaultStepStatus = "pending" | "running" | "recovering" | "done" | "failed" | "cancelled";

export interface FaultRunStep {
  idx: number;
  scenario: string;
  host: string;
  params: Record<string, string | number>;
  start_after_s: number;
  hold_s: number;
  root_alert: string;
  expected_alerts: string[];
  status: FaultStepStatus;
  injected_at: string | null;
  recovered_at: string | null;
  stop_reason: string | null;
  error: string | null;
  first_detection_s: number | null;
  root_detection_s: number | null;
  root_resolved_s: number | null;
  vm_clock_offset_s: number | null;
}

export interface FaultRunDetail extends FaultRun {
  hold_s: number;
  note: string | null;
  vm_clock_offset_s: number | null;
  eval_lag_s: number | null;
  config: Record<string, unknown> | null;
  alerts: { alert_episode_id: number; alertname: string; instance: string; role: "root" | "expected" | "extra" | "unrelated";
            delay_s: number; received_at: string; step_idx?: number | null }[];
  steps?: FaultRunStep[];
  template_snapshot?: { id: number; name: string; version: number; steps: unknown[] } | null;
  stop_on_alert?: boolean;
  linger_s?: number;
}

// ---------------------------------------------------------- thống kê, báo cáo từng lần chạy (GĐ5 nâng cấp)
export interface StatSummary {
  runs: number;
  n: number; // số lần có cảnh báo gốc = cỡ mẫu
  few: boolean;
  mean: number | null;
  median: number | null;
  p95: number | null;
  min: number | null;
  max: number | null;
  q1: number | null;
  q3: number | null;
  stdev: number | null;
}
export interface StatReference { mean: number; suite: string; n: number }
export interface CaseStat extends StatSummary {
  case: string;
  scenario: string;
  host: string;
  root_alert: string;
  reference: StatReference | null;
  points: { run_id: number; at: string; value: number }[];
}
export interface FaultStats {
  min_samples: number;
  total: number;
  detected: number;
  excluded: { explore: number; unfinished: number; invalid: number };
  cases: CaseStat[];
  matrix: { hosts: string[]; columns: { key: string; label: string }[];
            cells: (StatSummary & { host: string; column: string; scenario: string })[] };
}
export interface FaultRunReport {
  run: FaultRunDetail;
  generated_at: string;
  conclusion: { verdict: "detected" | "not_detected" | "invalid" | "aborted" | "failed"; text: string };
  impact: FaultImpact & { source: "snapshot" | "live" | "none"; source_note: string };
  abort_reason: string | null;
  timeline: TimelineEvent[];
  alerts: { role: "root" | "expected" | "extra" | "unrelated"; alertname: string; instance: string | null; host: string | null;
            delay_s: number; step_idx: number | null }[];
  recommendations: { rule: string; condition: string; general: boolean; title: string; evidence: string; advice: string }[];
  omitted_rules: string[];
  reference: StatReference | null;
  samples: number | null;
}

export interface AuditEntry {
  id: number;
  at: string;
  user: string | null;
  action: string;
  object_type: string | null;
  object_id: string | null;
  detail: Record<string, unknown> | null;
  client_ip: string | null;
}

/** Máy đang bị khóa bởi một lần chạy kịch bản lỗi (BR-06 mở rộng). */
export interface HostLock {
  host: string;
  fault_run_id: number;
  run_status: string;
  case: string;
  locked_at: string;
}

// ---------------------------------------------------------- giám sát trực tiếp lần chạy (GĐ3 nâng cấp)
export interface ImpactMetric {
  key: "probe_success" | "error_ratio" | "latency_p95" | "request_rate";
  title: string;
  unit: string;
  bad: "up" | "down";
  baseline: number | null;
  current: number | null;
  worst: number | null;
  change_pct: number | null;
  worst_change_pct: number | null;
  spark: [number, number][];
}

/** Tải/trạng thái của đối tượng bị gây lỗi (unit "up": 1 = đang chạy, 0 = đã dừng); không tính vào điểm. */
export interface ImpactTarget {
  key: string;
  title: string;
  unit: "%" | "up" | "s" | "ratio";
  bad: "up" | "down";
  threshold: number | null;
  baseline: number | null;
  current: number | null;
  worst: number | null;
  change_pct: number | null;
  worst_change_pct: number | null;
  breached: boolean | null;
  worst_breached: boolean | null;
  spark: [number, number][];
}

export interface FaultImpact {
  t0: string | null;
  baseline_s: number; // 300, ngắn hơn nếu phải bỏ đoạn dính lần chạy trước
  baseline_affected_by?: number | null; // còn dưới 2 phút sạch vì lần chạy này
  start: string | null;
  end: string | null;
  step_s: number | null;
  metrics_available: boolean;
  metrics: ImpactMetric[];
  probes: { instance: string; value: number | null }[];
  roles: Record<"root" | "expected" | "extra" | "unrelated", number>;
  score: number | null;
  level: "low" | "medium" | "high" | null;
  parts: Record<string, number>;
  missing: string[];
  targets?: ImpactTarget[]; // thiếu khi backend là bản cũ
  floor_reasons?: string[];
  shared_with?: number[]; // lần chạy khác trùng thời gian: điểm tính chung toàn lab
  shared_active?: boolean; // trong số đó còn lần chạy đang hoạt động
  gap_s?: number | null; // khoảng trống mẫu dài nhất lúc đang có lỗi (quá 2 chu kỳ scrape): điểm có thể thấp hơn thực tế
  unavailable?: "no_data" | "expired" | "not_injected" | "prometheus_error" | null; // vì sao không có số liệu
}

export type EventSeverity = "critical" | "warning" | "info";

export interface TimelineEvent {
  id: string;
  at: string;
  kind: string;
  severity: EventSeverity;
  step_idx: number | null;
  title: string;
  detail: string | null;
}

export interface FaultTimeline {
  now: string;
  events: TimelineEvent[];
  pending: { alertname: string; instance: string; host: string | null; severity: string }[];
  prometheus_available: boolean;
}
