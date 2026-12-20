"""/api/incidents, /api/alerts, /api/webhooks/alertmanager, /api/reports/false-positives (UC05–UC09, UC12; FR-P08–FR-P10)."""

from __future__ import annotations

import hmac
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Body, Depends, Query, Request, Response
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import bearer_token, get_db, require_admin, require_operator
from app.core.errors import ApiError, not_found, validation_message
from app.db import models as m
from app.schemas.common import Page, PageParams
from app.schemas.incidents import (
    AlertEpisode,
    AssignIn,
    BulkIn,
    BulkResult,
    CloseIn,
    FalsePositiveIn,
    FalsePositiveReport,
    IncidentDetail,
    IncidentEvent,
    IncidentOverview,
    IncidentSummary,
    RelatedIncident,
    NoteIn,
    RunbookRef,
    SlaPolicyIn,
    SlaPolicyOut,
    WebhookResult,
)
from app.services import alert_ingest, audit, incident_context, incident_export, incident_stats, sla
from app.services import incidents as svc
from app.services.inventory import grafana_url

incidents = APIRouter(prefix="/api/incidents", tags=["incidents"])
alerts = APIRouter(prefix="/api/alerts", tags=["incidents"])
webhooks = APIRouter(prefix="/api/webhooks", tags=["webhooks"])
report = APIRouter(prefix="/api/reports", tags=["incidents"])
sla_router = APIRouter(prefix="/api/sla-policies", tags=["sla"])

STATUSES = set(m.INCIDENT_STATUSES)
# Hạn gần nhất chưa xong: chưa xác nhận -> hạn xác nhận, ngược lại hạn khắc phục; sự cố đã đóng xuống cuối
DUE_ORDER = (m.Incident.closed_at.is_not(None), svc.ACTIVE_DUE, m.Incident.id)
EVENT_DATA_TYPES = {"fault_run", "assigned", "acknowledged", "closed", "episode_firing", "episode_resolved", "false_positive"}


# ------------------------------------------------------------------ webhook
def require_webhook_token(request: Request) -> None:
    """Token chia sẻ với Alertmanager (NFR-05), so sánh hằng thời gian. Chạy trước khi xét payload."""
    token = bearer_token(request) or ""
    if not hmac.compare_digest(token.encode(), request.app.state.settings.webhook_token.encode()):
        raise ApiError(401, "invalid_webhook_token", "Token webhook không hợp lệ", headers={"WWW-Authenticate": "Bearer"})


@webhooks.post("/alertmanager", response_model=WebhookResult, dependencies=[Depends(require_webhook_token)])
def alertmanager_webhook(request: Request, payload: dict[str, Any] = Body(...),
                         db: Session = Depends(get_db)) -> WebhookResult:
    try:
        result = alert_ingest.ingest(db, payload, request.app.state.clock, request.app.state.alert_hooks)
    except ValidationError as e:
        details = [{"field": ".".join(str(p) for p in err["loc"]), "message": validation_message(err), "type": err["type"]}
                   for err in e.errors()]
        raise ApiError(422, "validation_error", "Payload không đúng định dạng webhook Alertmanager v4", details) from None
    return WebhookResult(**{k: getattr(result, k) for k in WebhookResult.model_fields})


# ------------------------------------------------------------------ chuyển đổi ra schema
def _usernames(db: Session, ids: set[int | None]) -> dict[int, str]:
    ids = {i for i in ids if i}
    return dict(db.execute(select(m.User.id, m.User.username).where(m.User.id.in_(ids))).all()) if ids else {}


def _event_data(e: m.IncidentEvent) -> dict | None:
    """Dữ liệu kèm theo trả cho giao diện; episode_id của đợt firing/resolved thường là nội bộ."""
    if e.type not in EVENT_DATA_TYPES or not e.data:
        return None
    if e.type in ("episode_firing", "episode_resolved"):
        if not (e.data.get("reconciled") or e.data.get("reopened")):
            return None
        return {k: e.data[k] for k in ("reconciled", "reopened", "maintenance_id", "episode_id", "starts_at", "ends_at")
                if k in e.data}
    return e.data


