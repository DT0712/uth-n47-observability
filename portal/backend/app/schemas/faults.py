"""Schema kịch bản lỗi (openapi: FaultScenario, Preflight, FaultRunCreate, FaultRun, FaultRunDetail).

Tạo lần chạy theo một trong hai cách:
  - cách cũ (một lỗi, chế độ measure): scenario + host + params + hold_s;
  - nhiều bước: steps (+ mode; mặc định explore khi nhiều hơn một bước hoặc có bước bắt đầu sau).
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, model_validator

Scenario = Literal["cpu", "memory", "disk", "service-stop", "latency", "errors"]
Host = Literal["web", "db"]
Mode = Literal["measure", "explore"]


class FaultStepIn(BaseModel):
    scenario: Scenario
    host: Host
    params: dict[str, int | str] = Field(default_factory=dict, max_length=4)
    start_after_s: int = Field(0, ge=0, le=1800)
    hold_s: int = Field(240, ge=30, le=840)


class FaultTemplateIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    description: str | None = Field(None, max_length=2000)
    tags: list[str] = Field(default_factory=list, max_length=8)
    steps: list[FaultStepIn] = Field(min_length=1, max_length=8)

    @model_validator(mode="after")
    def _clean(self) -> FaultTemplateIn:
        self.name = self.name.strip()
        if not self.name:
            raise ValueError("Tên mẫu không được để trống")
        self.tags = list(dict.fromkeys(t.strip() for t in self.tags if t.strip()))
        if any(len(t) > 32 for t in self.tags):
            raise ValueError("Mỗi thẻ tối đa 32 ký tự")
        return self


class FaultTemplatePatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=128)
    description: str | None = Field(None, max_length=2000)
    tags: list[str] | None = Field(None, max_length=8)
    steps: list[FaultStepIn] | None = Field(None, min_length=1, max_length=8)


class StepPreview(BaseModel):
    idx: int
    scenario: str
    host: str
    params: dict[str, Any]
    start_after_s: int
    hold_s: int
    end_s: int
    root_alert: str
    expected_alerts: list[str]


class StepsPreview(BaseModel):
    """Kết quả kiểm khô danh sách bước: chế độ gợi ý, tổng thời gian, máy dùng, cảnh báo mong đợi từng bước."""
    mode_hint: Mode
    measure_ok: bool
    total_s: int
    hosts: list[str]
    steps: list[StepPreview]


class FaultTemplate(BaseModel):
    id: int
    name: str
    description: str | None
    tags: list[str]
    steps: list[dict[str, Any]]
    is_builtin: bool
    version: int
    created_by: str | None
    created_at: datetime
    updated_at: datetime
    preview: StepsPreview | None  # None: mẫu không còn hợp lệ (vd. giới hạn đổi), sửa lại trước khi chạy


class StepsIn(BaseModel):
    steps: list[FaultStepIn] = Field(min_length=1, max_length=8)


class FaultRunCreate(BaseModel):
    scenario: Scenario | None = None
    host: Host | None = None
    params: dict[str, int | str] = Field(default_factory=dict, max_length=4)
    hold_s: int = Field(240, ge=30, le=840)
    steps: list[FaultStepIn] | None = Field(None, min_length=1, max_length=8)
    template_id: int | None = None
    rerun_of: int | None = None  # chạy lại đúng các bước của một lần chạy cũ
    mode: Mode | None = None
    stop_on_alert: bool = True
    linger_s: int = Field(30, ge=0, le=120)
    require_clean: bool = False
    # explore: tự hủy khi điểm ảnh hưởng ≥ ngưỡng này; null = không hủy theo điểm; không gửi = mặc định của hệ thống
    abort_score: int | None = Field(None, ge=1, le=100)
    note: str | None = Field(None, max_length=500)
    # Lab thật: bắt buộc, phải đúng bằng tập máy sẽ bị gây lỗi (kiểm ở api/faults.py để còn ghi audit lần bị từ chối)
    confirm_hosts: list[Annotated[str, Field(max_length=64)]] | None = Field(None, max_length=8)

    @model_validator(mode="after")
    def _one_way(self) -> FaultRunCreate:
        ways = sum((self.scenario is not None or self.host is not None, self.steps is not None,
                    self.template_id is not None, self.rerun_of is not None))
        if ways != 1:
            raise ValueError("Dùng đúng một cách: scenario + host (một lỗi), steps (nhiều bước), template_id (mẫu) "
                             "hoặc rerun_of (chạy lại)")
        if ways == 1 and (self.scenario is not None or self.host is not None) and (self.scenario is None or self.host is None):
            raise ValueError("Cần cả scenario và host")
        return self

    def resolved(self, max_hold_s: int, template_steps: list[dict[str, Any]] | None = None
                 ) -> tuple[list[dict[str, Any]], Mode]:
        """Danh sách bước và chế độ chạy sau khi điền mặc định (template_steps: bước của mẫu khi có template_id)."""
        if self.steps is None and template_steps is None:
            return ([{"scenario": self.scenario, "host": self.host, "params": dict(self.params), "start_after_s": 0,
                      "hold_s": min(self.hold_s, max_hold_s)}], self.mode or "measure")
        steps = [s.model_dump() for s in self.steps] if self.steps is not None else [dict(s) for s in template_steps or []]
        return steps, self.mode or mode_hint(steps)


def mode_hint(steps: list[dict[str, Any]]) -> Mode:
    """Gợi ý chế độ: một bước bắt đầu ngay thì đo được (measure), còn lại là khám phá (explore)."""
    return "measure" if len(steps) == 1 and steps[0].get("start_after_s", 0) == 0 else "explore"


class FaultRun(BaseModel):
    id: int
    scenario: str
    host: str
    params: dict[str, Any]
    status: str
    valid: bool
    invalid_reasons: list[str]
    root_alert: str
    expected_alerts: list[str]
    requested_by: str | None
    requested_at: datetime
    injected_at: datetime | None
    recovered_at: datetime | None
    stop_reason: str | None
    first_detection_s: float | None
    root_detection_s: float | None
    root_resolved_s: float | None
    error: str | None
    mode: Mode = "measure"
    case: str = ""
    hosts: list[str] = Field(default_factory=list)
    step_count: int = 1
    template_id: int | None = None
    abort_reason: str | None = None
    max_total_s: int | None = None
    abort_code: str | None = None  # có abort_at: đang đếm ngược (running, stop_reason khác abort_code) hoặc đã hủy
    abort_at: datetime | None = None
    abort_score: int | None = None


class MatchedAlert(BaseModel):
    alert_episode_id: int
    alertname: str
    instance: str
    role: Literal["root", "expected", "extra", "unrelated"]
    delay_s: float
    received_at: datetime
    step_idx: int | None = None


class FaultRunStep(BaseModel):
    idx: int
    scenario: str
    host: str
    params: dict[str, Any]
    start_after_s: int
    hold_s: int
    root_alert: str
    expected_alerts: list[str]
    status: str
    injected_at: datetime | None
    recovered_at: datetime | None
    stop_reason: str | None
    error: str | None
    first_detection_s: float | None
    root_detection_s: float | None
    root_resolved_s: float | None
    vm_clock_offset_s: float | None


class FaultRunDetail(FaultRun):
    hold_s: int
    note: str | None
    vm_clock_offset_s: float | None
    eval_lag_s: float | None
    config: dict[str, Any] | None
    stop_on_alert: bool
    linger_s: int
    alerts: list[MatchedAlert]
    steps: list[FaultRunStep] = Field(default_factory=list)
    template_snapshot: dict[str, Any] | None = None


class EmergencyHost(BaseModel):
    host: str
    ok: bool
    error: str | None


class EmergencyStop(BaseModel):
    hosts: list[EmergencyHost]  # kết quả "obslab-fault recover" trên từng VM
    run_ids: list[int]  # các lần chạy bị dừng


class LabLockIn(BaseModel):
    locked: bool
    reason: str | None = Field(None, max_length=500)

    @model_validator(mode="after")
    def _need_reason(self) -> LabLockIn:
        self.reason = (self.reason or "").strip() or None
        if self.locked and (self.reason is None or len(self.reason) < 3):
            raise ValueError("Ghi lý do khóa lab (ít nhất 3 ký tự)")
        return self


class LabLockState(BaseModel):
    locked: bool
    reason: str | None = None
    locked_by: str | None = None
    locked_at: datetime | None = None


class HostLock(BaseModel):
    host: str
    fault_run_id: int
    run_status: str
    case: str
    locked_at: datetime


class HostLockRelease(BaseModel):
    confirm: str = Field(description="Gõ lại đúng tên máy")
    reason: str = Field(min_length=3, max_length=500)


class HostLockReleased(BaseModel):
    host: str
    fault_run_id: int | None
    run_status: str | None
    cut_steps: list[int]  # số thứ tự (từ 1) các bước trên máy này bị cắt


class ImpactMetric(BaseModel):
    key: str
    title: str
    unit: str
    bad: Literal["up", "down"]
    baseline: float | None
    current: float | None
    worst: float | None
    change_pct: float | None
    worst_change_pct: float | None
    spark: list[list[float]]


class ImpactTarget(BaseModel):
    """Tải/trạng thái của đối tượng bị gây lỗi (unit "up": 1 = đang chạy, 0 = đã dừng). Không tính vào điểm."""
    key: str
    title: str
    unit: str
    bad: Literal["up", "down"]
    threshold: float | None
    baseline: float | None
    current: float | None
    worst: float | None
    change_pct: float | None
    worst_change_pct: float | None
    breached: bool | None  # hiện tại vượt ngưỡng (hoặc dịch vụ đang dừng)
    worst_breached: bool | None  # đã từng, kể từ T0
    spark: list[list[float]]


class FaultImpact(BaseModel):
    """Ảnh hưởng của lần chạy so với baseline T0 − 5 phút; công thức điểm ở services/fault_impact.py."""
    t0: datetime | None
    baseline_s: int  # số giây trước T0 dùng làm baseline: 300, ngắn hơn nếu phải bỏ đoạn dính lần chạy trước
    baseline_affected_by: int | None = None  # còn dưới 2 phút sạch vì lần chạy này: % thay đổi có thể sai
    start: datetime | None
    end: datetime | None
    step_s: float | None
    metrics_available: bool
    metrics: list[ImpactMetric]
    probes: list[dict[str, Any]]
    roles: dict[str, int]
    score: float | None
    level: Literal["low", "medium", "high"] | None
    parts: dict[str, float]
    missing: list[str]
    targets: list[ImpactTarget]
    shared_with: list[int]  # lần chạy khác trùng thời gian: điểm tính chung toàn lab, không quy được cho lần chạy này
    shared_active: bool  # trong số đó còn lần chạy đang hoạt động
    unavailable: Literal["no_data", "expired", "not_injected", "prometheus_error"] | None = None  # vì sao không có số liệu
    gap_s: float | None = None  # khoảng trống mẫu dài nhất lúc đang có lỗi, nếu quá 2 chu kỳ scrape: điểm có thể thấp hơn thực tế
    floor_reasons: list[str]  # khác rỗng: điểm được nâng lên tối thiểu mức cao, kèm lý do


class TimelineEvent(BaseModel):
    id: str
    at: datetime
    kind: str
    severity: Literal["critical", "warning", "info"]
    step_idx: int | None
    title: str
    detail: str | None


class FaultTimeline(BaseModel):
    now: datetime
    events: list[TimelineEvent]
    pending: list[dict[str, Any]]
    prometheus_available: bool


# ------------------------------------------------------------------ thống kê, báo cáo từng lần chạy (GĐ5 nâng cấp)
class StatSummary(BaseModel):
    runs: int  # số lần chạy đo hợp lệ
    n: int  # số lần có cảnh báo gốc = cỡ mẫu
    few: bool  # n < min_samples
    mean: float | None
    median: float | None
    p95: float | None
    min: float | None
    max: float | None
    q1: float | None
    q3: float | None
    stdev: float | None


class StatPoint(BaseModel):
    run_id: int
    at: datetime
    value: float


class StatReference(BaseModel):
    mean: float
    suite: str
    n: int


class CaseStat(StatSummary):
    case: str
    scenario: str
    host: str
    root_alert: str
    reference: StatReference | None  # số liệu GĐ3
    points: list[StatPoint]


class MatrixCell(StatSummary):
    host: str
    column: str
    scenario: str


class MatrixColumn(BaseModel):
    key: str
    label: str


class StatMatrix(BaseModel):
    hosts: list[str]
    columns: list[MatrixColumn]
    cells: list[MatrixCell]  # chỉ những ô có lần chạy


class FaultStats(BaseModel):
    min_samples: int
    total: int
    detected: int
    excluded: dict[str, int]  # explore, unfinished, invalid: khớp bộ lọc nhưng không tính
    cases: list[CaseStat]
    matrix: StatMatrix


class ReportImpact(FaultImpact):
    source: Literal["snapshot", "live", "none"]
    source_note: str


class ReportAlert(BaseModel):
    role: Literal["root", "expected", "extra", "unrelated"]
    alertname: str
    instance: str | None
    host: str | None
    delay_s: float
    step_idx: int | None


class Recommendation(BaseModel):
    rule: str  # mã luật sinh ra khuyến nghị
    condition: str  # điều kiện của luật
    general: bool  # luật chung, chỉ dùng khi chưa đủ 3 khuyến nghị
    title: str
    evidence: str
    advice: str


class ReportConclusion(BaseModel):
    verdict: Literal["detected", "not_detected", "invalid", "aborted", "failed"]
    text: str


class FaultRunReport(BaseModel):
    run: FaultRunDetail
    generated_at: datetime
    conclusion: ReportConclusion
    impact: ReportImpact
    abort_reason: str | None
    timeline: list[TimelineEvent]
    alerts: list[ReportAlert]
    recommendations: list[Recommendation]
    omitted_rules: list[str]
    reference: StatReference | None
    samples: int | None  # số lần đo hợp lệ của cùng trường hợp (explore: null)
