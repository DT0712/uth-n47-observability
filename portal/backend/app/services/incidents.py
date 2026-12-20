"""Thao tác xử lý sự cố của operator (UC06–UC09, UC19–UC20) và các quy tắc BR-01, BR-02, BR-04, BR-10, BR-11.

Mỗi thao tác: khóa dòng sự cố (PostgreSQL: SELECT ... FOR UPDATE), kiểm trạng thái, ghi dòng thời gian (người + thời
điểm, BR-02) và nhật ký thao tác trong cùng transaction.

Trạng thái chỉ đi tới: open -> acknowledged -> in_progress -> closed (BR-11). Nhận xử lý / bắt đầu xử lý khi còn open thì
ghi luôn mốc xác nhận; xác nhận / bắt đầu xử lý khi chưa có người phụ trách thì người bấm thành người phụ trách (BR-10).
"""

from __future__ import annotations

from datetime import datetime

from fastapi import Request
from sqlalchemy import case, select
from sqlalchemy.orm import Session

from app.core.errors import ApiError, not_found
from app.db import models as m
from app.schemas.incidents import (
    BulkIn,
    BulkItem,
    FalsePositiveGroup,
    FalsePositiveReport,
    IncidentCounts,
    IncidentSummary,
    SlaPair,
    UserRef,
)
from app.services import audit, sla


SEVERITY_ORDER = case({"critical": 0, "warning": 1, "info": 2}, value=m.Incident.severity, else_=3)
# Hạn đang chạy: chưa xác nhận -> hạn xác nhận, ngược lại hạn khắc phục (giao diện dùng cùng quy tắc, components/Sla.tsx)
ACTIVE_DUE = case((m.Incident.acknowledged_at.is_(None), m.Incident.ack_due_at), else_=m.Incident.resolve_due_at)


def priority_order(now: datetime) -> tuple:
    """Ưu tiên xử lý: mức độ -> đang firing trước -> quá SLA lâu hơn trước -> mới hơn trước; đã đóng luôn xuống cuối."""
    overdue = m.Incident.closed_at.is_(None) & (ACTIVE_DUE < now)
    return (m.Incident.closed_at.is_not(None), SEVERITY_ORDER, m.Incident.firing.desc(),
            case((overdue, 0), else_=1), case((overdue, ACTIVE_DUE)),
            m.Incident.opened_at.desc(), m.Incident.id.desc())


def counts(db: Session, user: m.User, now: datetime) -> dict[str, IncidentCounts]:
    """Số sự cố chưa đóng cho hàng KPI và tab nhanh, tách sự cố thật và sự cố thử nghiệm (BR-09)."""
    pols = sla.policies(db)
    out = {"real": IncidentCounts(), "test": IncidentCounts()}
    for inc in db.scalars(select(m.Incident).where(m.Incident.status != "closed")):
        at_risk, breached = sla.attention(sla.incident_sla(inc, pols, now), False)
        c = out["test" if inc.is_test else "real"]
        c.total += 1
        c.critical += inc.severity == "critical"
        c.warning += inc.severity == "warning"
        c.firing += inc.firing
        c.unassigned += inc.assignee_id is None
        c.mine += inc.assignee_id == user.id
        c.sla_breached += breached
        c.sla_attention += at_risk or breached
    return out


def lock(db: Session, incident_id: int) -> m.Incident:
    inc = db.scalar(select(m.Incident).where(m.Incident.id == incident_id).with_for_update())
    if inc is None:
        raise not_found("sự cố")
    return inc


def _not_closed(inc: m.Incident) -> None:
    if inc.status == "closed":
        raise ApiError(409, "incident_closed", "Sự cố đã đóng, không thể thao tác thêm")


def can_close(inc: m.Incident) -> bool:
    """BR-01: đóng được khi chưa đóng và (không còn đợt firing hoặc đã đánh dấu báo giả)."""
    return inc.status != "closed" and (not inc.firing or inc.is_false_positive)


AUDIT_ACTIONS = {"note": "incident_note", "assigned": "incident_assign", "in_progress": "incident_start"}


def _log(db: Session, request: Request, inc: m.Incident, user: m.User, type_: str,
         content: str | None, data: dict | None = None) -> m.IncidentEvent:
    now = request.app.state.clock.now()
    event = m.IncidentEvent(incident_id=inc.id, at=now, user_id=user.id, type=type_, content=content, data=data)
    db.add(event)
    detail = {k: v for k, v in {"content": content, **(data or {})}.items() if v is not None}
    audit.record(db, request, AUDIT_ACTIONS.get(type_, type_), user, "incident", inc.id, detail or None)
    return event


def _ack(db: Session, request: Request, inc: m.Incident, user: m.User, data: dict | None = None) -> None:
    inc.status, inc.acknowledged_at, inc.acknowledged_by = "acknowledged", request.app.state.clock.now(), user.id
    _log(db, request, inc, user, "acknowledged", None, data)


