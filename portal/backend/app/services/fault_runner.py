"""Vòng đời một lần chạy kịch bản lỗi và tính thời gian phát hiện (UC16, UC17; BR-05, BR-06, BR-07; NFR-07, NFR-08).

Theo docs/02-thiet-ke/so-do-tuan-tu.md (luồng 5, 6) và cùng cách tính với tools/fault.py + tools/detection_time.py.

Một lần chạy gồm các BƯỚC (fault_run_steps), mỗi bước gây một lỗi cơ bản trên một máy, bắt đầu sau start_after_s kể từ
lúc tạo lần chạy:
  - measure: đúng 1 bước, bắt đầu ngay; hành vi và cách tính giữ nguyên như trước khi có nhiều bước (tính vào thống kê);
  - explore: nhiều bước/nhiều máy; mỗi bước có thời gian phát hiện riêng, lần chạy KHÔNG tính vào thống kê.

Vòng đời một bước:
  pending    -> tới giờ: gửi "<kịch bản> start duration=hold+60 ..." tới VM
  running    -> T0 của bước = started_ts (đồng hồ VM) − độ lệch đồng hồ VM↔monitor; chờ cảnh báo (hook từ webhook)
  recovering -> đã gửi "stop" (nhận cảnh báo gốc + linger, hết hold_s, hoặc admin dừng); chờ resolved của cảnh báo gốc
  done       -> tính thời gian phát hiện của bước; failed/cancelled khi có sự cố hoặc bị hủy
Lần chạy: running khi còn bước pending/running, recovering khi mọi bước đã gỡ, completed khi mọi bước kết thúc.
T1 = lúc backend nhận webhook (alert_episodes.first_received_at), cùng đồng hồ monitor với T0.

Máy dùng trong lần chạy được khóa (fault_host_locks) suốt lần chạy và nhả khi lần chạy kết thúc (BR-06 mở rộng).
Mỗi thao tác với VM được commit ngay sau khi thành công, để lỗi ở bước sau không làm mất trạng thái đã đổi trên VM.

Cơ chế an toàn (GĐ4 nâng cấp):
  - tự hủy có đếm ngược (abort_code, abort_at, abort_reason; điều kiện hết thì bỏ đếm ngược). MỌI lần chạy: mất Prometheus
    quá prom_lost_s, vượt max_total_s. CHỈ explore: điểm ảnh hưởng ≥ abort_score, cảnh báo critical trên máy ngoài phạm vi;
    hai điều kiện này bị bỏ qua khi có lần chạy khác trùng thời gian (điểm tính chung toàn lab, không quy được cho ai);
    measure không bao giờ bị hủy theo ảnh hưởng để không làm sai T0/T1;
  - dừng khẩn cấp: gọi "recover" song song trên mọi VM rồi mới cập nhật lần chạy; VM không trả lời thì tick thử lại;
  - thời gian nghỉ giữa hai lần chạy trên cùng máy (cooldown_s); khóa lab (bảng lab_lock) chặn lần chạy mới.
Lần chạy bị hủy có stop_reason = abort_code và valid = false.

tick() được gọi định kỳ (luồng nền mỗi 2 s trong container; test gọi tay với đồng hồ giả).
"""

from __future__ import annotations

import logging
import math
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import Clock
from app.core.errors import ApiError
from app.db import models as m
from app.services import fault_catalog as cat
from app.services import audit, fault_impact, reports
from app.services.maintenance import hosts_in_maintenance
from app.services.fault_ssh import FaultSSH, FaultSSHError
from app.services.lab_checks import EVAL_LAG_LIMIT_S, LabChecksAPI
from app.services.prometheus import PrometheusAPI, PrometheusError

log = logging.getLogger(__name__)
NOTIFY_DELAY_LIMIT_S = 6.0  # cảnh báo gốc tới Alertmanager->portal chậm hơn group_wait+1 s: luật đánh giá trễ (SC-04)
STEP_DONE = ("done", "failed", "cancelled")
IMPACT_EVERY_S = 15.0     # tính lại điểm ảnh hưởng mỗi chu kỳ scrape
OVERTIME_GRACE_S = 30.0   # bước cuối hết giữ đúng max_total_s: chỉ coi là vượt khi quá thêm ngần này
SNAPSHOT_EVERY_S = 15.0   # thử chốt số liệu ảnh hưởng mỗi chu kỳ scrape
SNAPSHOT_RETRY_MAX_S = 300.0  # Prometheus không phản hồi: giãn dần 15, 30, 60... tới ngần này, trong suốt thời hạn lưu
NO_DATA_AFTER_S = 3600.0  # Prometheus trả lời mà không có số liệu nào, quá ngần này sau khi gỡ lỗi thì kết luận "không có số liệu"
SNAPSHOT_BATCH = 20       # số lần chạy chốt tối đa mỗi lượt, để không chặn việc gỡ lỗi đúng hạn
EMERGENCY = "emergency_stop"
ABORT_CODES = ("prometheus_lost", "overtime", "impact_high", "unrelated_critical", EMERGENCY)
Verdict = tuple[str, str]  # (abort_code, lý do)


def _ts(dt: datetime | None) -> float | None:
    return dt.timestamp() if dt else None


