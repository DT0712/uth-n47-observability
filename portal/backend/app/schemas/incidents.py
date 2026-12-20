"""Schema webhook Alertmanager, sự cố, đợt cảnh báo (openapi: AlertmanagerWebhook, Incident*, AlertEpisode)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Severity = Literal["critical", "warning", "info"]
IncidentStatus = Literal["open", "acknowledged", "in_progress", "closed"]


# ------------------------------------------------------------------ webhook (định dạng v4 của Alertmanager 0.27)
class AMAlert(BaseModel):
    model_config = ConfigDict(extra="ignore")
    status: Literal["firing", "resolved"]
    labels: dict[str, str]
    annotations: dict[str, str] = {}
    startsAt: str = Field(min_length=10, max_length=64)  # chuỗi: Alertmanager gửi tới nano giây
    endsAt: str | None = None  # "0001-01-01T00:00:00Z" khi chưa kết thúc
    generatorURL: str | None = None
    fingerprint: str = Field(min_length=1, max_length=64)


class AlertmanagerWebhook(BaseModel):
    model_config = ConfigDict(extra="ignore")
    version: Literal["4"]
    groupKey: str | None = None
    status: Literal["firing", "resolved"]
    receiver: str | None = None
    alerts: list[AMAlert] = Field(max_length=1000)


class WebhookResult(BaseModel):
    receipt_id: int | None
    duplicate: bool
    episodes_created: int = 0
    episodes_updated: int = 0
    incidents_created: int = 0
    errors: int = 0


# ------------------------------------------------------------------ đợt cảnh báo, sự cố
class AlertEpisode(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    fingerprint: str
    alertname: str
    instance: str
    host: str | None
    service: str | None
    severity: str
    status: Literal["firing", "resolved"]
    starts_at: datetime
    ends_at: datetime | None
    first_received_at: datetime
    resolved_received_at: datetime | None
    labels: dict[str, str]
    annotations: dict[str, str]
    incident_id: int | None


class IncidentEvent(BaseModel):
    id: int
    at: datetime
    user: str | None
    type: str
    content: str | None
    data: dict | None = None  # fault_run: {fault_run_id, case, scenario, target_host, injected_at, role, episode_id}


class RunbookRef(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    alertname: str
    title: str
    severity: str | None
    category: str | None
    status: str
    loaded_at: datetime


class SlaState(BaseModel):
    due_at: datetime
    state: Literal["ok", "at_risk", "breached", "met"]
    remaining_s: float | None


class SlaPair(BaseModel):
    ack: SlaState | None
    resolve: SlaState | None


class UserRef(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    is_active: bool


class IncidentSummary(BaseModel):
    id: int
    alertname: str
    instance: str
    host: str | None
    service: str | None
    severity: str
    status: IncidentStatus
    firing: bool
    is_false_positive: bool
    fault_run_id: int | None  # lần chạy kịch bản lỗi gây ra sự cố
    is_test: bool  # sự cố thử nghiệm (BR-09): do kịch bản lỗi hoặc cảnh báo thử của check_lab
    episode_count: int
    summary: str | None
    firing_since: datetime | None = None  # rỗng khi không còn firing
    last_fired_at: datetime | None = None  # lần cuối biết cảnh báo còn firing
    opened_at: datetime
    acknowledged_at: datetime | None
    in_progress_at: datetime | None = None
    closed_at: datetime | None
    assignee: UserRef | None = None  # BR-10
    tta_s: float | None = None  # BR-12
    ttr_s: float | None = None
    sla: SlaPair | None = None


class IncidentCounts(BaseModel):
    """Số sự cố chưa đóng."""
    total: int = 0
    critical: int = 0
    warning: int = 0
    firing: int = 0
    unassigned: int = 0
    mine: int = 0
    sla_breached: int = 0
    sla_attention: int = 0  # sắp quá hạn hoặc đã quá SLA


class IncidentOverview(BaseModel):
    real: IncidentCounts
    test: IncidentCounts  # sự cố thử nghiệm (BR-09), không cộng vào KPI


class RelatedIncident(IncidentSummary):
    offset_s: float  # opened_at của sự cố liên quan − opened_at của sự cố này (BR-13)


class IncidentDetail(IncidentSummary):
    acknowledged_by: str | None
    in_progress_by: str | None = None
    closed_by: str | None
    assigned_at: datetime | None = None
    resolved_at: datetime | None = None
    related: list[RelatedIncident] = []
    false_positive_reason: str | None
    conclusion: str | None
    can_close: bool
    episodes: list[AlertEpisode]
    events: list[IncidentEvent]
    runbook: RunbookRef | None
    grafana_url: str | None


class FalsePositiveGroup(BaseModel):
    alertname: str
    total: int  # sự cố thật (không tính thử nghiệm)
    false_positive: int
    rate: float | None


class FalsePositiveReport(BaseModel):
    """Tỉ lệ báo giả theo sự cố mở trong khoảng [from, to); sự cố thử nghiệm bị loại (BR-09)."""
    from_: datetime | None = Field(serialization_alias="from")
    to: datetime | None
    incidents: int  # mọi sự cố trong khoảng
    test_excluded: int
    total: int  # = incidents - test_excluded
    false_positive: int
    rate: float | None  # false_positive / total; rỗng khi total = 0
    by_alertname: list[FalsePositiveGroup]


# ------------------------------------------------------------------ thao tác
class NoteIn(BaseModel):
    content: str = Field(min_length=1, max_length=5000)


class FalsePositiveIn(BaseModel):
    reason: str = Field(min_length=5, max_length=2000)


class CloseIn(BaseModel):
    conclusion: str = Field(min_length=5, max_length=5000)


class BulkIn(BaseModel):
    """Thao tác hàng loạt (BR-14)."""
    action: Literal["acknowledge", "close", "assign", "false_positive"]
    ids: list[int] = Field(min_length=1, max_length=100)
    conclusion: str | None = Field(None, min_length=5, max_length=5000)
    user_id: int | None = None  # assign: bắt buộc có trường; null = bỏ giao
    reason: str | None = Field(None, min_length=5, max_length=2000)

    @model_validator(mode="after")
    def _check(self) -> BulkIn:
        if len(set(self.ids)) != len(self.ids):
            raise ValueError("ids không được trùng")
        if self.action == "close" and not (self.conclusion and len(self.conclusion.strip()) >= 5):
            raise ValueError("Đóng sự cố cần kết luận (ít nhất 5 ký tự)")
        if self.action == "false_positive" and not (self.reason and len(self.reason.strip()) >= 5):
            raise ValueError("Đánh dấu báo giả cần lý do (ít nhất 5 ký tự)")
        if self.action == "assign" and "user_id" not in self.model_fields_set:
            raise ValueError("Giao việc cần user_id (null để bỏ giao)")
        return self


class BulkItem(BaseModel):
    id: int
    outcome: Literal["ok", "skipped", "failed"]
    code: str | None = None
    message: str | None = None


class BulkResult(BaseModel):
    action: str
    succeeded: int
    skipped: int
    failed: int
    results: list[BulkItem]


class AssignIn(BaseModel):
    user_id: int | None  # bắt buộc có trường; null = bỏ giao
    note: str | None = Field(None, max_length=500)


# ------------------------------------------------------------------ chính sách SLA (BR-12)
class SlaPolicyIn(BaseModel):
    ack_minutes: int = Field(ge=1, le=10080)
    resolve_minutes: int = Field(ge=1, le=43200)
    warn_percent: int = Field(80, ge=50, le=95)


class SlaPolicyOut(SlaPolicyIn):
    severity: Severity
    updated_at: datetime | None
    updated_by: str | None
