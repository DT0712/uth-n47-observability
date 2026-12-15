"""Mẫu kịch bản lỗi (fault_templates): nạp mẫu dựng sẵn khi khởi động.

Mẫu dựng sẵn lấy từ fault_catalog.BUILTIN_TEMPLATES, nhận diện bằng builtin_key. Chỉ thêm mẫu còn thiếu và cập nhật mẫu
dựng sẵn khi nội dung trong mã đổi (tăng version); không bao giờ đụng mẫu do người dùng tạo.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import Clock
from app.core.errors import ApiError
from app.db import models as m
from app.services.fault_catalog import BUILTIN_TEMPLATES, plan_steps


def seed_templates(db: Session, clock: Clock) -> int:
    """Trả số mẫu đã thêm hoặc cập nhật."""
    now = clock.now()
    existing = {t.builtin_key: t for t in db.scalars(select(m.FaultTemplate).where(m.FaultTemplate.is_builtin))}
    changed = 0
    for spec in BUILTIN_TEMPLATES:
        row = existing.get(spec["key"])
        fields = {"name": spec["name"], "description": spec["description"], "tags": spec["tags"], "steps": spec["steps"]}
        if row is None:
            db.add(m.FaultTemplate(builtin_key=spec["key"], is_builtin=True, version=1, created_by=None,
                                   created_at=now, updated_at=now, **fields))
            changed += 1
        elif any(getattr(row, k) != v for k, v in fields.items()):
            for k, v in fields.items():
                setattr(row, k, v)
            row.version, row.updated_at = row.version + 1, now
            changed += 1
    db.commit()
    return changed


def preview(steps: list[dict], max_hold_s: int) -> dict:
    """Kiểm khô danh sách bước (không đụng VM): ném ApiError 422 trỏ đúng trường nếu sai; trả chế độ gợi ý, tổng thời
    gian, máy dùng và cảnh báo mong đợi của từng bước."""
    plans = plan_steps(steps, "explore", max_hold_s)
    try:
        plan_steps(steps, "measure", max_hold_s)
        measure_ok = True
    except ApiError:
        measure_ok = False
    return {
        "mode_hint": "measure" if measure_ok else "explore", "measure_ok": measure_ok,
        "total_s": max(s.end_s for s in plans), "hosts": list(dict.fromkeys(s.plan.host for s in plans)),
        "steps": [{"idx": s.idx, "scenario": s.plan.scenario, "host": s.plan.host, "params": s.plan.params,
                   "start_after_s": s.start_after_s, "hold_s": s.hold_s, "end_s": s.end_s,
                   "root_alert": s.plan.root_alert, "expected_alerts": list(s.plan.expected)} for s in plans],
    }


def safe_preview(steps: list[dict], max_hold_s: int) -> dict | None:
    try:
        return preview(steps, max_hold_s)
    except ApiError:
        return None