def _detail(db: Session, request: Request, inc: m.Incident) -> IncidentDetail:
    db.refresh(inc)
    now = request.app.state.clock.now()
    summary = svc.summaries(db, [inc], now)[0]
    rel = incident_context.related(db, inc)
    rel_summaries = svc.summaries(db, [r for r, _ in rel], now)
    names = _usernames(db, {inc.acknowledged_by, inc.closed_by, inc.in_progress_by} | {e.user_id for e in inc.events})
    runbook = db.scalar(select(m.Runbook).where(m.Runbook.alertname == inc.alertname))
    host = db.scalar(select(m.Host).where(m.Host.name == inc.host)) if inc.host else None
    return IncidentDetail(
        **summary.model_dump(), acknowledged_by=names.get(inc.acknowledged_by), closed_by=names.get(inc.closed_by),
        in_progress_by=names.get(inc.in_progress_by), assigned_at=inc.assigned_at, resolved_at=inc.resolved_at,
        related=[RelatedIncident(**s.model_dump(), offset_s=off) for s, (_, off) in zip(rel_summaries, rel)],
        false_positive_reason=inc.false_positive_reason, conclusion=inc.conclusion, can_close=svc.can_close(inc),
        episodes=[AlertEpisode.model_validate(e) for e in inc.episodes],
        events=[IncidentEvent(id=e.id, at=e.at, user=names.get(e.user_id), type=e.type, content=e.content,
                              data=_event_data(e))
                for e in inc.events],
        runbook=RunbookRef.model_validate(runbook, from_attributes=True) if runbook else None,
        grafana_url=_incident_grafana_url(db, request, inc, host),
    )


GRAFANA_MARGIN = timedelta(minutes=15)


def _incident_grafana_url(db: Session, request: Request, inc: m.Incident, host: m.Host | None) -> str | None:
    """Dashboard của dịch vụ (nếu sự cố gắn dịch vụ có dashboard riêng), không thì của máy; khoảng thời gian quanh sự cố:
    từ lúc mở − 15 phút tới lúc đóng + 15 phút (chưa đóng: tới hiện tại)."""
    if host is None:
        return None
    service = next((s for s in host.services if s.name == inc.service and s.grafana_dashboard_uid), None)         if inc.service else None
    uid = service.grafana_dashboard_uid if service else host.grafana_dashboard_uid
    end = inc.closed_at + GRAFANA_MARGIN if inc.closed_at else None
    return grafana_url(request.app.state.settings.grafana_public_url, uid, host.prom_instance,
                       service.name if service else None, start=inc.opened_at - GRAFANA_MARGIN, end=end)


# ------------------------------------------------------------------ sự cố
@dataclass
class IncidentFilter:
    """Bộ lọc dùng chung cho danh sách và xuất CSV (openapi: GET /api/incidents)."""
    status: str | None = None
    firing: bool | None = None
    severity: str | None = None
    host: str | None = None
    service: str | None = None
    alertname: str | None = None
    false_positive: bool | None = None
    test: bool | None = None
    from_: datetime | None = None
    to: datetime | None = None
    assignee: str | None = None
    sla: str | None = None
    sort: str = "-opened_at"

    def statement(self, db: Session, user: m.User, now: datetime):
        stmt = select(m.Incident)
        if self.status:
            wanted = {s.strip() for s in self.status.split(",") if s.strip()}
            if not wanted <= STATUSES:
                raise ApiError(422, "validation_error", "Dữ liệu không hợp lệ",
                               [{"field": "status", "message": f"Chỉ nhận {sorted(STATUSES)}", "type": "enum"}])
            stmt = stmt.where(m.Incident.status.in_(wanted))
        for column, value in ((m.Incident.firing, self.firing), (m.Incident.severity, self.severity),
                              (m.Incident.host, self.host), (m.Incident.service, self.service),
                              (m.Incident.alertname, self.alertname), (m.Incident.is_false_positive, self.false_positive)):
            if value is not None:
                stmt = stmt.where(column == value)
        if self.test is not None:
            stmt = stmt.where(m.Incident.is_test if self.test else ~m.Incident.is_test)
        if self.from_:
            stmt = stmt.where(m.Incident.opened_at >= self.from_)
        if self.to:
            stmt = stmt.where(m.Incident.opened_at < self.to)
        if self.assignee == "me":
            stmt = stmt.where(m.Incident.assignee_id == user.id)
        elif self.assignee == "none":
            stmt = stmt.where(m.Incident.assignee_id.is_(None))
        elif self.assignee:
            stmt = stmt.where(m.Incident.assignee_id == int(self.assignee))
        if self.sla:
            stmt = stmt.where(m.Incident.id.in_(self._sla_ids(db, stmt, now)))
        order = {"opened_at": (m.Incident.opened_at, m.Incident.id),
                 "-opened_at": (m.Incident.opened_at.desc(), m.Incident.id.desc()),
                 "severity": (svc.SEVERITY_ORDER, m.Incident.opened_at.desc()), "due": DUE_ORDER,
                 "priority": svc.priority_order(now)}[self.sort]
        return stmt.order_by(*order)

    def _sla_ids(self, db: Session, stmt, now: datetime) -> list[int]:
        """Trạng thái SLA tính khi đọc (BR-12) nên lọc bằng Python trên tập đã lọc các điều kiện khác. at_risk và
        attention chỉ xét sự cố chưa đóng (tập nhỏ); breached xét cả sự cố đã đóng muộn."""
        if self.sla != "breached":
            stmt = stmt.where(m.Incident.status != "closed")
        pols, ids = sla.policies(db), []
        for inc in db.scalars(stmt):
            at_risk, breached = sla.attention(sla.incident_sla(inc, pols, now), inc.status == "closed")
            if (self.sla == "at_risk" and at_risk and not breached) or (self.sla == "breached" and breached) \
                    or (self.sla == "attention" and (at_risk or breached)):
                ids.append(inc.id)
        return ids


