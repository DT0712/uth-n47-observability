"""Nhận webhook Alertmanager -> đợt cảnh báo -> sự cố (FR-P08, BR-03, BR-08, NFR-06).

Thứ tự trong một transaction (docs/02-thiet-ke/so-do-tuan-tu.md, luồng 2):
  1. Lưu payload thô (webhook_receipts). Payload trùng hoàn toàn (hash) -> bỏ qua, duplicate=true.
  2. Mỗi alert:
     - firing, đợt mới (fingerprint, startsAt chưa có)  -> tạo đợt; gắn vào sự cố chưa đóng cùng (alertname, instance),
       không có thì tạo sự cố mới; gọi các hook (phần 7: khớp với lần chạy kịch bản lỗi)
     - firing, đợt đã có (Alertmanager gửi lại theo repeat_interval) -> chỉ cập nhật last_received_at;
       đợt do portal tự đối chiếu là đã hết (BR-16) thì chuyển lại thành đang kích hoạt, kể cả khi payload trùng
     - resolved -> đợt resolved; sự cố còn đợt nào firing không
     - resolved mà chưa từng thấy firing (portal tắt lúc đó) -> tạo đợt đã resolved, đánh dấu "nhận muộn"
  Lỗi ở một alert không làm hỏng các alert khác (savepoint), được đếm vào errors.
"""

from __future__ import annotations

import hashlib
import json
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import Clock
from app.core.timeutil import parse_am_time
from app.db import models as m
from app.schemas.incidents import AlertmanagerWebhook, AMAlert
from app.services import sla

log = logging.getLogger(__name__)

SEVERITY_RANK = {"info": 0, "warning": 1, "critical": 2}
REOPENED_TEXT = "Alertmanager báo lại đợt mà portal đã tự coi là hết; chuyển lại thành đang kích hoạt."
# Hook nhận (db, đợt firing mới); phần 7 đăng ký hàm khớp với lần chạy kịch bản lỗi
FiringHook = Callable[[Session, m.AlertEpisode], None]


@dataclass
class IngestResult:
    receipt_id: int | None = None
    duplicate: bool = False
    episodes_created: int = 0
    episodes_updated: int = 0
    incidents_created: int = 0
    errors: int = 0
    new_firing: list[int] = field(default_factory=list)


def payload_hash(payload: dict) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _ends_at(alert: AMAlert) -> datetime | None:
    return parse_am_time(alert.endsAt)


def _severity(labels: dict[str, str]) -> str:
    s = labels.get("severity", "warning")
    return s if s in SEVERITY_RANK else "warning"


def _event(db: Session, inc: m.Incident, now: datetime, type_: str, content: str | None = None,
           data: dict | None = None) -> None:
    db.add(m.IncidentEvent(incident_id=inc.id, at=now, user_id=None, type=type_, content=content, data=data))


def _attach(db: Session, ep: m.AlertEpisode, now: datetime, result: IngestResult,
            reopened: dict | None = None) -> m.Incident:
    """BR-08: gắn đợt vào sự cố chưa đóng cùng (alertname, instance), không có thì tạo mới."""
    key = (m.Incident.alertname == ep.alertname, m.Incident.instance == ep.instance, m.Incident.status != "closed")
    inc = db.scalar(select(m.Incident).where(*key))
    if inc is None:
        try:
            with db.begin_nested():  # hai webhook cùng lúc: unique index chặn, thử đọc lại
                inc = m.Incident(alertname=ep.alertname, instance=ep.instance, host=ep.host, service=ep.service,
                                 severity=ep.severity, status="open", firing=ep.status == "firing",
                                 opened_at=now)
                sla.apply(db, inc)  # BR-12: hạn tính lúc mở
                db.add(inc)
                db.flush()
            result.incidents_created += 1
            _event(db, inc, now, "opened", ep.annotations.get("summary"))
        except IntegrityError:
            inc = db.scalar(select(m.Incident).where(*key))
            if inc is None:
                raise
    if SEVERITY_RANK[ep.severity] > SEVERITY_RANK.get(inc.severity, 0):
        inc.severity = ep.severity
        sla.apply(db, inc)  # BR-12: mức độ tăng thì tính lại hạn, vẫn từ opened_at
    ep.incident_id = inc.id
    if ep.status == "firing":
        inc.firing, inc.resolved_at = True, None
        _event(db, inc, now, "episode_firing", REOPENED_TEXT if reopened else ep.annotations.get("summary"),
               {"episode_id": ep.id, **(reopened or {})})
    return inc


