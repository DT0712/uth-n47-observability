"""/api/faults/*, /api/reports/fault-runs — chạy kịch bản lỗi (chỉ admin), xem kết quả, xuất báo cáo (UC16–UC18)."""

from __future__ import annotations

from datetime import datetime
from types import SimpleNamespace
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_admin, require_operator
from app.core.errors import ApiError, not_found
from app.db import models as m
from app.schemas.common import Page, PageParams
from app.schemas.faults import (
    EmergencyStop,
    LabLockIn,
    LabLockState,
    FaultRun,
    FaultRunCreate,
    FaultImpact,
    FaultRunDetail,
    FaultRunReport,
    FaultRunStep,
    FaultStats,
    FaultTimeline,
    FaultTemplate,
    FaultTemplateIn,
    FaultTemplatePatch,
    HostLock,
    HostLockRelease,
    HostLockReleased,
    MatchedAlert,
    StepsIn,
    StepsPreview,
)
from app.services import audit, reports
from app.services import fault_impact, fault_stats, run_report
from app.services import fault_templates as tpl
from app.services.fault_catalog import catalog

faults = APIRouter(prefix="/api/faults", tags=["faults"])
report = APIRouter(prefix="/api/reports", tags=["faults"])


def _runner(request: Request):
    return request.app.state.fault_runner


def _out(db: Session, run: m.FaultRun) -> FaultRun:
    user = db.get(m.User, run.requested_by)
    return FaultRun(id=run.id, scenario=run.scenario, host=run.target_host, params=run.params, status=run.status,
                    valid=run.valid, invalid_reasons=run.invalid_reasons, root_alert=run.root_alert,
                    expected_alerts=run.expected_alerts, requested_by=user.username if user else None,
                    requested_at=run.requested_at, injected_at=run.injected_at, recovered_at=run.recovered_at,
                    stop_reason=run.stop_reason, first_detection_s=run.first_detection_s,
                    root_detection_s=run.root_detection_s, root_resolved_s=run.root_resolved_s, error=run.error,
                    mode=run.mode, case=reports.case_name(run),
                    hosts=list(dict.fromkeys(s.host for s in run.steps)) or [run.target_host],
                    step_count=len(run.steps) or 1, template_id=run.template_id, abort_reason=run.abort_reason,
                    max_total_s=run.max_total_s, abort_code=run.abort_code, abort_at=run.abort_at,
                    abort_score=run.abort_score)


@faults.get("/scenarios")
def scenarios(request: Request, _: m.User = Depends(require_operator)) -> list[dict]:
    return catalog(request.app.state.settings.fault_max_duration_s, request.app.state.fault_simulated)


@faults.get("/preflight")
def preflight(request: Request, host: Literal["web", "db"], _: m.User = Depends(require_admin),
              db: Session = Depends(get_db)) -> dict:
    return _runner(request).preflight(db, host)


@faults.get("/runs", response_model=Page[FaultRun])
def list_runs(status: str | None = None, scenario: str | None = None, host: str | None = None, valid: bool | None = None,
              mode: Literal["measure", "explore"] | None = None, from_: datetime | None = Query(None, alias="from"),
              to: datetime | None = None, p: PageParams = Depends(), _: m.User = Depends(require_operator), db: Session = Depends(get_db)) -> dict:
    stmt = fault_stats.filter_runs(select(m.FaultRun), status=status, scenario=scenario, host=host, valid=valid, mode=mode,
                                   start=from_, end=to).order_by(m.FaultRun.requested_at.desc(), m.FaultRun.id.desc())
    rows, total = p.apply(db, stmt)
    return {"items": [_out(db, r) for r in rows], "total": total, "page": p.page, "page_size": p.page_size}


def _check_host_confirm(hosts: list[str], confirm: list[str] | None) -> None:
    """Lab thật: người gọi phải tự ghi đúng tên mọi máy sẽ bị gây lỗi. So khớp chính xác, thiếu hay thừa máy đều từ chối."""
    if confirm is not None and set(confirm) == set(hosts):
        return
    names = ", ".join(hosts)
    raise ApiError(422, "host_confirm_required", f"Lab thật: phải xác nhận đúng tên máy sẽ bị gây lỗi ({names})",
                   [{"field": "confirm_hosts", "message": f"Cần đúng: {names}",
                     "type": "missing" if confirm is None else "value_error"}])


