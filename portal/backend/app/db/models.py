"""Mô hình dữ liệu theo docs/02-thiet-ke/erd.md (11 bảng) và 4 bảng của kịch bản nhiều bước (fault_templates,
fault_run_steps, fault_host_locks, lab_lock).

Giá trị liệt kê (vai trò, trạng thái...) lưu dạng chuỗi kèm CHECK để migration đơn giản trên cả PostgreSQL và SQLite.
Các quy tắc nghiệp vụ quan trọng có ràng buộc CSDL làm lớp chặn cuối (service vẫn kiểm trước để trả lỗi rõ):
  BR-01  không đóng sự cố khi còn firing, trừ báo giả           -> ck_incidents_close_requires_not_firing
  BR-03  đợt cảnh báo định danh bằng (fingerprint, starts_at)   -> uq_alert_episodes_fingerprint_starts_at
  BR-04  báo giả phải có lý do                                  -> ck_incidents_false_positive_reason
  BR-06  mỗi VM tối đa một lần chạy kịch bản đang hoạt động     -> ux_fault_runs_active_host (unique có điều kiện)
         lần chạy nhiều máy khóa MỌI máy nó dùng                 -> fault_host_locks (khóa chính = tên máy)
  BR-08  mỗi (alertname, instance) tối đa một sự cố chưa đóng   -> ux_incidents_open_key (unique có điều kiện)
  BR-09  sự cố thử nghiệm = Incident.is_test: do kịch bản lỗi gây ra (fault_run_id) hoặc cảnh báo thử của tools/check_lab.py
  BR-11  đã xác nhận / đang xử lý thì có mốc xác nhận; đang xử lý thì có mốc bắt đầu -> ck_incidents_ack_at, _progress_at
  BR-12  chính sách SLA theo mức độ                              -> sla_policies, ck_sla_policies_limits
  BR-15  lịch bảo trì = silence của Alertmanager                 -> maintenance_windows
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    or_,
    text,
)
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, UTCDateTime

ROLES = ("admin", "operator")
SEVERITIES = ("critical", "warning", "info")
ALERT_STATUSES = ("firing", "resolved")
INCIDENT_STATUSES = ("open", "acknowledged", "in_progress", "closed")
INCIDENT_EVENT_TYPES = ("opened", "episode_firing", "episode_resolved", "acknowledged", "note", "false_positive", "closed",
                        "fault_run", "assigned", "in_progress")
SERVICE_KINDS = ("web", "app", "database", "other")
SCENARIOS = ("cpu", "memory", "disk", "service-stop", "latency", "errors")
FAULT_RUN_STATUSES = ("pending", "running", "recovering", "completed", "failed", "cancelled")
FAULT_RUN_ACTIVE = ("pending", "running", "recovering")
FAULT_RUN_MODES = ("measure", "explore")
FAULT_STEP_STATUSES = ("pending", "running", "recovering", "done", "failed", "cancelled")
FAULT_STEP_ACTIVE = ("pending", "running", "recovering")
MATCH_ROLES = ("root", "expected", "extra", "unrelated")
LAB_TEST_ALERT = "LabTestAlert"  # cảnh báo thử do `tools/check_lab.py --test-alert` gửi (BR-09)


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint(_in("role", ROLES), name="role"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True)
    password_hash: Mapped[str] = mapped_column(String(128))
    role: Mapped[str] = mapped_column(String(16))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime)
    last_login_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Host(Base):
    __tablename__ = "hosts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(32), unique=True)
    address: Mapped[str | None] = mapped_column(String(64))
    prom_instance: Mapped[str] = mapped_column(String(128))
    grafana_dashboard_uid: Mapped[str | None] = mapped_column(String(64))
    description: Mapped[str | None] = mapped_column(Text)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)

    services: Mapped[list[Service]] = relationship(back_populates="host", cascade="all, delete-orphan",
                                                   order_by="Service.name")


class Service(Base):
    __tablename__ = "services"
    __table_args__ = (
        UniqueConstraint("host_id", "name"),
        CheckConstraint(_in("kind", SERVICE_KINDS), name="kind"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    host_id: Mapped[int] = mapped_column(ForeignKey("hosts.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(32))
    kind: Mapped[str] = mapped_column(String(16))
    prom_labels: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    probe_instance: Mapped[str | None] = mapped_column(String(128))
    grafana_dashboard_uid: Mapped[str | None] = mapped_column(String(64))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)

    host: Mapped[Host] = relationship(back_populates="services")


class WebhookReceipt(Base):
    __tablename__ = "webhook_receipts"
    __table_args__ = (CheckConstraint(_in("status", ALERT_STATUSES), name="status"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    received_at: Mapped[datetime] = mapped_column(UTCDateTime)
    payload_sha256: Mapped[str] = mapped_column(String(64), unique=True)
    group_key: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16))
    alert_count: Mapped[int] = mapped_column(Integer)
    payload: Mapped[dict[str, Any]] = mapped_column(JSON)


class AlertEpisode(Base):
    __tablename__ = "alert_episodes"
    __table_args__ = (
        UniqueConstraint("fingerprint", "starts_at"),
        CheckConstraint(_in("status", ALERT_STATUSES), name="status"),
        Index("ix_alert_episodes_host_received", "host", "first_received_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    starts_at: Mapped[datetime] = mapped_column(UTCDateTime)
    ends_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    status: Mapped[str] = mapped_column(String(16))
    alertname: Mapped[str] = mapped_column(String(128))
    instance: Mapped[str] = mapped_column(String(256), default="")
    host: Mapped[str | None] = mapped_column(String(64))
    service: Mapped[str | None] = mapped_column(String(64))
    severity: Mapped[str] = mapped_column(String(16), default="warning")
    labels: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    annotations: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    first_received_at: Mapped[datetime] = mapped_column(UTCDateTime)
    resolved_received_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    last_received_at: Mapped[datetime] = mapped_column(UTCDateTime)
    incident_id: Mapped[int | None] = mapped_column(ForeignKey("incidents.id"))
    last_receipt_id: Mapped[int | None] = mapped_column(ForeignKey("webhook_receipts.id"))

    incident: Mapped[Incident | None] = relationship(back_populates="episodes")


class Incident(Base):
    __tablename__ = "incidents"
    __table_args__ = (
        CheckConstraint(_in("status", INCIDENT_STATUSES), name="status"),
        CheckConstraint(_in("severity", SEVERITIES), name="severity"),
        CheckConstraint("status <> 'closed' OR firing = false OR is_false_positive = true",
                        name="close_requires_not_firing"),
        CheckConstraint("is_false_positive = false OR length(false_positive_reason) > 0",
                        name="false_positive_reason"),
        Index("ux_incidents_open_key", "alertname", "instance", unique=True,
              sqlite_where=text("status <> 'closed'"), postgresql_where=text("status <> 'closed'")),
        Index("ix_incidents_status_opened", "status", "opened_at"),
        CheckConstraint("status NOT IN ('acknowledged', 'in_progress') OR acknowledged_at IS NOT NULL", name="ack_at"),
        CheckConstraint("status <> 'in_progress' OR in_progress_at IS NOT NULL", name="progress_at"),
        Index("ix_incidents_assignee_status", "assignee_id", "status"),
        Index("ix_incidents_host_opened", "host", "opened_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    alertname: Mapped[str] = mapped_column(String(128))
    instance: Mapped[str] = mapped_column(String(256), default="")
    host: Mapped[str | None] = mapped_column(String(64))
    service: Mapped[str | None] = mapped_column(String(64))
    severity: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16), default="open")
    firing: Mapped[bool] = mapped_column(Boolean, default=True)
    is_false_positive: Mapped[bool] = mapped_column(Boolean, default=False)
    false_positive_reason: Mapped[str | None] = mapped_column(Text)
    conclusion: Mapped[str | None] = mapped_column(Text)
    opened_at: Mapped[datetime] = mapped_column(UTCDateTime)
    acknowledged_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    acknowledged_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    closed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    closed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    in_progress_at: Mapped[datetime | None] = mapped_column(UTCDateTime)  # BR-11
    in_progress_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    assignee_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))  # BR-10
    assigned_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    ack_due_at: Mapped[datetime | None] = mapped_column(UTCDateTime)  # BR-12, tính lúc mở
    resolve_due_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    resolved_at: Mapped[datetime | None] = mapped_column(UTCDateTime)  # lúc đợt cuối hết firing (vạch biểu đồ)
    # BR-09: lần chạy kịch bản lỗi đầu tiên có cảnh báo (root/expected/extra) rơi vào sự cố này -> sự cố thử nghiệm
    fault_run_id: Mapped[int | None] = mapped_column(ForeignKey("fault_runs.id"), index=True)

    @hybrid_property
    def is_test(self) -> bool:
        return self.fault_run_id is not None or self.alertname == LAB_TEST_ALERT

    @is_test.inplace.expression
    @classmethod
    def _is_test_sql(cls):
        return or_(cls.fault_run_id.is_not(None), cls.alertname == LAB_TEST_ALERT)

    episodes: Mapped[list[AlertEpisode]] = relationship(back_populates="incident", order_by="AlertEpisode.starts_at")
    events: Mapped[list[IncidentEvent]] = relationship(back_populates="incident", order_by="IncidentEvent.id",
                                                       cascade="all, delete-orphan")


class IncidentEvent(Base):
    __tablename__ = "incident_events"
    __table_args__ = (CheckConstraint(_in("type", INCIDENT_EVENT_TYPES), name="type"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    incident_id: Mapped[int] = mapped_column(ForeignKey("incidents.id", ondelete="CASCADE"), index=True)
    at: Mapped[datetime] = mapped_column(UTCDateTime)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    type: Mapped[str] = mapped_column(String(32))
    content: Mapped[str | None] = mapped_column(Text)
    data: Mapped[dict[str, Any] | None] = mapped_column(JSON)

    incident: Mapped[Incident] = relationship(back_populates="events")


class SlaPolicy(Base):
    """BR-12: hạn xác nhận / khắc phục theo mức độ. Đổi chỉ áp dụng cho sự cố mở sau đó."""
    __tablename__ = "sla_policies"
    __table_args__ = (
        CheckConstraint(_in("severity", SEVERITIES), name="severity"),
        CheckConstraint("ack_minutes BETWEEN 1 AND 10080 AND resolve_minutes BETWEEN ack_minutes AND 43200 "
                        "AND warn_percent BETWEEN 50 AND 95", name="limits"),
    )

    severity: Mapped[str] = mapped_column(String(16), primary_key=True)
    ack_minutes: Mapped[int] = mapped_column(Integer)
    resolve_minutes: Mapped[int] = mapped_column(Integer)
    warn_percent: Mapped[int] = mapped_column(Integer, default=80)
    updated_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))


class Runbook(Base):
    __tablename__ = "runbooks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    alertname: Mapped[str] = mapped_column(String(128), unique=True)
    title: Mapped[str] = mapped_column(String(256))
    severity: Mapped[str | None] = mapped_column(String(16))
    category: Mapped[str | None] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), default="draft")
    body_md: Mapped[str] = mapped_column(Text)
    source_path: Mapped[str] = mapped_column(String(256))
    source_sha256: Mapped[str] = mapped_column(String(64))
    loaded_at: Mapped[datetime] = mapped_column(UTCDateTime)


class MaintenanceWindow(Base):
    """Lịch bảo trì = một silence trong Alertmanager (BR-15). Trạng thái tính theo giờ hiện tại, không lưu."""
    __tablename__ = "maintenance_windows"
    __table_args__ = (CheckConstraint("ends_at > starts_at", name="span"),
                      Index("ix_maintenance_windows_host_ends", "host_id", "ends_at"))

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    host_id: Mapped[int] = mapped_column(ForeignKey("hosts.id"))
    service_id: Mapped[int | None] = mapped_column(ForeignKey("services.id"))  # rỗng = cả máy
    matchers: Mapped[list[dict[str, str]]] = mapped_column(JSON)
    starts_at: Mapped[datetime] = mapped_column(UTCDateTime)
    ends_at: Mapped[datetime] = mapped_column(UTCDateTime)
    reason: Mapped[str] = mapped_column(Text)
    silence_id: Mapped[str] = mapped_column(String(64), unique=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime)
    cancelled_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    cancelled_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    reconciled_at: Mapped[datetime | None] = mapped_column(UTCDateTime)  # đã đối soát sau khi kết thúc

    host: Mapped[Host] = relationship()
    service: Mapped[Service | None] = relationship()


class FaultRun(Base):
    __tablename__ = "fault_runs"
    __table_args__ = (
        CheckConstraint(_in("scenario", SCENARIOS), name="scenario"),
        CheckConstraint(_in("status", FAULT_RUN_STATUSES), name="status"),
        CheckConstraint(_in("mode", FAULT_RUN_MODES), name="mode"),
        Index("ux_fault_runs_active_host", "target_host", unique=True,
              sqlite_where=text(f"status IN {FAULT_RUN_ACTIVE}"), postgresql_where=text(f"status IN {FAULT_RUN_ACTIVE}")),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    scenario: Mapped[str] = mapped_column(String(32))
    target_host: Mapped[str] = mapped_column(String(64))
    params: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    hold_s: Mapped[int] = mapped_column(Integer)
    stop_on_alert: Mapped[bool] = mapped_column(Boolean, default=True)
    linger_s: Mapped[int] = mapped_column(Integer, default=30)
    root_alert: Mapped[str] = mapped_column(String(128))
    expected_alerts: Mapped[list[str]] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(16), default="pending")
    valid: Mapped[bool] = mapped_column(Boolean, default=True)
    invalid_reasons: Mapped[list[str]] = mapped_column(JSON, default=list)
    note: Mapped[str | None] = mapped_column(Text)
    requested_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    requested_at: Mapped[datetime] = mapped_column(UTCDateTime)
    injected_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    injected_at_vm: Mapped[datetime | None] = mapped_column(UTCDateTime)
    vm_clock_offset_s: Mapped[float | None] = mapped_column(Float)
    eval_lag_s: Mapped[float | None] = mapped_column(Float)
    recovered_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    stop_reason: Mapped[str | None] = mapped_column(String(64))
    error: Mapped[str | None] = mapped_column(Text)
    first_detection_s: Mapped[float | None] = mapped_column(Float)
    root_detection_s: Mapped[float | None] = mapped_column(Float)
    root_resolved_s: Mapped[float | None] = mapped_column(Float)
    config: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    # Kịch bản nhiều bước (GĐ1 nâng cấp): measure = 1 bước, tính vào thống kê thời gian phát hiện; explore = nhiều bước/máy,
    # không tính. Các cột phía trên của lần chạy explore mô tả bước đầu tiên (để API/giao diện cũ vẫn đọc được).
    mode: Mapped[str] = mapped_column(String(16), default="measure", server_default="measure")
    template_id: Mapped[int | None] = mapped_column(ForeignKey("fault_templates.id", ondelete="SET NULL"))
    template_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    abort_reason: Mapped[str | None] = mapped_column(Text)
    max_total_s: Mapped[int | None] = mapped_column(Integer)
    # Tự hủy (GĐ4 nâng cấp): abort_at + abort_code khác rỗng khi đang đếm ngược hoặc đã hủy (khi đó stop_reason = abort_code);
    # abort_reason là lý do bằng lời; abort_score: ngưỡng điểm ảnh hưởng của lần chạy explore (NULL: không hủy theo điểm)
    abort_code: Mapped[str | None] = mapped_column(String(32))
    abort_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    abort_score: Mapped[int | None] = mapped_column(Integer)
    # Số liệu ảnh hưởng chốt sau khi lần chạy kết thúc (GĐ5 nâng cấp): Prometheus chỉ giữ PROM_RETENTION ngày
    impact_snapshot: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True))

    alerts: Mapped[list[FaultRunAlert]] = relationship(back_populates="fault_run", cascade="all, delete-orphan")
    steps: Mapped[list[FaultRunStep]] = relationship(back_populates="fault_run", cascade="all, delete-orphan",
                                                     order_by="FaultRunStep.idx")


class FaultTemplate(Base):
    """Mẫu kịch bản: danh sách bước, mỗi bước là một lỗi cơ bản của obslab-fault. Mẫu dựng sẵn có builtin_key."""
    __tablename__ = "fault_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    builtin_key: Mapped[str | None] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(128))
    description: Mapped[str | None] = mapped_column(Text)
    tags: Mapped[list[str]] = mapped_column(JSON, default=list)
    steps: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    is_builtin: Mapped[bool] = mapped_column(Boolean, default=False)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(UTCDateTime)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime)


class FaultRunStep(Base):
    """Một bước của lần chạy: gây một lỗi cơ bản trên một máy, bắt đầu sau start_after_s kể từ lúc tạo lần chạy."""
    __tablename__ = "fault_run_steps"
    __table_args__ = (
        UniqueConstraint("fault_run_id", "idx"),
        CheckConstraint(_in("scenario", SCENARIOS), name="scenario"),
        CheckConstraint(_in("status", FAULT_STEP_STATUSES), name="status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    fault_run_id: Mapped[int] = mapped_column(ForeignKey("fault_runs.id", ondelete="CASCADE"), index=True)
    idx: Mapped[int] = mapped_column(Integer)
    scenario: Mapped[str] = mapped_column(String(32))
    host: Mapped[str] = mapped_column(String(64))
    params: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    start_after_s: Mapped[int] = mapped_column(Integer, default=0)
    hold_s: Mapped[int] = mapped_column(Integer)
    root_alert: Mapped[str] = mapped_column(String(128))
    expected_alerts: Mapped[list[str]] = mapped_column(JSON, default=list)
    match_labels: Mapped[dict[str, str]] = mapped_column(JSON, default=dict)
    vm_duration_s: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="pending")
    vm_clock_offset_s: Mapped[float | None] = mapped_column(Float)
    injected_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    injected_at_vm: Mapped[datetime | None] = mapped_column(UTCDateTime)
    recovered_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    stop_reason: Mapped[str | None] = mapped_column(String(64))
    error: Mapped[str | None] = mapped_column(Text)
    first_detection_s: Mapped[float | None] = mapped_column(Float)
    root_detection_s: Mapped[float | None] = mapped_column(Float)
    root_resolved_s: Mapped[float | None] = mapped_column(Float)

    fault_run: Mapped[FaultRun] = relationship(back_populates="steps")


class FaultHostLock(Base):
    """Khóa máy cho lần chạy đang hoạt động (BR-06 mở rộng cho lần chạy nhiều máy): khóa chính là tên máy nên hai lần
    chạy không thể cùng giữ một máy, kể cả khi hai admin bấm cùng lúc."""
    __tablename__ = "fault_host_locks"

    host: Mapped[str] = mapped_column(String(64), primary_key=True)
    fault_run_id: Mapped[int] = mapped_column(ForeignKey("fault_runs.id", ondelete="CASCADE"))
    locked_at: Mapped[datetime] = mapped_column(UTCDateTime)


class LabLock(Base):
    """Khóa lab khi đang đo baseline: có dòng (id = 1) thì mọi lần chạy mới bị từ chối. Không ảnh hưởng lần đang chạy."""
    __tablename__ = "lab_lock"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    reason: Mapped[str] = mapped_column(Text)
    locked_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    locked_at: Mapped[datetime] = mapped_column(UTCDateTime)


class FaultRunAlert(Base):
    __tablename__ = "fault_run_alerts"
    __table_args__ = (
        UniqueConstraint("fault_run_id", "alert_episode_id"),
        CheckConstraint(_in("role", MATCH_ROLES), name="role"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    fault_run_id: Mapped[int] = mapped_column(ForeignKey("fault_runs.id", ondelete="CASCADE"))
    alert_episode_id: Mapped[int] = mapped_column(ForeignKey("alert_episodes.id"))
    role: Mapped[str] = mapped_column(String(16))
    delay_s: Mapped[float] = mapped_column(Float)  # tính từ lúc gây lỗi của bước khớp (unrelated: của bước đầu tiên)
    step_id: Mapped[int | None] = mapped_column(ForeignKey("fault_run_steps.id", ondelete="SET NULL"))

    fault_run: Mapped[FaultRun] = relationship(back_populates="alerts")
    episode: Mapped[AlertEpisode] = relationship()


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(32))
    object_type: Mapped[str | None] = mapped_column(String(32))
    object_id: Mapped[str | None] = mapped_column(String(64))
    detail: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    client_ip: Mapped[str | None] = mapped_column(String(64))