def incident_filter(
    status: str | None = Query(None, description="Nhiều giá trị: open,acknowledged,in_progress"),
    firing: bool | None = None, severity: str | None = None, host: str | None = None, service: str | None = None,
    alertname: str | None = None,
    false_positive: bool | None = None,
    test: bool | None = Query(None, description="true: chỉ sự cố thử nghiệm; false: ẩn sự cố thử nghiệm (BR-09)"),
    from_: datetime | None = Query(None, alias="from"), to: datetime | None = None,
    assignee: str | None = Query(None, pattern=r"^(me|none|[0-9]+)$", description="me | none | id người dùng"),
    sla_: str | None = Query(None, alias="sla", pattern="^(at_risk|breached|attention)$"),
    sort: str = Query("-opened_at", pattern="^(opened_at|-opened_at|severity|due|priority)$"),
) -> IncidentFilter:
    return IncidentFilter(status, firing, severity, host, service, alertname, false_positive, test, from_, to,
                          assignee, sla_, sort)


@incidents.get("", response_model=Page[IncidentSummary])
def list_incidents(request: Request, f: IncidentFilter = Depends(incident_filter), p: PageParams = Depends(),
                   user: m.User = Depends(require_operator), db: Session = Depends(get_db)) -> dict:
    request.app.state.maintenance.reconcile_due(db)  # BR-15
    now = request.app.state.clock.now()
    rows, total = p.apply(db, f.statement(db, user, now))
    return {"items": svc.summaries(db, rows, now), "total": total, "page": p.page, "page_size": p.page_size}


@incidents.get("/summary", response_model=IncidentOverview)
def incident_counts(request: Request, user: m.User = Depends(require_operator), db: Session = Depends(get_db)) -> dict:
    """Số liệu hàng KPI và tab nhanh của trang Sự cố."""
    return svc.counts(db, user, request.app.state.clock.now())