@faults.post("/runs", response_model=FaultRun, status_code=202)
def create_run(body: FaultRunCreate, request: Request, user: m.User = Depends(require_admin),
               db: Session = Depends(get_db)) -> FaultRun:
    max_hold = request.app.state.settings.fault_max_duration_s
    template = None
    if body.template_id is not None:
        template = db.get(m.FaultTemplate, body.template_id)
        if template is None:
            raise not_found("mẫu kịch bản")
    old = None
    if body.rerun_of is not None:  # các bước lấy từ lần chạy cũ ở backend; vẫn qua đủ kiểm tra như lần chạy mới
        old = _run_or_404(db, body.rerun_of)
        if old.template_snapshot:  # giữ tên mẫu, dù mẫu đã bị sửa hoặc xóa
            snap = old.template_snapshot
            template = SimpleNamespace(id=old.template_id, name=snap["name"], version=snap["version"], steps=snap["steps"])
    source = ([{"scenario": s.scenario, "host": s.host, "params": dict(s.params), "start_after_s": s.start_after_s,
                "hold_s": s.hold_s} for s in old.steps] if old else template.steps if template else None)
    steps, mode = body.resolved(max_hold, source)
    if old and body.mode is None:
        mode = old.mode
    abort_score = (body.abort_score if "abort_score" in body.model_fields_set
                   else request.app.state.settings.fault_abort_score)
    before = db.scalar(select(func.max(m.FaultRun.id))) or 0
    rejected: dict = {}
    try:
        if not request.app.state.fault_simulated:
            try:
                _check_host_confirm(list(dict.fromkeys(s["host"] for s in steps)), body.confirm_hosts)
            except ApiError as e:
                rejected = {"reject_code": e.code, "confirm_hosts": body.confirm_hosts}
                raise
        run = _runner(request).start(db, user, steps, mode, body.stop_on_alert, body.linger_s, body.require_clean,
                                     body.note, max_hold, template, abort_score)
    finally:
        # Ghi nhật ký cả khi thất bại (ADR-0007: mọi lần chạy đều có audit)
        db.rollback()  # lỗi giữa chừng có thể để lại phiên dở; mọi thay đổi cần giữ đã được commit
        last = db.scalar(select(m.FaultRun).where(m.FaultRun.requested_by == user.id, m.FaultRun.id > before)
                         .order_by(m.FaultRun.id.desc()))
        first = steps[0]
        audit.record(db, request, "fault_start", user, "fault_run", last.id if last else None,
                     {"scenario": first["scenario"], "host": first["host"], "params": first["params"],
                      "hold_s": first["hold_s"], "mode": mode, "steps": steps, "template_id": body.template_id,
                      **({"rerun_of": body.rerun_of} if body.rerun_of is not None else {}),
                      "status": last.status if last else "rejected", **rejected})
        db.commit()
    return _out(db, run)


@faults.get("/runs/{run_id}", response_model=FaultRunDetail)
def get_run(run_id: int, _: m.User = Depends(require_operator), db: Session = Depends(get_db)) -> FaultRunDetail:
    return _detail(db, _run_or_404(db, run_id))


def _detail(db: Session, run: m.FaultRun) -> FaultRunDetail:
    matched = db.execute(select(m.FaultRunAlert, m.AlertEpisode).join(m.AlertEpisode).where(
        m.FaultRunAlert.fault_run_id == run.id).order_by(m.FaultRunAlert.delay_s)).all()
    idx = {s.id: s.idx for s in run.steps}
    return FaultRunDetail(
        **_out(db, run).model_dump(), hold_s=run.hold_s, note=run.note, vm_clock_offset_s=run.vm_clock_offset_s,
        eval_lag_s=run.eval_lag_s, config=run.config, stop_on_alert=run.stop_on_alert, linger_s=run.linger_s, template_snapshot=run.template_snapshot,
        alerts=[MatchedAlert(alert_episode_id=ep.id, alertname=ep.alertname, instance=ep.instance, role=a.role,
                             delay_s=a.delay_s, received_at=ep.first_received_at, step_idx=idx.get(a.step_id))
                for a, ep in matched],
        steps=[FaultRunStep.model_validate(s, from_attributes=True) for s in run.steps])


def _run_or_404(db: Session, run_id: int) -> m.FaultRun:
    run = db.get(m.FaultRun, run_id)
    if run is None:
        raise not_found("lần chạy")
    return run