def _dt(ts: float) -> datetime:
    t = datetime.fromtimestamp(ts, tz=timezone.utc)
    return t.replace(microsecond=t.microsecond // 1000 * 1000)


def _plan(step: m.FaultRunStep) -> cat.Plan:
    """Dựng lại lệnh VM của bước từ dữ liệu đã lưu (đã kiểm khi tạo)."""
    return cat.Plan(step.scenario, step.host, step.params, step.root_alert, tuple(step.expected_alerts),
                    step.match_labels, step.vm_duration_s)


class FaultRunner:
    def __init__(self, ssh: FaultSSH, checks: LabChecksAPI, clock: Clock, session_factory, resolve_wait_s: float = 180,
                 tick_s: float = 2.0, *, prom: PrometheusAPI | None = None, prom_lost_s: float = 60,
                 abort_countdown_s: float = 15, cooldown_s: float = 60) -> None:
        self.ssh, self.checks, self.clock, self.Session = ssh, checks, clock, session_factory
        self.resolve_wait_s, self.tick_s = resolve_wait_s, tick_s
        self.prom, self.prom_lost_s = prom, prom_lost_s
        self.abort_countdown_s, self.cooldown_s = abort_countdown_s, cooldown_s
        self._prom_lost_since: datetime | None = None
        self._impact: dict[int, tuple[datetime, Verdict | None]] = {}  # lần chạy -> (lúc tính, kết luận)
        self._snapshot_next: datetime | None = None  # chưa tới lúc này thì chưa thử chốt lại
        self._snapshot_wait = SNAPSHOT_EVERY_S
        self._halt = threading.Event()  # đang dừng khẩn cấp: không gây thêm lỗi nào
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    # ------------------------------------------------------------------ khóa máy
    @staticmethod
    def active_run_on(db: Session, host: str) -> int | None:
        """Lần chạy đang hoạt động giữ khóa máy này (migration đã tạo khóa cho mọi lần chạy cũ còn hoạt động)."""
        return db.scalar(select(m.FaultHostLock.fault_run_id).join(m.FaultRun).where(
            m.FaultHostLock.host == host, m.FaultRun.status.in_(m.FAULT_RUN_ACTIVE)))

    def release_by_hand(self, db: Session, host: str, reason: str) -> tuple[m.FaultRun | None, list[int]]:
        """Admin nhả khóa máy khi VM không trả lời (không gỡ được lỗi qua SSH). Không gọi VM: các bước chưa xong trên máy
        này thành failed/cancelled, lần chạy mất hiệu lực; còn bước trên máy khác thì lần chạy tiếp tục, hết thì kết thúc
        failed. Trả (lần chạy giữ khóa, idx các bước bị cắt). Lỗi trên VM (nếu còn) tự gỡ khi hết duration."""
        with self._lock:
            lock = db.get(m.FaultHostLock, host)
            if lock is None:
                raise ApiError(404, "not_found", f"Máy {host} không bị khóa")
            run = db.get(m.FaultRun, lock.fault_run_id)
            db.delete(lock)
            cut: list[int] = []
            if run is not None and run.status in m.FAULT_RUN_ACTIVE:
                now = self.clock.now()
                note = f"Khóa {host} được nhả bằng tay: không xác nhận được đã gỡ lỗi trên VM ({reason})"
                for step in run.steps:
                    if step.host != host or step.status in STEP_DONE:
                        continue
                    cut.append(step.idx)
                    if step.status == "pending":
                        step.status, step.stop_reason = "cancelled", "manual_unlock"
                    else:
                        step.status, step.error = "failed", note
                        step.stop_reason = step.stop_reason or "manual_unlock"
                        step.recovered_at = step.recovered_at or now
                run.valid = False
                run.invalid_reasons = [*run.invalid_reasons, note]
                if all(s.status in STEP_DONE for s in run.steps):
                    self._sync_times(run)
                    run.recovered_at = run.recovered_at or now
                    run.abort_reason, run.stop_reason = "manual_unlock", run.stop_reason or "manual_unlock"
                    self._terminate(db, run, "failed")
            db.flush()
            return run, cut

    @staticmethod
    def _release(db: Session, run: m.FaultRun) -> None:
        db.execute(delete(m.FaultHostLock).where(m.FaultHostLock.fault_run_id == run.id))

    def _terminate(self, db: Session, run: m.FaultRun, status: str) -> None:
        run.status = status
        self._release(db, run)

    # ------------------------------------------------------------------ kiểm điều kiện đo
    def cooldown_left(self, db: Session, host: str) -> int:
        """Số giây còn phải nghỉ trên máy này, tính từ lúc gỡ lỗi gần nhất."""
        last = db.scalar(select(func.max(m.FaultRunStep.recovered_at)).where(m.FaultRunStep.host == host))
        if last is None:
            return 0
        return max(0, math.ceil(self.cooldown_s - (self.clock.now() - last).total_seconds()))

    def _baseline_warnings(self, db: Session) -> list[str]:
        """Lần chạy gần nhất trên lab (máy nào cũng tính, chỉ số ảnh hưởng là của toàn lab) kết thúc chưa đủ 5 phút. Chỉ để báo:
        không liên quan thời gian phát hiện nên không chặn và không làm lần chạy mất hợp lệ."""
        now = self.clock.now()
        text = "% thay đổi trong phần Ảnh hưởng có thể sai"
        active = db.scalar(select(func.max(m.FaultRun.id)).where(m.FaultRun.status.in_(m.FAULT_RUN_ACTIVE),
                                                                 m.FaultRun.injected_at.is_not(None)))
        if active is not None:
            return [f"Lần chạy #{active} trên lab chưa kết thúc: {text}"]
        recent = db.scalars(select(m.FaultRun).where(
            m.FaultRun.injected_at.is_not(None),
            or_(m.FaultRun.recovered_at.is_(None),
                m.FaultRun.recovered_at > now - timedelta(seconds=fault_impact.BASELINE_S)))).all()
        ended = [(at, run.id) for run in recent if (at := fault_impact.ended_at(run)) is not None]
        if not ended:
            return []
        at, run_id = max(ended)
        left = math.ceil(fault_impact.BASELINE_S - (now - at).total_seconds())
        return [f"Lần chạy #{run_id} kết thúc chưa đủ 5 phút: {text}. Nên chờ thêm {left} s"] if left > 0 else []

    def preflight(self, db: Session, host: str) -> dict[str, Any]:
        """Danh sách kiểm tra (checks). blocking: không đạt thì không cho chạy; còn lại: vẫn chạy nhưng valid=false.
        warnings: chỉ để báo, không ảnh hưởng clean, reasons hay valid."""
        checks: list[dict[str, Any]] = []
        reasons: list[str] = []

        def add(key: str, label: str, problems: list[str], ok_text: str, blocking: bool = False) -> None:
            checks.append({"key": key, "label": label, "ok": not problems, "blocking": blocking,
                           "detail": "; ".join(problems) or ok_text})
            reasons.extend(problems)

        lab = db.get(m.LabLock, 1)
        add("lab_lock", "Lab không bị khóa", [f"Lab đang bị khóa: {lab.reason}"] if lab else [], "đang mở", True)
        active = self.active_run_on(db, host)
        add("host_free", f"Máy {host} rảnh", [f"VM {host} đang có lần chạy #{active}"] if active else [],
            "không có lần chạy nào", True)
        left = 0 if active else self.cooldown_left(db, host)
        add("cooldown", "Đã qua thời gian nghỉ", [f"VM {host} vừa gỡ lỗi, nghỉ thêm {left} s"] if left else [],
            f"cần {self.cooldown_s:.0f} s từ lần gỡ lỗi gần nhất", True)
        # BR-15: cảnh báo của máy đang bảo trì bị silence nên không đo được; vẫn cho chạy nhưng lần đo không hợp lệ
        in_maintenance = host in hosts_in_maintenance(db, self.clock.now())
        add("maintenance", "Máy không trong lịch bảo trì",
            [f"Máy {host} đang bảo trì, cảnh báo bị chặn nên không đo được (BR-15)"] if in_maintenance else [],
            "không có lịch bảo trì đang hiệu lực")
        lag = self.checks.eval_lag()
        add("eval_lag", "Prometheus đánh giá luật kịp giờ",
            [f"Prometheus đánh giá luật trễ {'không rõ' if lag is None else f'{lag:.1f}s'} "
             "(khởi động lại Prometheus, xem SC-04)"] if lag is None or abs(lag) > EVAL_LAG_LIMIT_S else [],
            f"trễ {lag:.3f} s" if lag is not None else "")
        problem = self.checks.clock_problem(host)
        offset = self.checks.clock_offset(host)
        add("clock", f"Đồng hồ {host} khớp monitor", [problem] if problem else [],
            "ổn định" if offset is None else f"lệch {offset:.3f} s")
        add("alerts", "Không có cảnh báo đang hoạt động",
            [f"Cảnh báo đang hoạt động: {a}" for a in self.checks.active_alerts()], "không có")
        return {"host": host, "clean": not reasons, "reasons": reasons, "eval_lag_s": lag, "vm_clock_offset_s": offset,
                "active_run_id": active, "cooldown_left_s": left, "checks": checks,
                "warnings": self._baseline_warnings(db)}

    # ------------------------------------------------------------------ bắt đầu
    def start(self, db: Session, user: m.User, steps: list[dict[str, Any]], mode: str, stop_on_alert: bool,
              linger_s: int, require_clean: bool, note: str | None, max_hold_s: int = 840,
              template: m.FaultTemplate | None = None, abort_score: int | None = None) -> m.FaultRun:
        plans = cat.plan_steps(steps, mode, max_hold_s)  # type: ignore[arg-type]
        hosts = list(dict.fromkeys(s.plan.host for s in plans))
        pre = {h: self.preflight(db, h) for h in hosts}
        self._check_lab_lock(db)
        for h in hosts:
            if pre[h]["active_run_id"]:
                raise ApiError(409, "fault_host_busy", f"VM {h} đang có lần chạy #{pre[h]['active_run_id']} (BR-06)")
            if pre[h]["cooldown_left_s"]:
                raise ApiError(409, "fault_cooldown", f"VM {h} vừa gỡ lỗi: chờ thêm {pre[h]['cooldown_left_s']} s để chỉ số "
                               "và cảnh báo của lần trước hết hẳn")
        reasons = list(dict.fromkeys(
            r if len(hosts) == 1 else f"{h}: {r}" for h in hosts for r in pre[h]["reasons"]))
        if require_clean and reasons:
            raise ApiError(409, "fault_preflight_failed", "Điều kiện đo chưa đạt: " + "; ".join(reasons))

        first = plans[0].plan
        total = max(s.end_s for s in plans)
        expected = list(dict.fromkeys(a for s in plans for a in s.plan.expected))
        now = self.clock.now()
        run = m.FaultRun(scenario=first.scenario, target_host=first.host, params=first.params,
                         hold_s=plans[0].hold_s if mode == "measure" else total, stop_on_alert=stop_on_alert,
                         linger_s=linger_s, root_alert=first.root_alert, expected_alerts=expected, status="pending",
                         valid=not reasons, invalid_reasons=reasons, note=note, requested_by=user.id, requested_at=now,
                         eval_lag_s=pre[first.host]["eval_lag_s"], vm_clock_offset_s=pre[first.host]["vm_clock_offset_s"],
                         config={**cat.LAB_CONFIG, "for_s": cat.ALERT_FOR_S.get(first.root_alert),
                                 "match_labels": first.match_labels, "vm_duration_s": first.vm_duration},
                         mode=mode, max_total_s=total, abort_score=abort_score if mode == "explore" else None,
                         template_id=template.id if template else None,
                         template_snapshot=({"id": template.id, "name": template.name, "version": template.version,
                                             "steps": template.steps} if template else None))
        run.steps = [m.FaultRunStep(
            idx=s.idx, scenario=s.plan.scenario, host=s.plan.host, params=s.plan.params, start_after_s=s.start_after_s,
            hold_s=s.hold_s, root_alert=s.plan.root_alert, expected_alerts=list(s.plan.expected),
            match_labels=s.plan.match_labels, vm_duration_s=s.plan.vm_duration, status="pending",
            vm_clock_offset_s=pre[s.plan.host]["vm_clock_offset_s"]) for s in plans]
        with self._lock:  # không chen với tick và dừng khẩn cấp
            if self._halt.is_set():
                raise ApiError(409, "emergency_in_progress", "Đang dừng khẩn cấp tất cả, chưa chạy được")
            return self._launch(db, run, hosts, now)

    @staticmethod
    def _check_lab_lock(db: Session) -> None:
        lab = db.get(m.LabLock, 1, populate_existing=True)
        if lab is not None:
            raise ApiError(409, "lab_locked", f"Lab đang bị khóa, không chạy kịch bản lỗi được: {lab.reason}")

    def _launch(self, db: Session, run: m.FaultRun, hosts: list[str], now: datetime) -> m.FaultRun:
        # Khóa máy treo lại do lần chạy đã kết thúc mà chưa nhả (không nên xảy ra): dọn trước khi khóa
        self.release_orphan_locks(db)
        db.add(run)
        try:
            db.flush()
            db.add_all([m.FaultHostLock(host=h, fault_run_id=run.id, locked_at=now) for h in hosts])
            db.commit()  # khóa chính theo máy + unique index: hai admin cùng bấm thì chỉ một lần chạy được tạo (BR-06)
        except IntegrityError:
            db.rollback()
            raise ApiError(409, "fault_host_busy", f"VM {', '.join(hosts)} đang có lần chạy khác (BR-06)") from None

        for step in run.steps:
            if step.start_after_s > 0:
                continue
            try:
                self._inject(db, run, step)
            except FaultSSHError as e:
                self._abort_start(db, run, step, e)
                if e.unreachable:
                    raise ApiError(503, "vm_unreachable", f"Không gọi được VM {step.host}: {e}") from None
                code = "fault_host_busy" if e.code == 3 else "fault_vm_refused"
                raise ApiError(409, code, f"VM {step.host} từ chối: {e}") from None
        run.status = "running"
        db.commit()
        return run

    def _abort_start(self, db: Session, run: m.FaultRun, failed: m.FaultRunStep, e: FaultSSHError) -> None:
        """Bước bắt đầu ngay bị lỗi: cả lần chạy thất bại; gỡ các bước đã gây (VM vẫn tự gỡ khi hết duration)."""
        failed.status, failed.error = "failed", str(e)
        if e.unreachable:  # không biết lỗi đã gây chưa: gỡ cho chắc
            try:
                self.ssh.call(failed.host, _plan(failed).command("stop"))
            except FaultSSHError:
                pass
        for step in run.steps:
            if step.status == "running":
                try:
                    self._stop_step(run, step, "start_failed")
                    step.status = "cancelled"
                except FaultSSHError:
                    step.status, step.error = "failed", "không gỡ được sau khi bước khác lỗi; VM tự gỡ khi hết duration"
            elif step.status == "pending":
                step.status = "cancelled"
        run.error, run.valid = str(e), False
        self._sync_times(run)
        self._terminate(db, run, "failed")
        db.commit()

    # ------------------------------------------------------------------ gây / gỡ một bước
    def _inject(self, db: Session, run: m.FaultRun, step: m.FaultRunStep) -> None:
        started = self.ssh.call(step.host, _plan(step).command("start"))
        offset = step.vm_clock_offset_s or 0.0
        step.injected_at_vm = _dt(float(started["started_ts"]))
        step.injected_at = _dt(float(started["started_ts"]) - offset)
        step.status = "running"
        self._sync_times(run)
        if step.idx == 0 and run.mode == "measure":
            run.injected_at_vm = step.injected_at_vm
        db.commit()

    def _stop_step(self, run: m.FaultRun, step: m.FaultRunStep, reason: str) -> None:
        res = self.ssh.call(step.host, _plan(step).command("stop"))
        vm_ts = res.get("ts")
        step.recovered_at = _dt(float(vm_ts) - (step.vm_clock_offset_s or 0.0)) if vm_ts else self.clock.now()
        step.status, step.stop_reason = "recovering", reason

    @staticmethod
    def _sync_times(run: m.FaultRun) -> None:
        """T0 của lần chạy = lúc gây lỗi sớm nhất; lúc gỡ = lúc gỡ muộn nhất khi mọi bước đã gỡ."""
        injected = [s.injected_at for s in run.steps if s.injected_at]
        run.injected_at = min(injected) if injected else None
        if all(s.status not in ("pending", "running") for s in run.steps):
            recovered = [s.recovered_at for s in run.steps if s.recovered_at]
            run.recovered_at = max(recovered) if recovered else run.recovered_at

    # ------------------------------------------------------------------ dừng (admin)
    def stop(self, db: Session, run_id: int) -> m.FaultRun:
        with self._lock:
            run = db.get(m.FaultRun, run_id)
            if run is None:
                raise ApiError(404, "not_found", "Không tìm thấy lần chạy")
            if run.status != "running":
                raise ApiError(409, "fault_not_running", "Chỉ dừng được lần chạy đang ở trạng thái running")
            failed: list[str] = []
            for step in run.steps:
                if step.status == "pending":
                    step.status, step.stop_reason = "cancelled", "admin_stopped"
                elif step.status == "running":
                    try:
                        self._stop_step(run, step, "admin_stopped")
                    except FaultSSHError as e:
                        failed.append(f"{step.host}: {e}")
                db.commit()
            if failed:
                raise ApiError(503, "vm_unreachable", f"Không gỡ được lỗi trên {'; '.join(failed)}")
            run.status = "recovering"
            if not self._aborting(run):
                self._clear_abort(run)
                run.stop_reason = "admin_stopped"
            self._sync_times(run)
            db.commit()
            return run

    # ------------------------------------------------------------------ tự hủy, dừng khẩn cấp
    @staticmethod
    def _aborting(run: m.FaultRun) -> bool:
        """Đã bắt đầu hủy (có thể còn bước chưa gỡ được vì VM không trả lời): không quay lại được nữa."""
        return run.abort_code is not None and run.stop_reason == run.abort_code

    @staticmethod
    def _clear_abort(run: m.FaultRun) -> None:
        run.abort_code = run.abort_at = run.abort_reason = None

    def _prom_ready(self) -> bool:
        try:
            return self.prom is None or bool(self.prom.ready())
        except Exception:
            return False

    def _impact_verdict(self, db: Session, run: m.FaultRun, now: datetime) -> Verdict | None:
        """Điều kiện tự hủy theo mức ảnh hưởng; chỉ gọi cho explore."""
        if fault_impact.overlapping_runs(db, run, now):
            self._impact.pop(run.id, None)
            return None
        hosts = {s.host for s in run.steps}
        episodes = db.scalars(select(m.AlertEpisode).join(m.FaultRunAlert).where(
            m.FaultRunAlert.fault_run_id == run.id, m.FaultRunAlert.role == "unrelated",
            m.AlertEpisode.severity == "critical", m.AlertEpisode.status == "firing")).all()
        for ep in episodes:
            if ep.host and ep.host not in hosts:
                return "unrelated_critical", (f"Cảnh báo critical {ep.alertname} trên {ep.host}, ngoài phạm vi lần chạy "
                                              f"({', '.join(sorted(hosts))})")
        if run.abort_score is None or self.prom is None or run.injected_at is None:
            return None
        at, verdict = self._impact.get(run.id, (None, None))
        if at is not None and (now - at).total_seconds() < IMPACT_EVERY_S:
            return verdict
        d = fault_impact.impact(db, self.prom, run, now)
        if d["score"] is not None:  # không đọc được Prometheus: giữ kết luận gần nhất
            why = f" ({'; '.join(d['floor_reasons'])})" if d["floor_reasons"] else ""
            verdict = ("impact_high", f"Điểm ảnh hưởng người dùng {d['score']:.0f} ≥ ngưỡng {run.abort_score}{why}"
                       ) if d["score"] >= run.abort_score else None
        self._impact[run.id] = (now, verdict)
        return verdict

    def _observe(self) -> dict[int, Verdict]:
        """Lần chạy nào đang có điều kiện tự hủy. Gọi NGOÀI khóa: truy vấn Prometheus chậm không được cản dừng khẩn cấp."""
        with self.Session() as db:
            now = self.clock.now()
            runs = db.scalars(select(m.FaultRun).where(m.FaultRun.status == "running")).all()
            ids = {r.id for r in runs}
            self._impact = {k: v for k, v in self._impact.items() if k in ids}
            if not runs or self._prom_ready():
                self._prom_lost_since = None
            else:
                self._prom_lost_since = self._prom_lost_since or now
            lost = (now - self._prom_lost_since).total_seconds() if self._prom_lost_since else None
            out: dict[int, Verdict] = {}
            for run in runs:
                verdict: Verdict | None = None
                if lost is not None and lost >= self.prom_lost_s:
                    verdict = "prometheus_lost", f"Mất Prometheus quá {self.prom_lost_s:.0f} s: không quan sát được lab"
                elif run.max_total_s and (now - run.requested_at).total_seconds() >= run.max_total_s + OVERTIME_GRACE_S:
                    verdict = "overtime", f"Vượt tổng thời gian {run.max_total_s} s của lần chạy"
                elif run.mode == "explore":
                    verdict = self._impact_verdict(db, run, now)
                if verdict:
                    out[run.id] = verdict
            return out

    def _check_abort(self, db: Session, run: m.FaultRun, verdict: Verdict | None, now: datetime) -> bool:
        """Đếm ngược/hủy theo kết luận. True nếu lần chạy đang bị hủy (không xử lý bước như bình thường nữa)."""
        if self._aborting(run):
            self._abort(db, run)
            return True
        if verdict is None:
            if run.abort_at is not None:
                log.info("Lần chạy #%s: điều kiện tự hủy %s đã hết, chạy tiếp", run.id, run.abort_code)
                self._clear_abort(run)
            return False
        code, reason = verdict
        if run.abort_code != code or run.abort_at is None:
            run.abort_code, run.abort_reason = code, reason
            run.abort_at = now + timedelta(seconds=self.abort_countdown_s)
        if now < run.abort_at:
            return False
        audit.record_system(db, now, "fault_auto_abort", "fault_run", run.id,
                            {"code": run.abort_code, "reason": run.abort_reason, "mode": run.mode,
                             "hosts": sorted({s.host for s in run.steps})})
        self._abort(db, run)
        return True

    def _abort(self, db: Session, run: m.FaultRun, recovered: dict[str, float] | None = None) -> None:
        """Gỡ mọi bước đang gây lỗi, hủy bước chưa tới giờ. recovered: máy đã "recover" xong -> giờ VM lúc đó. VM nào chưa
        gỡ được thì lần chạy giữ "running" và khóa máy, tick sau thử lại (VM cũng tự gỡ khi hết duration)."""
        if not self._aborting(run):
            run.stop_reason, run.valid = run.abort_code, False
            run.invalid_reasons = [*run.invalid_reasons, f"Bị hủy giữa chừng: {run.abort_reason}"]
        waiting = False
        for step in run.steps:
            if step.status == "pending":
                step.status, step.stop_reason = "cancelled", run.abort_code
            elif step.status == "running":
                vm_ts = (recovered or {}).get(step.host)
                if vm_ts is not None and step.injected_at_vm is not None and step.injected_at_vm.timestamp() <= vm_ts:
                    step.recovered_at = _dt(vm_ts - (step.vm_clock_offset_s or 0.0))
                    step.status, step.stop_reason = "recovering", run.abort_code
                else:  # chưa recover được, hoặc lỗi được gây SAU lúc recover
                    try:
                        self._stop_step(run, step, str(run.abort_code))
                    except FaultSSHError as e:
                        waiting = True
                        log.warning("Lần chạy #%s bước %s: chưa gỡ được khi hủy (%s), thử lại sau", run.id, step.idx + 1, e)
            db.commit()
        if not waiting:
            run.status = "recovering"
            self._sync_times(run)
            if all(s.status in STEP_DONE for s in run.steps):
                self._finish_run(db, run)
            db.commit()

    def emergency_stop(self, db: Session) -> dict[str, Any]:
        """Dừng khẩn cấp: "obslab-fault recover" song song trên MỌI VM (kể cả máy portal không biết có lỗi), rồi hủy các
        lần chạy đang gây lỗi. Gọi VM trước khi lấy khóa để không phải chờ tick đang treo ở một VM khác."""
        def recover(host: str) -> dict[str, Any]:
            try:
                return {"host": host, "ok": True, "error": None, "ts": float(self.ssh.call(host, "recover")["ts"])}
            except FaultSSHError as e:
                return {"host": host, "ok": False, "error": str(e), "ts": None}
            except Exception as e:  # một máy lỗi lạ không được làm hỏng việc gỡ máy khác
                log.exception("Dừng khẩn cấp: lỗi khi gỡ %s", host)
                return {"host": host, "ok": False, "error": f"{host}: {e}", "ts": None}

        self._halt.set()
        try:
            with ThreadPoolExecutor(max_workers=len(cat.HOSTS)) as pool:
                results = list(pool.map(recover, cat.HOSTS))
            by_host = {r["host"]: r["ts"] for r in results if r["ok"]}
            stopped: list[int] = []
            with self._lock:
                now = self.clock.now()
                runs = db.scalars(select(m.FaultRun).where(m.FaultRun.status.in_(("pending", "running"))),
                                  execution_options={"populate_existing": True}).all()
                for run in runs:
                    if not self._aborting(run):
                        run.abort_code, run.abort_at, run.abort_reason = EMERGENCY, now, "Dừng khẩn cấp tất cả"
                    self._abort(db, run, by_host)
                    stopped.append(run.id)
        finally:
            self._halt.clear()
        return {"hosts": [{k: r[k] for k in ("host", "ok", "error")} for r in results], "run_ids": stopped}

    # ------------------------------------------------------------------ khớp cảnh báo (hook của webhook)
    def on_firing(self, db: Session, ep: m.AlertEpisode) -> None:
        """Đợt firing mới: gắn vào các lần chạy đang hoạt động với vai trò root/expected/extra/unrelated.

        Cảnh báo thuộc bước có cảnh báo mong đợi + nhãn khớp và đã gây lỗi trước khi cảnh báo tới (bước gây muộn nhất
        nếu nhiều bước khớp); không bước nào khớp thì là unrelated của lần chạy.
        """
        runs = db.scalars(select(m.FaultRun).where(m.FaultRun.status.in_(("running", "recovering")))).all()
        for run in runs:
            injected = [s for s in run.steps if s.injected_at is not None]
            if not injected:
                continue
            t0 = min(s.injected_at for s in injected)  # type: ignore[type-var]
            if ep.first_received_at < t0 - timedelta(seconds=2):
                continue
            mine = [s for s in injected if ep.alertname in s.expected_alerts
                    and all(ep.labels.get(k) == v for k, v in s.match_labels.items())
                    and ep.first_received_at >= s.injected_at - timedelta(seconds=2)]  # type: ignore[operator]
            step = max(mine, key=lambda s: s.injected_at) if mine else None  # type: ignore[arg-type, return-value]
            if step is None:
                role, base = "unrelated", t0
            elif step.recovered_at is not None and ep.first_received_at > step.recovered_at:
                role, base = "extra", step.injected_at  # tới sau khi đã gỡ lỗi: nhiễu lúc khôi phục, không phải phát hiện
            else:
                role, base = ("root" if ep.alertname == step.root_alert else "expected"), step.injected_at
            if db.scalar(select(m.FaultRunAlert.id).where(m.FaultRunAlert.fault_run_id == run.id,
                                                          m.FaultRunAlert.alert_episode_id == ep.id)):
                continue
            db.add(m.FaultRunAlert(fault_run_id=run.id, alert_episode_id=ep.id, role=role,
                                   step_id=step.id if step else None,
                                   delay_s=round((ep.first_received_at - base).total_seconds(), 3)))
            if role != "unrelated":
                self._tag_incident(db, run, ep, role)

    @staticmethod
    def _tag_incident(db: Session, run: m.FaultRun, ep: m.AlertEpisode, role: str) -> None:
        """BR-09: sự cố chứa cảnh báo do kịch bản lỗi gây ra là sự cố thử nghiệm. Đây là phát hiện đúng, không phải báo
        giả: chỉ gắn nhãn + một dòng thời gian, không đổi trạng thái hay is_false_positive."""
        inc = db.get(m.Incident, ep.incident_id) if ep.incident_id else None
        if inc is None:
            return
        if inc.fault_run_id is None:
            inc.fault_run_id = run.id  # giữ lần chạy đầu tiên nếu sự cố gom đợt của nhiều lần chạy
        db.flush()  # truy vấn thẳng (không qua inc.events) để thấy cả dòng vừa thêm trong cùng webhook
        seen = db.scalars(select(m.IncidentEvent.data).where(m.IncidentEvent.incident_id == inc.id,
                                                              m.IncidentEvent.type == "fault_run")).all()
        if any((d or {}).get("fault_run_id") == run.id for d in seen):
            return  # mỗi lần chạy một dòng, dù có nhiều đợt cảnh báo
        injected = run.injected_at.isoformat(timespec="seconds").replace("+00:00", "Z")
        case = reports.case_name(run)
        db.add(m.IncidentEvent(
            incident_id=inc.id, at=ep.first_received_at, user_id=None, type="fault_run",
            content=f"Do kịch bản lỗi #{run.id} ({case}) gây ra lúc {injected}",
            data={"fault_run_id": run.id, "case": case, "scenario": run.scenario, "target_host": run.target_host,
                  "injected_at": injected, "role": role, "episode_id": ep.id, "mode": run.mode}))

    # ------------------------------------------------------------------ theo dõi định kỳ
    @staticmethod
    def _root(db: Session, run: m.FaultRun, step: m.FaultRunStep) -> tuple[m.FaultRunAlert, m.AlertEpisode] | None:
        row = db.execute(select(m.FaultRunAlert, m.AlertEpisode).join(m.AlertEpisode).where(
            m.FaultRunAlert.fault_run_id == run.id, m.FaultRunAlert.step_id == step.id, m.FaultRunAlert.role == "root")
            .order_by(m.FaultRunAlert.delay_s)).first()
        return (row[0], row[1]) if row else None

    def _finish_step(self, db: Session, run: m.FaultRun, step: m.FaultRunStep) -> None:
        matched = db.scalars(select(m.FaultRunAlert).where(m.FaultRunAlert.fault_run_id == run.id,
                                                           m.FaultRunAlert.step_id == step.id)).all()
        detections = [a.delay_s for a in matched if a.role in ("root", "expected")]
        step.first_detection_s = min(detections) if detections else None
        root = self._root(db, run, step)
        step.root_detection_s = root[0].delay_s if root else None
        if root and root[1].resolved_received_at and step.recovered_at:
            step.root_resolved_s = round((root[1].resolved_received_at - step.recovered_at).total_seconds(), 3)
        step.status = "done"

    def _finish_run(self, db: Session, run: m.FaultRun) -> None:
        self._sync_times(run)
        if not any(s.injected_at for s in run.steps):
            self._terminate(db, run, "cancelled" if run.stop_reason in ("admin_stopped", *ABORT_CODES) else "failed")
            return
        if run.mode == "measure":
            step = run.steps[0]
            run.first_detection_s, run.root_detection_s = step.first_detection_s, step.root_detection_s
            run.root_resolved_s = step.root_resolved_s
            root = self._root(db, run, step)
            if root:
                notify = (root[1].first_received_at - root[1].starts_at).total_seconds()
                if notify > NOTIFY_DELAY_LIMIT_S and run.valid:
                    run.valid = False
                    run.invalid_reasons = [*run.invalid_reasons,
                                           f"Cảnh báo gốc tới chậm {notify:.1f}s sau khi Prometheus bắn (luật đánh giá trễ, SC-04)"]
        elif run.stop_reason is None:
            run.stop_reason = "steps_completed"
        self._terminate(db, run, "completed")

    def _tick_step(self, db: Session, run: m.FaultRun, step: m.FaultRunStep, now: datetime) -> None:
        if step.status == "pending":
            # Đang đếm ngược tự hủy hoặc đang dừng khẩn cấp: không gây thêm lỗi mới
            if (run.status == "running" and run.abort_at is None and not self._halt.is_set()
                    and now >= run.requested_at + timedelta(seconds=step.start_after_s)):
                try:
                    self._inject(db, run, step)
                except FaultSSHError as e:
                    step.status, step.error = "failed", str(e)
                    run.error = "; ".join(x for x in (run.error, f"bước {step.idx + 1} ({step.host}): {e}") if x)
                    if e.unreachable:  # không biết lỗi đã gây chưa: gỡ cho chắc
                        try:
                            self.ssh.call(step.host, _plan(step).command("stop"))
                        except FaultSSHError:
                            pass
                    db.commit()
        elif step.status == "running":
            root = self._root(db, run, step)
            elapsed = (now - step.injected_at).total_seconds()  # type: ignore[operator]
            if run.stop_on_alert and root and (now - root[1].first_received_at).total_seconds() >= run.linger_s:
                self._stop_step(run, step, "root_alert_received")
            elif elapsed >= step.hold_s:
                self._stop_step(run, step, "hold_expired" if root else "not_detected")
            else:
                return
            if run.mode == "measure":
                run.stop_reason = step.stop_reason
            db.commit()
        elif step.status == "recovering":
            root = self._root(db, run, step)
            waited = (now - step.recovered_at).total_seconds()  # type: ignore[operator]
            if root is None or root[1].resolved_received_at or waited >= self.resolve_wait_s:
                self._finish_step(db, run, step)
                db.commit()

    def tick(self) -> None:
        try:
            verdicts: dict[int, Verdict] | None = self._observe()
        except Exception:  # lỗi khi quan sát không được làm ngừng việc gỡ lỗi đúng hạn
            log.exception("Không kiểm được điều kiện tự hủy")
            verdicts = None
        with self._lock, self.Session() as db:
            now = self.clock.now()
            for run in db.scalars(select(m.FaultRun).where(m.FaultRun.status.in_(("running", "recovering")))).all():
                if run.status == "running" and (verdicts is not None or self._aborting(run)):
                    aborted = self._check_abort(db, run, (verdicts or {}).get(run.id), now)
                    db.commit()
                    if aborted:
                        continue
                for step in list(run.steps):
                    try:
                        self._tick_step(db, run, step, now)
                    except FaultSSHError as e:
                        db.rollback()
                        log.warning("Lần chạy #%s bước %s: không gỡ được lỗi (%s), thử lại sau; VM tự gỡ khi hết duration",
                                    run.id, step.idx + 1, e)
                statuses = {s.status for s in run.steps}
                if statuses <= set(STEP_DONE):
                    self._finish_run(db, run)
                elif not statuses & {"pending", "running"} and run.status == "running":
                    run.status = "recovering"
                    self._sync_times(run)
                if run.status != "running" and run.abort_at is not None and not self._aborting(run):
                    self._clear_abort(run)  # gỡ đúng hạn khi còn đang đếm ngược: không phải bị hủy
                db.commit()
        self._snapshot_impacts()

    def _snapshot_impacts(self) -> None:
        """Chốt số liệu ảnh hưởng của MỌI lần chạy đã kết thúc mà chưa có bản chốt (kể cả bị hủy, dừng khẩn cấp, thất bại,
        hoặc kết thúc lúc backend đang tắt), sau khi gỡ lỗi TAIL_S giây. Chạy ngoài khóa vì phải đọc Prometheus.
        Prometheus lỗi thì thử lại tới khi hết hạn lưu; không chụp được thì lưu lý do để báo cáo ghi rõ."""
        now = self.clock.now()
        if self.prom is None or (self._snapshot_next and now < self._snapshot_next):
            return
        lost = False
        with self.Session() as db:
            runs = db.scalars(select(m.FaultRun).where(
                m.FaultRun.status.not_in(m.FAULT_RUN_ACTIVE), m.FaultRun.injected_at.is_not(None),
                m.FaultRun.impact_snapshot.is_(None)).order_by(m.FaultRun.injected_at.desc())).all()
            ended = [(run, (now - fault_impact.ended_at(run)).total_seconds()) for run in runs]  # type: ignore[operator]
            for run, age in [x for x in ended if x[1] >= fault_impact.TAIL_S][:SNAPSHOT_BATCH]:
                run_id = run.id
                try:
                    if age > fault_impact.RETENTION_S:
                        run.impact_snapshot = {"unavailable": "expired"}
                    else:
                        snap = fault_impact.snapshot(db, self.prom, run, now)
                        if snap is None and age < NO_DATA_AFTER_S:
                            continue
                        run.impact_snapshot = snap or {"unavailable": "no_data"}
                    db.commit()
                except PrometheusError as e:  # các lần chạy khác cũng sẽ lỗi: dừng lượt này, giãn dần
                    db.rollback()
                    lost = True
                    log.warning("Lần chạy #%s: chưa chốt được số liệu ảnh hưởng (%s), thử lại sau %.0f s", run_id, e,
                                self._snapshot_wait)
                    break
                except Exception:
                    db.rollback()
                    log.exception("Lần chạy #%s: không chốt được số liệu ảnh hưởng", run_id)
        self._snapshot_next = now + timedelta(seconds=self._snapshot_wait if lost else SNAPSHOT_EVERY_S)
        self._snapshot_wait = min(self._snapshot_wait * 2, SNAPSHOT_RETRY_MAX_S) if lost else SNAPSHOT_EVERY_S

    # ------------------------------------------------------------------ khởi động lại backend (luồng 6)
    @staticmethod
    def release_orphan_locks(db: Session) -> int:
        """Xóa khóa máy của lần chạy đã kết thúc (khóa mồ côi). Khóa của lần chạy còn hoạt động được giữ nguyên."""
        n = db.execute(delete(m.FaultHostLock).where(m.FaultHostLock.fault_run_id.in_(
            select(m.FaultRun.id).where(m.FaultRun.status.not_in(m.FAULT_RUN_ACTIVE))))).rowcount
        db.commit()
        return n or 0

    def recover_on_startup(self) -> None:
        """Backend khởi động lại: gỡ các lần chạy dở và nhả khóa của chúng; lần chạy chưa liên lạc được VM thì giữ nguyên
        (cả khóa) để tick sau xử lý tiếp. Cuối cùng dọn khóa mồ côi (lần chạy đã kết thúc mà khóa còn sót)."""
        with self._lock, self.Session() as db:
            for run in db.scalars(select(m.FaultRun).where(m.FaultRun.status.in_(m.FAULT_RUN_ACTIVE))).all():
                reason = "backend khởi động lại giữa chừng"
                stopped, unreachable = False, False
                for step in run.steps:
                    if step.status != "running":
                        continue
                    try:
                        status = self.ssh.call(step.host, "status")
                    except FaultSSHError as e:
                        log.warning("Lần chạy #%s: chưa kiểm được VM %s (%s), thử lại ở tick sau", run.id, step.host, e)
                        unreachable = True
                        break
                    if status.get("active") and status.get("scenario") == step.scenario:
                        try:
                            self._stop_step(run, step, "backend_restarted")
                        except FaultSSHError:
                            unreachable = True
                            break
                        step.status, stopped = "done", True
                    else:
                        step.status = "cancelled"
                        step.recovered_at = step.recovered_at or self.clock.now()
                if unreachable:
                    db.rollback()
                    continue
                for step in run.steps:
                    if step.status == "pending":
                        step.status = "cancelled"
                    elif step.status == "recovering":
                        step.status = "done"
                run.stop_reason = run.stop_reason or ("backend_restarted" if stopped else None)
                self._sync_times(run)
                run.recovered_at = run.recovered_at or self.clock.now()
                run.valid = False
                run.invalid_reasons = [*run.invalid_reasons, reason]
                self._terminate(db, run, "completed" if stopped else "cancelled")
                db.commit()
            orphans = self.release_orphan_locks(db)
            if orphans:
                log.warning("Đã dọn %s khóa máy mồ côi khi khởi động", orphans)
        self._snapshot_next = None
        self._snapshot_impacts()  # chụp bù lần chạy kết thúc trước hoặc trong lúc backend tắt; chưa đủ 3 phút thì để tick

    # ------------------------------------------------------------------ luồng nền
    def start_background(self) -> None:
        if self._thread is None:
            self._thread = threading.Thread(target=self._loop, name="fault-runner", daemon=True)
            self._thread.start()

    def stop_background(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=5)

    def _loop(self) -> None:
        while not self._stop.wait(self.tick_s):
            try:
                self.tick()
            except Exception:
                log.exception("fault-runner tick lỗi")
