"""/api/maintenance — lịch bảo trì, chỉ admin (UC25, FR-P27, BR-15)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_admin
from app.core.errors import ApiError, not_found
from app.db import models as m
from app.schemas.common import Page, PageParams
from app.schemas.maintenance import Maintenance, MaintenanceCreate
from app.services import audit
from app.services import maintenance as svc

router = APIRouter(prefix="/api/maintenance", tags=["maintenance"])
STATES = {"scheduled", "active", "expired", "cancelled"}


def _service(request: Request) -> svc.MaintenanceService:
    return request.app.state.maintenance


def _out(db: Session, request: Request, rows: list[m.MaintenanceWindow]) -> list[Maintenance]:
    if not rows:
        return []
    now, states = request.app.state.clock.now(), _service(request).silence_states()
    users = dict(db.execute(select(m.User.id, m.User.username)).all())
    out = []
    for w in rows:
        st = svc.state(w, now)
        if states is None:
            silence = "unknown"
        else:  # Alertmanager dọn silence cũ sau vài ngày: lịch đã kết thúc mà không thấy là bình thường
            silence = states.get(w.silence_id) or ("missing" if st in ("scheduled", "active") else "expired")
        out.append(Maintenance(
            id=w.id, host=w.host.name, service=w.service.name if w.service else None, matchers=w.matchers,
            starts_at=w.starts_at, ends_at=w.ends_at, reason=w.reason, state=st, silence_id=w.silence_id,
            silence_state=silence, created_by=users.get(w.created_by, "?"), created_at=w.created_at,
            cancelled_by=users.get(w.cancelled_by), cancelled_at=w.cancelled_at, reconciled_at=w.reconciled_at))
    return out


@router.get("", response_model=Page[Maintenance])
def list_maintenance(request: Request, state: str | None = Query(None, description="Nhiều giá trị: scheduled,active"),
                     host: str | None = None, p: PageParams = Depends(), _: m.User = Depends(require_admin),
                     db: Session = Depends(get_db)) -> dict:
    _service(request).reconcile_due(db)
    stmt = select(m.MaintenanceWindow)
    if state:
        wanted = {s.strip() for s in state.split(",") if s.strip()}
        if not wanted or not wanted <= STATES:
            raise ApiError(422, "validation_error", "Dữ liệu không hợp lệ",
                           [{"field": "state", "message": f"Chỉ nhận {sorted(STATES)}", "type": "enum"}])
        now = request.app.state.clock.now()
        stmt = stmt.where(or_(*(svc.state_clause(s, now) for s in sorted(wanted))))
    if host:
        stmt = stmt.where(m.MaintenanceWindow.host_id.in_(select(m.Host.id).where(m.Host.name == host)))
    rows, total = p.apply(db, stmt.order_by(m.MaintenanceWindow.starts_at.desc(), m.MaintenanceWindow.id.desc()))
    return {"items": _out(db, request, rows), "total": total, "page": p.page, "page_size": p.page_size}


@router.post("", response_model=Maintenance, status_code=201)
def create_maintenance(body: MaintenanceCreate, request: Request, user: m.User = Depends(require_admin),
                       db: Session = Depends(get_db)) -> Maintenance:
    service = _service(request)
    w = service.create(db, user, **body.model_dump())
    sid = w.silence_id
    try:
        audit.record(db, request, "maintenance_create", user, "maintenance", w.id,
                     {"host": w.host.name, "service": w.service.name if w.service else None, "reason": w.reason,
                      "starts_at": w.starts_at.isoformat(), "ends_at": w.ends_at.isoformat(), "silence_id": sid})
        db.commit()
    except Exception:
        service.undo(sid)
        raise
    return _out(db, request, [w])[0]


@router.get("/{maintenance_id}", response_model=Maintenance)
def get_maintenance(maintenance_id: int, request: Request, _: m.User = Depends(require_admin),
                    db: Session = Depends(get_db)) -> Maintenance:
    _service(request).reconcile_due(db)
    w = db.get(m.MaintenanceWindow, maintenance_id)
    if w is None:
        raise not_found("lịch bảo trì")
    return _out(db, request, [w])[0]


@router.delete("/{maintenance_id}", response_model=Maintenance)
def cancel_maintenance(maintenance_id: int, request: Request, user: m.User = Depends(require_admin),
                       db: Session = Depends(get_db)) -> Maintenance:
    service = _service(request)
    w = service.cancel(db, user, maintenance_id)
    audit.record(db, request, "maintenance_cancel", user, "maintenance", w.id, {"host": w.host.name, "reason": w.reason})
    db.commit()
    service.reconcile_due(db, force=True)
    db.refresh(w)
    return _out(db, request, [w])[0]