@faults.get("/runs/{run_id}/impact", response_model=FaultImpact)
def run_impact(run_id: int, request: Request, _: m.User = Depends(require_operator),
               db: Session = Depends(get_db)) -> dict:
    """Ảnh hưởng so với baseline T0 − 5 phút và impact score. Prometheus lỗi → 200, metrics_available=false."""
    run = _run_or_404(db, run_id)
    return fault_impact.current(db, request.app.state.prometheus, run, request.app.state.clock.now())


@faults.get("/runs/{run_id}/timeline", response_model=FaultTimeline)
def run_timeline(run_id: int, request: Request, _: m.User = Depends(require_operator),
                 db: Session = Depends(get_db)) -> dict:
    """Dòng sự kiện của lần chạy (từ DB) và cảnh báo đang pending (đọc ALERTS khi còn hoạt động)."""
    run = _run_or_404(db, run_id)
    return fault_impact.timeline(db, request.app.state.prometheus, run, request.app.state.clock.now())


def _report(db: Session, request: Request, run_id: int) -> tuple[m.FaultRun, dict]:
    run = _run_or_404(db, run_id)
    if run.status not in run_report.FINISHED:
        raise ApiError(409, "fault_not_finished", "Lần chạy chưa kết thúc nên chưa có báo cáo")
    state = request.app.state
    return run, run_report.build(db, state.prometheus, run, state.clock.now())


@faults.get("/runs/{run_id}/report", response_model=FaultRunReport)
def get_run_report(run_id: int, request: Request, _: m.User = Depends(require_operator),
                   db: Session = Depends(get_db)) -> dict:
    """Báo cáo một lần chạy đã kết thúc, kèm 3–5 khuyến nghị sinh theo luật (services/run_report.py)."""
    run, data = _report(db, request, run_id)
    return {"run": _detail(db, run), **data}


