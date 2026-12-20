"""Lịch bảo trì (BR-15, UC25): mỗi lịch là một silence trong Alertmanager.

Đối soát: cảnh báo hết trong lúc bị silence thì portal có thể không nhận được "resolved", sự cố sẽ kẹt ở firing và không đóng
được (BR-01). Khi lịch kết thúc (hết hạn hoặc bị hủy), đợt nào trong phạm vi mà cả Alertmanager lẫn Prometheus đều không còn
báo firing thì được đánh dấu resolved. Cần cả hai: Alertmanager vừa khởi động lại có danh sách trống trong khoảng một phút, chỉ
tin nó thì sẽ đánh dấu nhầm. Một bên không trả lời thì chưa đối soát, thử lại sau.
"""

from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.core.clock import Clock
from app.core.errors import ApiError, not_found
from app.db import models as m
from app.services.alert_ingest import resolve_hidden
from app.services.alertmanager import AlertmanagerAPI, AlertmanagerError
from app.services.prometheus import PrometheusAPI, PrometheusError

log = logging.getLogger(__name__)

MIN_SPAN, MAX_SPAN = timedelta(minutes=5), timedelta(days=7)
MAX_PAST, MAX_AHEAD = timedelta(minutes=1), timedelta(days=30)
RETRY = timedelta(seconds=60)  # đối soát lỗi thì chờ, không để mỗi request đều đợi timeout 5 s
COMMENT_PREFIX = "[obslab-portal] "


def state(w: m.MaintenanceWindow, now: datetime) -> str:
    if w.cancelled_at is not None:
        return "cancelled"
    return "scheduled" if now < w.starts_at else "active" if now < w.ends_at else "expired"


def state_clause(name: str, now: datetime):
    w = m.MaintenanceWindow
    live = w.cancelled_at.is_(None)
    return {"cancelled": w.cancelled_at.is_not(None), "scheduled": and_(live, w.starts_at > now),
            "active": and_(live, w.starts_at <= now, w.ends_at > now), "expired": and_(live, w.ends_at <= now)}[name]


def hosts_in_maintenance(db: Session, now: datetime) -> set[str]:
    """Tên các máy đang có lịch hiệu lực (cả máy hoặc một dịch vụ của máy)."""
    return set(db.scalars(select(m.Host.name).join(m.MaintenanceWindow, m.MaintenanceWindow.host_id == m.Host.id)
                          .where(state_clause("active", now))))


def release_scope(db: Session, now: datetime, *, host_id: int | None = None, service_id: int | None = None) -> None:
    """Trước khi xóa máy / dịch vụ: còn lịch chưa kết thúc thì chặn; lịch cũ xóa theo (nhật ký thao tác vẫn giữ)."""
    w = m.MaintenanceWindow
    rows = list(db.scalars(select(w).where(w.host_id == host_id if host_id is not None else w.service_id == service_id)))
    if any(state(r, now) in ("scheduled", "active") for r in rows):
        raise ApiError(409, "maintenance_exists", "Đang có lịch bảo trì chưa kết thúc, hãy hủy lịch trước khi xóa")
    for r in rows:
        db.delete(r)
    db.flush()


def _bad(field: str, message: str) -> ApiError:
    return ApiError(422, "validation_error", "Dữ liệu không hợp lệ",
                    [{"field": field, "message": message, "type": "value_error"}])


def _unavailable(e: Exception) -> ApiError:
    return ApiError(503, "alertmanager_unavailable", f"Alertmanager {e}")