# /summary, /export và /bulk khai báo trước /{incident_id} để không bị hiểu là id
@incidents.get("/export", response_class=Response)
def export_incidents(request: Request, f: IncidentFilter = Depends(incident_filter),
                     user: m.User = Depends(require_operator), db: Session = Depends(get_db)) -> Response:
    """CSV theo bộ lọc của danh sách (UC24, FR-P26)."""
    now = request.app.state.clock.now()
    body = incident_export.to_csv(db, f.statement(db, user, now), now)
    return Response(body.encode("utf-8"), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="su-co-{now:%Y%m%dT%H%M%SZ}.csv"'})


@incidents.post("/bulk", response_model=BulkResult)
def bulk(body: BulkIn, request: Request, user: m.User = Depends(require_operator),
         db: Session = Depends(get_db)) -> BulkResult:
    """Xác nhận / giao / đánh dấu báo giả / đóng nhiều sự cố (UC23, BR-14). Luôn 200 kèm kết quả từng sự cố."""
    results = svc.bulk(db, request, user, body)
    n = {o: sum(1 for r in results if r.outcome == o) for o in ("ok", "skipped", "failed")}
    return BulkResult(action=body.action, succeeded=n["ok"], skipped=n["skipped"], failed=n["failed"], results=results)


@incidents.get("/{incident_id}", response_model=IncidentDetail)
def get_incident(incident_id: int, request: Request, _: m.User = Depends(require_operator),
                 db: Session = Depends(get_db)) -> IncidentDetail:
    request.app.state.maintenance.reconcile_due(db)
    inc = db.get(m.Incident, incident_id)
    if inc is None:
        raise not_found("sự cố")
    return _detail(db, request, inc)


@incidents.post("/{incident_id}/acknowledge", response_model=IncidentDetail)
def acknowledge(incident_id: int, request: Request, user: m.User = Depends(require_operator),
                db: Session = Depends(get_db)) -> IncidentDetail:
    return _detail(db, request, svc.acknowledge(db, request, incident_id, user))


@incidents.get("/{incident_id}/metrics")
def incident_metrics(incident_id: int, request: Request, _: m.User = Depends(require_operator),
                     db: Session = Depends(get_db)) -> dict:
    """Chỉ số quanh thời điểm sự cố (UC22, FR-P24). Prometheus lỗi vẫn trả 200 với metrics_available=false."""
    inc = db.get(m.Incident, incident_id)
    if inc is None:
        raise not_found("sự cố")
    return incident_context.metrics(db, request.app.state.prometheus, inc, request.app.state.clock.now())


@incidents.post("/{incident_id}/assign", response_model=IncidentDetail)
def assign(incident_id: int, body: AssignIn, request: Request, user: m.User = Depends(require_operator),
           db: Session = Depends(get_db)) -> IncidentDetail:
    return _detail(db, request, svc.assign(db, request, incident_id, user, body.user_id, body.note))


@incidents.post("/{incident_id}/start", response_model=IncidentDetail)
def start(incident_id: int, request: Request, user: m.User = Depends(require_operator),
          db: Session = Depends(get_db)) -> IncidentDetail:
    return _detail(db, request, svc.start(db, request, incident_id, user))


@incidents.post("/{incident_id}/notes", response_model=IncidentEvent, status_code=201)
def add_note(incident_id: int, body: NoteIn, request: Request, user: m.User = Depends(require_operator),
             db: Session = Depends(get_db)) -> IncidentEvent:
    e = svc.add_note(db, request, incident_id, user, body.content)
    return IncidentEvent(id=e.id, at=e.at, user=user.username, type=e.type, content=e.content)


@incidents.post("/{incident_id}/false-positive", response_model=IncidentDetail)
def false_positive(incident_id: int, body: FalsePositiveIn, request: Request, user: m.User = Depends(require_operator),
                   db: Session = Depends(get_db)) -> IncidentDetail:
    return _detail(db, request, svc.mark_false_positive(db, request, incident_id, user, body.reason))


@incidents.post("/{incident_id}/close", response_model=IncidentDetail)
def close(incident_id: int, body: CloseIn, request: Request, user: m.User = Depends(require_operator),
          db: Session = Depends(get_db)) -> IncidentDetail:
    return _detail(db, request, svc.close(db, request, incident_id, user, body.conclusion))


# ------------------------------------------------------------------ báo cáo tỉ lệ báo giả
@report.get("/false-positives", response_model=FalsePositiveReport, response_model_by_alias=True)
def false_positive_report(from_: datetime | None = Query(None, alias="from"), to: datetime | None = None,
                          _: m.User = Depends(require_operator), db: Session = Depends(get_db)) -> FalsePositiveReport:
    return svc.false_positive_report(db, from_, to)


@report.get("/incident-stats", response_model=None)
def incident_statistics(request: Request, from_: datetime | None = Query(None, alias="from"), to: datetime | None = None,
                        host: str | None = None, severity: Literal["critical", "warning", "info"] | None = None,
                        tz: str = Query("Asia/Ho_Chi_Minh", max_length=64), format: Literal["json", "csv"] = "json",  # noqa: A002
                        _: m.User = Depends(require_operator), db: Session = Depends(get_db)) -> dict | Response:
    """Thống kê sự cố (UC26, FR-P28), không tính sự cố thử nghiệm."""
    now = request.app.state.clock.now()
    data = incident_stats.stats(db, now, from_, to, host, severity, tz)
    if format == "json":
        return data
    return Response(incident_stats.to_csv(data).encode("utf-8"), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="thong-ke-su-co-{now:%Y%m%dT%H%M%SZ}.csv"'})


# ------------------------------------------------------------------ chính sách SLA (BR-12)
def _policy_out(db: Session, p: m.SlaPolicy) -> SlaPolicyOut:
    return SlaPolicyOut(severity=p.severity, ack_minutes=p.ack_minutes, resolve_minutes=p.resolve_minutes,
                        warn_percent=p.warn_percent, updated_at=p.updated_at,
                        updated_by=_usernames(db, {p.updated_by}).get(p.updated_by))


def _policy_row(db: Session, severity: str) -> m.SlaPolicy:
    row = db.get(m.SlaPolicy, severity)
    if row is None:  # thiếu dòng (CSDL cũ bị xóa tay): tạo lại từ mặc định
        a, r, w = sla.DEFAULTS[severity]
        row = m.SlaPolicy(severity=severity, ack_minutes=a, resolve_minutes=r, warn_percent=w)
        db.add(row)
        db.flush()
    return row


@sla_router.get("", response_model=list[SlaPolicyOut])
def list_sla_policies(_: m.User = Depends(require_operator), db: Session = Depends(get_db)) -> list[SlaPolicyOut]:
    out = [_policy_out(db, _policy_row(db, s)) for s in sla.DEFAULTS]
    db.commit()
    return out


@sla_router.put("/{severity}", response_model=SlaPolicyOut)
def update_sla_policy(severity: str, body: SlaPolicyIn, request: Request, user: m.User = Depends(require_admin),
                      db: Session = Depends(get_db)) -> SlaPolicyOut:
    if severity not in sla.DEFAULTS:
        raise not_found("mức độ")
    if body.resolve_minutes < body.ack_minutes:
        raise ApiError(422, "validation_error", "Dữ liệu không hợp lệ",
                       [{"field": "resolve_minutes", "message": "Hạn khắc phục phải ≥ hạn xác nhận", "type": "value_error"}])
    row = _policy_row(db, severity)
    old = {"ack_minutes": row.ack_minutes, "resolve_minutes": row.resolve_minutes, "warn_percent": row.warn_percent}
    row.ack_minutes, row.resolve_minutes, row.warn_percent = body.ack_minutes, body.resolve_minutes, body.warn_percent
    row.updated_at, row.updated_by = request.app.state.clock.now(), user.id
    audit.record(db, request, "sla_policy_update", user, "sla_policy", severity, {"old": old, "new": body.model_dump()})
    db.commit()
    return _policy_out(db, row)


# ------------------------------------------------------------------ lịch sử đợt cảnh báo
@alerts.get("", response_model=Page[AlertEpisode])
def list_alerts(status: str | None = Query(None, pattern="^(firing|resolved)$"), host: str | None = None,
                alertname: str | None = None, from_: datetime | None = Query(None, alias="from"),
                to: datetime | None = None, p: PageParams = Depends(), _: m.User = Depends(require_operator),
                db: Session = Depends(get_db)) -> dict:
    stmt = select(m.AlertEpisode).order_by(m.AlertEpisode.first_received_at.desc(), m.AlertEpisode.id.desc())
    for column, value in ((m.AlertEpisode.status, status), (m.AlertEpisode.host, host),
                          (m.AlertEpisode.alertname, alertname)):
        if value is not None:
            stmt = stmt.where(column == value)
    if from_:
        stmt = stmt.where(m.AlertEpisode.first_received_at >= from_)
    if to:
        stmt = stmt.where(m.AlertEpisode.first_received_at < to)
    rows, total = p.apply(db, stmt)
    return {"items": rows, "total": total, "page": p.page, "page_size": p.page_size}