@faults.get("/runs/{run_id}/report.md")
def download_run_report(run_id: int, request: Request, _: m.User = Depends(require_operator),
                        db: Session = Depends(get_db)) -> Response:
    run, data = _report(db, request, run_id)
    return Response(run_report.to_markdown(run, data), media_type="text/markdown; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="bao-cao-lan-chay-{run_id}.md"'})


@faults.get("/stats", response_model=FaultStats)
def run_stats(scenario: str | None = None, host: str | None = None, from_: datetime | None = Query(None, alias="from"),
              to: datetime | None = None, _: m.User = Depends(require_operator), db: Session = Depends(get_db)) -> dict:
    """Thống kê thời gian phát hiện. Chỉ tính lần chạy đo (measure) hợp lệ đã hoàn tất."""
    return fault_stats.stats(db, scenario=scenario, host=host, start=from_, end=to)


@faults.post("/runs/{run_id}/stop", response_model=FaultRun)
def stop_run(run_id: int, request: Request, user: m.User = Depends(require_admin), db: Session = Depends(get_db)) -> FaultRun:
    run = _runner(request).stop(db, run_id)
    audit.record(db, request, "fault_stop", user, "fault_run", run.id, {"host": run.target_host})
    db.commit()
    return _out(db, run)


@faults.post("/emergency-stop", response_model=EmergencyStop)
def emergency_stop(request: Request, user: m.User = Depends(require_admin), db: Session = Depends(get_db)) -> dict:
    """Gỡ mọi lỗi trên mọi VM và dừng mọi lần chạy. Luôn trả 200 kèm kết quả từng VM (VM không trả lời: ok=false)."""
    result = _runner(request).emergency_stop(db)
    audit.record(db, request, "fault_emergency_stop", user, "fault_run", None, result)
    db.commit()
    return result


def _lab_lock(db: Session) -> LabLockState:
    lab = db.get(m.LabLock, 1)
    if lab is None:
        return LabLockState(locked=False)
    user = db.get(m.User, lab.locked_by) if lab.locked_by else None
    return LabLockState(locked=True, reason=lab.reason, locked_by=user.username if user else None, locked_at=lab.locked_at)


@faults.get("/lab-lock", response_model=LabLockState)
def get_lab_lock(_: m.User = Depends(require_operator), db: Session = Depends(get_db)) -> LabLockState:
    return _lab_lock(db)


@faults.put("/lab-lock", response_model=LabLockState)
def set_lab_lock(body: LabLockIn, request: Request, user: m.User = Depends(require_admin),
                 db: Session = Depends(get_db)) -> LabLockState:
    """Khóa lab khi đo baseline: chặn lần chạy MỚI; lần đang chạy không bị dừng."""
    lab = db.get(m.LabLock, 1)
    changed = body.locked or lab is not None
    if body.locked and lab is None:
        db.add(m.LabLock(id=1, reason=body.reason, locked_by=user.id, locked_at=request.app.state.clock.now()))
    elif body.locked:
        lab.reason = body.reason
    elif lab is not None:
        db.delete(lab)
    if changed:
        audit.record(db, request, "lab_lock" if body.locked else "lab_unlock", user, "lab", None,
                     {"reason": body.reason} if body.reason else None)
    db.commit()
    return _lab_lock(db)


@faults.get("/locks", response_model=list[HostLock])
def list_locks(_: m.User = Depends(require_admin), db: Session = Depends(get_db)) -> list[HostLock]:
    rows = db.execute(select(m.FaultHostLock, m.FaultRun).join(m.FaultRun).order_by(m.FaultHostLock.host)).all()
    return [HostLock(host=lk.host, fault_run_id=run.id, run_status=run.status, case=reports.case_name(run),
                     locked_at=lk.locked_at) for lk, run in rows]


@faults.post("/locks/{host}/release", response_model=HostLockReleased)
def release_lock(host: Literal["web", "db"], body: HostLockRelease, request: Request, user: m.User = Depends(require_admin),
                 db: Session = Depends(get_db)) -> HostLockReleased:
    """Nhả khóa bằng tay (VM không trả lời). Phải gõ lại đúng tên máy vào `confirm`."""
    if body.confirm != host:
        raise ApiError(422, "validation_error", "Dữ liệu không hợp lệ",
                       [{"field": "confirm", "message": f"Gõ đúng tên máy '{host}' để xác nhận", "type": "value_error"}])
    run, cut = _runner(request).release_by_hand(db, host, body.reason)
    audit.record(db, request, "fault_unlock", user, "fault_run", run.id if run else None,
                 {"host": host, "reason": body.reason, "steps": [i + 1 for i in cut], "run_status": run.status if run else None})
    db.commit()
    return HostLockReleased(host=host, fault_run_id=run.id if run else None, run_status=run.status if run else None,
                            cut_steps=[i + 1 for i in cut])


@report.get("/fault-runs")
def fault_run_report(request: Request, format: Literal["csv", "md"], from_: datetime | None = Query(None, alias="from"),  # noqa: A002
                     to: datetime | None = None, scenario: str | None = None, host: str | None = None,
                     valid_only: bool = True, valid: bool | None = None,
                     mode: Literal["measure", "explore", "all"] = "measure", status: str = "completed",
                     extended: bool = False,
                     _: m.User = Depends(require_admin), db: Session = Depends(get_db)) -> Response:
    """Không gửi gì thêm: lần chạy đo hợp lệ đã hoàn tất (như trước GĐ5). mode/status = "all": không lọc.
    extended: CSV thêm cột abort_reason, mode, status ở cuối."""
    data = reports.rows(db, start=from_, end=to, scenario=scenario, host=host, valid=True if valid_only else valid,
                        mode=None if mode == "all" else mode, status=None if status == "all" else status)
    now = request.app.state.clock.now()
    stamp = now.strftime("%Y%m%d-%H%M%S")
    if format == "csv":
        body, media = reports.to_csv(data, extended), "text/csv; charset=utf-8"
    else:
        body, media = reports.to_markdown(data, now), "text/markdown; charset=utf-8"
    return Response(body, media_type=media,
                    headers={"Content-Disposition": f'attachment; filename="thoi-gian-phat-hien-{stamp}.{format}"'})


# ------------------------------------------------------------------ mẫu kịch bản (thư viện)
def _tpl_out(db: Session, t: m.FaultTemplate, max_hold: int) -> FaultTemplate:
    user = db.get(m.User, t.created_by) if t.created_by else None
    return FaultTemplate(id=t.id, name=t.name, description=t.description, tags=t.tags, steps=t.steps,
                         is_builtin=t.is_builtin, version=t.version, created_by=user.username if user else None,
                         created_at=t.created_at, updated_at=t.updated_at, preview=tpl.safe_preview(t.steps, max_hold))


def _editable(db: Session, template_id: int) -> m.FaultTemplate:
    t = db.get(m.FaultTemplate, template_id)
    if t is None:
        raise not_found("mẫu kịch bản")
    if t.is_builtin:
        raise ApiError(409, "template_builtin", "Mẫu dựng sẵn không sửa/xóa được; hãy nhân bản rồi sửa bản sao")
    return t


@faults.get("/templates", response_model=list[FaultTemplate])
def list_templates(request: Request, _: m.User = Depends(require_operator),
                   db: Session = Depends(get_db)) -> list[FaultTemplate]:
    rows = db.scalars(select(m.FaultTemplate).order_by(m.FaultTemplate.is_builtin.desc(), m.FaultTemplate.name)).all()
    return [_tpl_out(db, t, request.app.state.settings.fault_max_duration_s) for t in rows]


@faults.post("/templates/validate", response_model=StepsPreview)
def validate_steps(body: StepsIn, request: Request, _: m.User = Depends(require_admin)) -> dict:
    """Kiểm khô (không đụng VM, không ghi gì): lỗi 422 trỏ đúng trường steps.<i>.<trường>."""
    return tpl.preview([s.model_dump() for s in body.steps], request.app.state.settings.fault_max_duration_s)


@faults.get("/templates/{template_id}", response_model=FaultTemplate)
def get_template(template_id: int, request: Request, _: m.User = Depends(require_operator),
                 db: Session = Depends(get_db)) -> FaultTemplate:
    t = db.get(m.FaultTemplate, template_id)
    if t is None:
        raise not_found("mẫu kịch bản")
    return _tpl_out(db, t, request.app.state.settings.fault_max_duration_s)


@faults.post("/templates", response_model=FaultTemplate, status_code=201)
def create_template(body: FaultTemplateIn, request: Request, user: m.User = Depends(require_admin),
                    db: Session = Depends(get_db)) -> FaultTemplate:
    max_hold = request.app.state.settings.fault_max_duration_s
    steps = [s.model_dump() for s in body.steps]
    tpl.preview(steps, max_hold)
    now = request.app.state.clock.now()
    t = m.FaultTemplate(name=body.name, description=body.description, tags=body.tags, steps=steps, is_builtin=False,
                        version=1, created_by=user.id, created_at=now, updated_at=now)
    db.add(t)
    db.flush()
    audit.record(db, request, "template_create", user, "fault_template", t.id, {"name": t.name, "steps": len(steps)})
    db.commit()
    return _tpl_out(db, t, max_hold)


@faults.patch("/templates/{template_id}", response_model=FaultTemplate)
def update_template(template_id: int, body: FaultTemplatePatch, request: Request, user: m.User = Depends(require_admin),
                    db: Session = Depends(get_db)) -> FaultTemplate:
    max_hold = request.app.state.settings.fault_max_duration_s
    t = _editable(db, template_id)
    data = body.model_dump(exclude_unset=True)
    if "name" in data:
        if not (data["name"] or "").strip():
            raise ApiError(422, "validation_error", "Dữ liệu không hợp lệ",
                           [{"field": "name", "message": "Tên mẫu không được để trống", "type": "value_error"}])
        t.name = data["name"].strip()
    if "description" in data:
        t.description = data["description"]
    if "tags" in data:
        t.tags = list(dict.fromkeys(x.strip()[:32] for x in data["tags"] or [] if x.strip()))
    if "steps" in data:
        steps = [s.model_dump() for s in body.steps or []]
        tpl.preview(steps, max_hold)
        t.steps = steps
    t.version, t.updated_at = t.version + 1, request.app.state.clock.now()
    audit.record(db, request, "template_update", user, "fault_template", t.id, {"fields": sorted(data)})
    db.commit()
    return _tpl_out(db, t, max_hold)


@faults.delete("/templates/{template_id}", status_code=204)
def delete_template(template_id: int, request: Request, user: m.User = Depends(require_admin),
                    db: Session = Depends(get_db)) -> Response:
    t = _editable(db, template_id)
    audit.record(db, request, "template_delete", user, "fault_template", t.id, {"name": t.name})
    db.delete(t)  # lần chạy từ mẫu này giữ template_snapshot; template_id thành NULL
    db.commit()
    return Response(status_code=204)