class MaintenanceService:
    def __init__(self, am: AlertmanagerAPI, prom: PrometheusAPI, clock: Clock) -> None:
        self.am, self.prom, self.clock = am, prom, clock
        self._lock = threading.Lock()
        self._next_try: datetime | None = None

    # ------------------------------------------------------------------ tạo
    def create(self, db: Session, user: m.User, host_id: int, service_id: int | None, starts_at: datetime | None,
               ends_at: datetime | None, duration_minutes: int | None, reason: str) -> m.MaintenanceWindow:
        """Tạo silence rồi thêm bản ghi (chưa commit: nơi gọi ghi audit rồi commit, lỗi thì gọi undo)."""
        now = self.clock.now()
        host = db.get(m.Host, host_id)
        if host is None:
            raise not_found("máy")
        service = db.get(m.Service, service_id) if service_id is not None else None
        if service_id is not None and (service is None or service.host_id != host.id):
            raise _bad("service_id", f"Dịch vụ không thuộc máy {host.name}")
        start = starts_at or now
        if start < now - MAX_PAST or start > now + MAX_AHEAD:
            raise _bad("starts_at", "Bắt đầu không được ở quá khứ và không quá 30 ngày tới")
        start = max(start, now)
        end = ends_at if ends_at is not None else start + timedelta(minutes=duration_minutes or 0)
        if not MIN_SPAN <= end - start <= MAX_SPAN:
            raise _bad("ends_at", "Thời hạn phải từ 5 phút tới 7 ngày")
        run = db.scalar(select(m.FaultRun.id).where(m.FaultRun.target_host == host.name,
                                                    m.FaultRun.status.in_(m.FAULT_RUN_ACTIVE)))
        if run:
            raise ApiError(409, "maintenance_host_busy",
                           f"Máy {host.name} đang chạy kịch bản lỗi #{run}; chặn cảnh báo lúc này sẽ làm hỏng phép đo")
        matchers = [{"name": "host", "value": host.name}]
        if service is not None:  # nhãn service của cảnh báo lấy từ nhãn Prometheus, có thể khác tên trong danh mục
            matchers.append({"name": "service", "value": (service.prom_labels or {}).get("service", service.name)})
        try:
            sid = self.am.create_silence(matchers, start, end, user.username, COMMENT_PREFIX + reason)
        except AlertmanagerError as e:
            raise _unavailable(e) from None
        w = m.MaintenanceWindow(host_id=host.id, service_id=service.id if service else None, matchers=matchers,
                                starts_at=start, ends_at=end, reason=reason, silence_id=sid, created_by=user.id,
                                created_at=now)
        try:
            db.add(w)
            db.flush()
        except Exception:
            self.undo(sid)
            raise
        return w

    def undo(self, silence_id: str) -> None:
        """Bù trừ khi đã tạo silence mà không lưu được CSDL."""
        try:
            self.am.expire_silence(silence_id)
        except AlertmanagerError:
            log.exception("Không gỡ được silence %s sau khi lưu CSDL lỗi", silence_id)

    # ------------------------------------------------------------------ hủy
    def cancel(self, db: Session, user: m.User, maintenance_id: int) -> m.MaintenanceWindow:
        """Chưa commit (nơi gọi ghi audit cùng transaction)."""
        w = db.scalar(select(m.MaintenanceWindow).where(m.MaintenanceWindow.id == maintenance_id).with_for_update())
        if w is None:
            raise not_found("lịch bảo trì")
        now = self.clock.now()
        if state(w, now) not in ("scheduled", "active"):
            raise ApiError(409, "maintenance_not_active", "Lịch bảo trì đã hết hạn hoặc đã hủy")
        try:
            self.am.expire_silence(w.silence_id)
        except AlertmanagerError as e:
            raise _unavailable(e) from None
        w.cancelled_at, w.cancelled_by = now, user.id
        return w

    # ------------------------------------------------------------------ trạng thái silence
    def silence_states(self) -> dict[str, str] | None:
        try:
            return self.am.silence_states()
        except AlertmanagerError:
            return None

    # ------------------------------------------------------------------ đối soát
    def reconcile_due(self, db: Session, force: bool = False) -> int:
        """Đối soát các lịch đã kết thúc. Gọi ở đầu các trang đọc sự cố; bình thường chỉ tốn một truy vấn.

        Trả số đợt cảnh báo vừa được đánh dấu hết. Không ném lỗi: không đối soát được thì lần sau làm tiếp.
        """
        now = self.clock.now()
        w = m.MaintenanceWindow
        if not force and self._next_try is not None and now < self._next_try:
            return 0
        due = list(db.scalars(select(w.id).where(w.reconciled_at.is_(None),
                                                 or_(w.cancelled_at.is_not(None), w.ends_at <= now)).order_by(w.id)))
        if not due or not self._lock.acquire(blocking=False):
            return 0
        done = 0
        try:
            for wid in due:
                done += self._reconcile(db, wid)
            self._next_try = None
        except (AlertmanagerError, PrometheusError) as e:
            db.rollback()
            self._next_try = now + RETRY
            log.warning("Chưa đối soát được lịch bảo trì: %s", e)
        finally:
            self._lock.release()
        return done

    def _reconcile(self, db: Session, window_id: int) -> int:
        w = db.scalar(select(m.MaintenanceWindow).where(m.MaintenanceWindow.id == window_id).with_for_update())
        if w is None or w.reconciled_at is not None:
            db.rollback()
            return 0
        now = self.clock.now()
        labels = {x["name"]: x["value"] for x in w.matchers}
        stmt = select(m.AlertEpisode).where(m.AlertEpisode.status == "firing", m.AlertEpisode.host == labels["host"])
        if "service" in labels:
            stmt = stmt.where(m.AlertEpisode.service == labels["service"])
        episodes = list(db.scalars(stmt))
        done = 0
        if episodes:
            known = self.am.active_fingerprints(w.matchers)
            firing = {(r["metric"].get("alertname"), r["metric"].get("instance", ""))
                      for r in self.prom.query('ALERTS{alertstate="firing"}')}
            for ep in episodes:
                if ep.fingerprint not in known and (ep.alertname, ep.instance) not in firing:
                    resolve_hidden(db, ep, now, w.id)
                    done += 1
        w.reconciled_at = now
        db.commit()
        return done