def _iso(t: datetime) -> str:
    return t.isoformat().replace("+00:00", "Z")


def _find_episode(db: Session, a: AMAlert, starts: datetime | None) -> m.AlertEpisode | None:
    """Khóa dòng: luồng tự đối chiếu có thể đang sửa đúng đợt này."""
    return db.scalar(select(m.AlertEpisode).where(m.AlertEpisode.fingerprint == a.fingerprint,
                                                  m.AlertEpisode.starts_at == starts).with_for_update())


def _reopen_stale(db: Session, ep: m.AlertEpisode, now: datetime, result: IngestResult) -> bool:
    """Alertmanager báo lại đợt mà portal đã tự coi là hết (BR-16): chuyển về đang kích hoạt.

    Đợt hết theo tin thật của Alertmanager (hoặc do đối soát bảo trì) không đổi. Sự cố cũ đã đóng thì không mở lại: đợt chuyển
    sang sự cố mới (một đợt chỉ có một dòng theo fingerprint + startsAt), sự cố cũ ghi lại nơi đợt chuyển tới.
    """
    if ep.status != "resolved" or ep.incident_id is None:
        return False
    old = db.get(m.Incident, ep.incident_id)
    last = next((e for e in reversed(old.events) if e.type == "episode_resolved" and (e.data or {}).get("episode_id") == ep.id),
                None)
    if last is None or not last.data.get("reconciled") or last.data.get("maintenance_id"):
        return False
    ep.status, ep.ends_at, ep.resolved_received_at, ep.last_received_at = "firing", None, None, now
    db.flush()
    inc = _attach(db, ep, now, result, {"reopened": True, "starts_at": _iso(ep.starts_at)})
    if inc.id != old.id:
        if inc.fault_run_id is None:
            inc.fault_run_id = old.fault_run_id  # cùng một đợt: vẫn là thử nghiệm (BR-09)
        _event(db, old, now, "note", f"Alertmanager báo lại đợt #{ep.id} sau khi sự cố đã đóng; đợt chuyển sang sự cố #{inc.id}")
    log.warning("Tự đối chiếu: Alertmanager báo lại đợt #%s (%s, máy %s, bắt đầu %s) mà portal đã tự đánh dấu hết; "
                "chuyển lại thành đang kích hoạt ở sự cố #%s", ep.id, ep.alertname, ep.host or ep.instance, _iso(ep.starts_at), inc.id)
    return True


def _refresh_firing(db: Session, inc: m.Incident, now: datetime) -> None:
    db.flush()
    firing = db.scalar(select(m.AlertEpisode.id).where(m.AlertEpisode.incident_id == inc.id,
                                                        m.AlertEpisode.status == "firing").limit(1)) is not None
    if not firing and (inc.firing or inc.resolved_at is None):
        inc.resolved_at = now  # lúc đợt cuối hết firing (vạch "hết cảnh báo" trên biểu đồ)
    inc.firing = firing


def resolve_hidden(db: Session, ep: m.AlertEpisode, now: datetime, maintenance_id: int) -> None:
    """Đợt hết trong lúc bị silence mà portal không nhận được resolved (BR-15, services/maintenance.py)."""
    ep.status, ep.ends_at, ep.resolved_received_at = "resolved", now, now
    inc = db.get(m.Incident, ep.incident_id) if ep.incident_id else None
    if inc is not None:
        _refresh_firing(db, inc, now)
        _event(db, inc, now, "episode_resolved", "Cảnh báo đã hết trong lúc bảo trì (portal đối soát khi lịch kết thúc)",
               {"episode_id": ep.id, "reconciled": True, "maintenance_id": maintenance_id})


def resolve_stale(db: Session, episode_id: int, now: datetime, ends_at: datetime, reason: str) -> bool:
    """Đợt kẹt vì portal không nhận được resolved (BR-16, services/alert_reconcile.py). False nếu vừa hết theo đường webhook."""
    ep = db.scalar(select(m.AlertEpisode).where(m.AlertEpisode.id == episode_id).with_for_update()
                   .execution_options(populate_existing=True))
    if ep is None or ep.status != "firing":
        return False
    ep.status, ep.ends_at, ep.resolved_received_at = "resolved", ends_at, now
    inc = db.get(m.Incident, ep.incident_id) if ep.incident_id else None
    if inc is not None:
        _refresh_firing(db, inc, now)
        if not inc.firing:  # giờ hết thật, không phải lúc đối chiếu
            ended = db.scalars(select(m.AlertEpisode).where(m.AlertEpisode.incident_id == inc.id)).all()
            inc.resolved_at = max(inc.opened_at, *(t for e in ended if (t := e.ends_at or e.resolved_received_at)))
        _event(db, inc, now, "episode_resolved", f"Portal tự đối chiếu: {reason}, nhưng portal chưa nhận được tin hết "
               "(thường do lab tắt lúc đang có cảnh báo).",
               {"episode_id": ep.id, "reconciled": True, "starts_at": _iso(ep.starts_at), "ends_at": _iso(ends_at)})
    return True