def _set_assignee(db: Session, request: Request, inc: m.Incident, actor: m.User, target: m.User | None,
                  note: str | None = None, *, bulk: bool = False) -> None:
    if inc.assignee_id == (target.id if target else None):
        return
    previous = db.get(m.User, inc.assignee_id) if inc.assignee_id else None
    inc.assignee_id = target.id if target else None
    inc.assigned_at = request.app.state.clock.now() if target else None
    _log(db, request, inc, actor, "assigned", note.strip() if note and note.strip() else None,
         {"from_user": previous.username if previous else None, "to_user": target.username if target else None,
          **({"bulk": True} if bulk else {})})


def acknowledge(db: Session, request: Request, incident_id: int, user: m.User, *,
                bulk: bool = False) -> m.Incident:
    inc = lock(db, incident_id)
    if inc.status != "open":
        _not_closed(inc)
        raise ApiError(409, "incident_not_open", "Chỉ xác nhận được sự cố đang ở trạng thái mở")
    _ack(db, request, inc, user, {"bulk": True} if bulk else None)
    if inc.assignee_id is None:  # BR-10: người xác nhận nhận luôn
        _set_assignee(db, request, inc, user, user)
    db.commit()
    return inc


def assignable(db: Session, user_id: int | None) -> m.User | None:
    """Người được giao phải là tài khoản đang hoạt động; None là bỏ giao."""
    if user_id is None:
        return None
    target = db.get(m.User, user_id)
    if target is None or not target.is_active:
        raise ApiError(422, "assignee_invalid", "Chỉ giao được cho tài khoản đang hoạt động",
                       [{"field": "user_id", "message": "Không tồn tại hoặc đã bị khóa", "type": "value_error"}])
    return target


def assign(db: Session, request: Request, incident_id: int, actor: m.User, user_id: int | None,
           note: str | None, *, bulk: bool = False) -> m.Incident:
    """Nhận xử lý (user_id = mình), giao cho người khác, bỏ giao (None). BR-10, BR-11."""
    inc = lock(db, incident_id)
    _not_closed(inc)
    target = assignable(db, user_id)
    if bulk and inc.assignee_id == user_id:
        raise ApiError(409, "already_assigned", "Người phụ trách không thay đổi")
    if target is not None and inc.status == "open":  # BR-11: có người tiếp nhận thì coi như đã xác nhận (người bấm xác nhận)
        _ack(db, request, inc, actor, {"bulk": True} if bulk else None)
    _set_assignee(db, request, inc, actor, target, note, bulk=bulk)
    db.commit()
    return inc


def start(db: Session, request: Request, incident_id: int, user: m.User) -> m.Incident:
    """Bắt đầu xử lý: open | acknowledged -> in_progress (BR-11)."""
    inc = lock(db, incident_id)
    _not_closed(inc)
    if inc.status == "in_progress":
        raise ApiError(409, "incident_already_in_progress", "Sự cố đã ở trạng thái đang xử lý")
    if inc.status == "open":
        _ack(db, request, inc, user)
    if inc.assignee_id is None:
        _set_assignee(db, request, inc, user, user)
    inc.status, inc.in_progress_at, inc.in_progress_by = "in_progress", request.app.state.clock.now(), user.id
    _log(db, request, inc, user, "in_progress", None)
    db.commit()
    return inc


def add_note(db: Session, request: Request, incident_id: int, user: m.User, content: str) -> m.IncidentEvent:
    inc = lock(db, incident_id)
    _not_closed(inc)
    event = _log(db, request, inc, user, "note", content)
    db.commit()
    return event


def mark_false_positive(db: Session, request: Request, incident_id: int, user: m.User, reason: str, *,
                        bulk: bool = False) -> m.Incident:
    inc = lock(db, incident_id)
    _not_closed(inc)
    if bulk and inc.is_false_positive:  # thao tác đơn vẫn cho sửa lý do
        raise ApiError(409, "already_false_positive", "Sự cố đã được đánh dấu báo giả")
    inc.is_false_positive, inc.false_positive_reason = True, reason.strip()
    _log(db, request, inc, user, "false_positive", reason.strip(), {"bulk": True} if bulk else None)
    db.commit()
    return inc


def close(db: Session, request: Request, incident_id: int, user: m.User, conclusion: str, *,
          bulk: bool = False) -> m.Incident:
    inc = lock(db, incident_id)
    _not_closed(inc)
    if not can_close(inc):
        raise ApiError(409, "incident_still_firing",
                       "Không thể đóng sự cố khi cảnh báo còn đang kích hoạt (BR-01). Chờ cảnh báo hết hoặc đánh dấu báo giả.")
    inc.status, inc.closed_at, inc.closed_by, inc.conclusion = "closed", request.app.state.clock.now(), user.id, conclusion
    _log(db, request, inc, user, "closed", conclusion, {"bulk": True} if bulk else None)
    db.commit()
    return inc


# Mã lỗi nghĩa là "đã ở trạng thái đích": bỏ qua chứ không tính là thất bại (BR-14)
BULK_SKIP = {"acknowledge": {"incident_not_open"}, "close": {"incident_closed"}, "assign": {"already_assigned"},
             "false_positive": {"already_false_positive"}}


