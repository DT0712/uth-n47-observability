"""SLA xử lý sự cố, TTA/TTR (BR-12).

- Hạn lưu sẵn trên sự cố, tính từ `opened_at` theo chính sách của mức độ lúc mở (hoặc lúc mức độ tăng), nên đổi chính
  sách không làm thay đổi sự cố đã mở.
- Trạng thái mỗi hạn tính khi đọc với đồng hồ hiện tại, không có tác vụ nền:
    met       xong trước hoặc đúng hạn
    breached  xong sau hạn, hoặc chưa xong mà đã quá hạn
    at_risk   chưa xong, đã dùng >= warn_percent thời hạn
    ok        còn lại
  "Xong" của hạn xác nhận là acknowledged_at, của hạn khắc phục là closed_at.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import models as m

# Phút: xác nhận, khắc phục, % sắp quá hạn. Cùng giá trị với migration a3f9c2d1e8b7.
DEFAULTS: dict[str, tuple[int, int, int]] = {"critical": (5, 30, 80), "warning": (15, 120, 80), "info": (60, 480, 80)}


@dataclass(frozen=True)
class Policy:
    severity: str
    ack_minutes: int
    resolve_minutes: int
    warn_percent: int


def policies(db: Session) -> dict[str, Policy]:
    """Chính sách hiện hành; mức độ thiếu dòng thì dùng mặc định (không bao giờ thiếu hạn)."""
    found = {p.severity: Policy(p.severity, p.ack_minutes, p.resolve_minutes, p.warn_percent)
             for p in db.scalars(select(m.SlaPolicy))}
    return {s: found.get(s) or Policy(s, *DEFAULTS[s]) for s in DEFAULTS}


def set_due(inc: m.Incident, policy: Policy) -> None:
    inc.ack_due_at = inc.opened_at + timedelta(minutes=policy.ack_minutes)
    inc.resolve_due_at = inc.opened_at + timedelta(minutes=policy.resolve_minutes)


def apply(db: Session, inc: m.Incident) -> None:
    """Tính hạn của sự cố theo mức độ hiện tại của nó (lúc mở, hoặc khi mức độ tăng)."""
    set_due(inc, policies(db).get(inc.severity) or Policy(inc.severity, *DEFAULTS["warning"]))


def _seconds(a: datetime | None, b: datetime | None) -> float | None:
    return None if a is None or b is None else round((a - b).total_seconds(), 3)


def state(opened_at: datetime, due_at: datetime | None, done_at: datetime | None, now: datetime,
          warn_percent: int) -> dict[str, Any] | None:
    if due_at is None:
        return None
    if done_at is not None:
        return {"due_at": due_at, "state": "met" if done_at <= due_at else "breached", "remaining_s": None}
    remaining = (due_at - now).total_seconds()
    if remaining < 0:
        st = "breached"
    else:
        total = max((due_at - opened_at).total_seconds(), 1.0)
        st = "at_risk" if (total - remaining) / total * 100 >= warn_percent else "ok"
    return {"due_at": due_at, "state": st, "remaining_s": round(remaining, 3)}


def incident_sla(inc: m.Incident, pols: dict[str, Policy], now: datetime) -> dict[str, Any]:
    warn = (pols.get(inc.severity) or Policy(inc.severity, *DEFAULTS["warning"])).warn_percent
    # Sự cố đã đóng mà chưa từng xác nhận (đóng thẳng từ mở): mốc xác nhận coi như lúc đóng
    ack_done = inc.acknowledged_at or inc.closed_at
    return {"ack": state(inc.opened_at, inc.ack_due_at, ack_done, now, warn),
            "resolve": state(inc.opened_at, inc.resolve_due_at, inc.closed_at, now, warn)}


def tta_s(inc: m.Incident) -> float | None:
    return _seconds(inc.acknowledged_at, inc.opened_at)


def ttr_s(inc: m.Incident) -> float | None:
    return _seconds(inc.closed_at, inc.opened_at)


def attention(sla: dict[str, Any], closed: bool) -> tuple[bool, bool]:
    """(at_risk, breached) của một sự cố: có hạn nào sắp quá / đã quá."""
    states = [s["state"] for s in sla.values() if s]
    return (not closed and "at_risk" in states), ("breached" in states)