def _ingest_alert(db: Session, a: AMAlert, receipt: m.WebhookReceipt, now: datetime, result: IngestResult) -> None:
    starts = parse_am_time(a.startsAt)
    if starts is None:
        raise ValueError(f"startsAt không hợp lệ: {a.startsAt!r}")
    ep = _find_episode(db, a, starts)
    if ep is not None:
        ep.last_received_at, ep.last_receipt_id = now, receipt.id
        if a.status == "resolved" and ep.status == "firing":
            ep.status, ep.ends_at, ep.resolved_received_at = "resolved", _ends_at(a), now
            inc = db.get(m.Incident, ep.incident_id) if ep.incident_id else None
            if inc is not None:
                _refresh_firing(db, inc, now)
                _event(db, inc, now, "episode_resolved", None, {"episode_id": ep.id})
        elif a.status == "firing":
            _reopen_stale(db, ep, now, result)
        result.episodes_updated += 1
        return

    labels = dict(a.labels)
    ep = m.AlertEpisode(
        fingerprint=a.fingerprint, starts_at=starts, ends_at=_ends_at(a) if a.status == "resolved" else None,
        status=a.status, alertname=labels.get("alertname", "(không tên)")[:128], instance=labels.get("instance", "")[:256],
        host=labels.get("host"), service=labels.get("service"), severity=_severity(labels), labels=labels,
        annotations=dict(a.annotations), first_received_at=now, last_received_at=now, last_receipt_id=receipt.id,
        resolved_received_at=now if a.status == "resolved" else None)
    db.add(ep)
    db.flush()
    inc = _attach(db, ep, now, result)
    if a.status == "resolved":  # chưa từng nhận firing của đợt này
        _event(db, inc, now, "episode_resolved", "Nhận thông báo hết cảnh báo khi chưa ghi nhận lúc kích hoạt (portal có thể đã tắt)",
               {"episode_id": ep.id, "late": True})
        _refresh_firing(db, inc, now)
    else:
        result.new_firing.append(ep.id)
    result.episodes_created += 1


def ingest(db: Session, payload: dict, clock: Clock, hooks: list[FiringHook] | None = None) -> IngestResult:
    body = AlertmanagerWebhook.model_validate(payload)
    now = clock.now()  # T1: thời điểm backend nhận (đồng hồ monitor)
    result = IngestResult()
    receipt = m.WebhookReceipt(received_at=now, payload_sha256=payload_hash(payload), group_key=body.groupKey,
                               status=body.status, alert_count=len(body.alerts), payload=payload)
    try:
        with db.begin_nested():
            db.add(receipt)
            db.flush()
    except IntegrityError:
        db.rollback()
        # Alertmanager nhắc lại cảnh báo còn firing bằng payload y hệt: vẫn phải sửa đợt portal đã tự gỡ nhầm (BR-16)
        result = IngestResult(duplicate=True)
        for a in body.alerts:
            if a.status == "firing" and (ep := _find_episode(db, a, parse_am_time(a.startsAt))):
                result.episodes_updated += _reopen_stale(db, ep, now, result)
        db.commit()
        return result
    result.receipt_id = receipt.id
    for a in body.alerts:
        try:
            with db.begin_nested():
                _ingest_alert(db, a, receipt, now, result)
        except Exception:  # một alert lỗi không làm mất cả payload (đã lưu thô, xử lý lại được)
            log.exception("Không xử lý được alert %s", a.fingerprint)
            result.errors += 1
    for ep_id in result.new_firing:
        ep = db.get(m.AlertEpisode, ep_id)
        for hook in hooks or []:
            try:
                with db.begin_nested():
                    hook(db, ep)
            except Exception:
                log.exception("Hook lỗi với đợt %s", ep_id)
    db.commit()
    return result