def bulk(db: Session, request: Request, user: m.User, body: BulkIn) -> list[BulkItem]:
    """BR-14: mỗi sự cố một transaction, đúng như thao tác đơn; một sự cố lỗi không ảnh hưởng sự cố khác."""
    if body.action == "assign":
        assignable(db, body.user_id)  # sai người nhận thì báo 422 ngay, không lặp lỗi trên từng sự cố
    out = []
    for incident_id in body.ids:
        try:
            if body.action == "acknowledge":
                acknowledge(db, request, incident_id, user, bulk=True)
            elif body.action == "assign":
                assign(db, request, incident_id, user, body.user_id, None, bulk=True)
            elif body.action == "false_positive":
                mark_false_positive(db, request, incident_id, user, body.reason or "", bulk=True)
            else:
                close(db, request, incident_id, user, body.conclusion or "", bulk=True)
            out.append(BulkItem(id=incident_id, outcome="ok"))
        except ApiError as e:
            db.rollback()  # nhả khóa dòng trước khi sang sự cố sau
            out.append(BulkItem(id=incident_id, outcome="skipped" if e.code in BULK_SKIP[body.action] else "failed",
                                code=e.code, message=e.message))
    return out


def false_positive_report(db: Session, start: datetime | None, end: datetime | None) -> FalsePositiveReport:
    """Tỉ lệ báo giả = sự cố đánh dấu báo giả / sự cố thật. Sự cố thử nghiệm (BR-09) do kịch bản lỗi hoặc check_lab cố ý gây ra, là
    phát hiện đúng, nên không vào cả tử số lẫn mẫu số."""
    stmt = select(m.Incident.alertname, m.Incident.is_test, m.Incident.is_false_positive)
    if start:
        stmt = stmt.where(m.Incident.opened_at >= start)
    if end:
        stmt = stmt.where(m.Incident.opened_at < end)
    groups: dict[str, list[int]] = {}
    incidents = test = 0
    for alertname, is_test, is_fp in db.execute(stmt):
        incidents += 1
        if is_test:
            test += 1
            continue
        g = groups.setdefault(alertname, [0, 0])
        g[0] += 1
        g[1] += bool(is_fp)
    total, fp = sum(g[0] for g in groups.values()), sum(g[1] for g in groups.values())
    rows = [FalsePositiveGroup(alertname=a, total=t, false_positive=f, rate=f / t) for a, (t, f) in groups.items()]
    rows.sort(key=lambda r: (-r.false_positive, -r.total, r.alertname))
    return FalsePositiveReport(from_=start, to=end, incidents=incidents, test_excluded=test, total=total,
                               false_positive=fp, rate=fp / total if total else None, by_alertname=rows)


def _firing_times(inc: m.Incident, episodes: list[m.AlertEpisode]) -> dict[str, datetime | None]:
    """firing_since: lúc bắt đầu của đợt đang firing lâu nhất; last_fired_at: lần cuối biết cảnh báo còn firing."""
    active = [e for e in episodes if e.status == "firing"] if inc.firing else []
    if active:
        return {"firing_since": active[0].starts_at, "last_fired_at": max(e.last_received_at for e in active)}
    ended = [t for e in episodes if (t := e.ends_at or e.resolved_received_at)]
    return {"firing_since": None, "last_fired_at": max(ended, default=None)}


def summaries(db: Session, rows: list[m.Incident], now: datetime) -> list[IncidentSummary]:
    if not rows:
        return []
    ids = [r.id for r in rows]
    episodes: dict[int, list[m.AlertEpisode]] = {i: [] for i in ids}
    for ep in db.scalars(select(m.AlertEpisode).where(m.AlertEpisode.incident_id.in_(ids))
                         .order_by(m.AlertEpisode.starts_at)):
        episodes[ep.incident_id].append(ep)
    assignee_ids = {r.assignee_id for r in rows if r.assignee_id}
    users = {u.id: UserRef(id=u.id, username=u.username, is_active=u.is_active)
             for u in db.scalars(select(m.User).where(m.User.id.in_(assignee_ids)))} if assignee_ids else {}
    pols = sla.policies(db)
    return [IncidentSummary(id=r.id, alertname=r.alertname, instance=r.instance, host=r.host, service=r.service,
                            severity=r.severity, status=r.status, firing=r.firing, is_false_positive=r.is_false_positive,
                            fault_run_id=r.fault_run_id, is_test=r.is_test,
                            episode_count=len(episodes[r.id]),
                            summary=episodes[r.id][-1].annotations.get("summary") if episodes[r.id] else None,
                            **_firing_times(r, episodes[r.id]), opened_at=r.opened_at,
                            acknowledged_at=r.acknowledged_at, in_progress_at=r.in_progress_at, closed_at=r.closed_at,
                            assignee=users.get(r.assignee_id), tta_s=sla.tta_s(r), ttr_s=sla.ttr_s(r),
                            sla=SlaPair(**sla.incident_sla(r, pols, now))) for r in rows]
