"""Thống kê sự cố (UC26, FR-P28): MTTA, MTTR, tỉ lệ báo giả, tỉ lệ đạt SLA theo tuần, máy và loại cảnh báo.

Không tính sự cố thử nghiệm (BR-09); MTTR không tính báo giả (BR-12). Tỉ lệ đạt SLA chỉ xét sự cố đã xong mốc đó, "xong" hiểu
giống services/sla.py: đóng thẳng từ mở thì mốc xác nhận là lúc đóng.
"""

from __future__ import annotations

import csv
import io
from collections import defaultdict
from collections.abc import Iterable
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.db import models as m
from app.services.incident_export import cell

DEFAULT_WEEKS, MAX_SPAN = 8, timedelta(days=366)
UNKNOWN_HOST = "(không rõ)"
FIELDS = ["key", "incidents", "acknowledged", "closed", "false_positive", "false_positive_rate", "mtta_s", "mttr_s",
          "sla_ack_met_rate", "sla_resolve_met_rate"]


def _bad(field: str, message: str) -> ApiError:
    return ApiError(422, "validation_error", "Dữ liệu không hợp lệ",
                    [{"field": field, "message": message, "type": "value_error"}])


def zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (KeyError, ValueError, OSError):  # ZoneInfoNotFoundError là KeyError; tên sai dạng đường dẫn là ValueError
        raise _bad("tz", "Múi giờ không hợp lệ") from None


def _monday(t: datetime, tz: ZoneInfo) -> date:
    d = t.astimezone(tz).date()
    return d - timedelta(days=d.weekday())


def period(now: datetime, start: datetime | None, end: datetime | None, tz: ZoneInfo) -> tuple[datetime, datetime]:
    """Mặc định 8 tuần gần nhất tính cả tuần này, bắt đầu từ thứ Hai."""
    for field, t in (("from", start), ("to", end)):
        if t is not None and t.tzinfo is None:
            raise _bad(field, "Thời gian phải có múi giờ")
    end = (end or now).astimezone(timezone.utc)
    if start is None:
        first = _monday(end, tz) - timedelta(weeks=DEFAULT_WEEKS - 1)
        start = datetime.combine(first, time(), tz)
    start = start.astimezone(timezone.utc)
    if not timedelta(0) < end - start <= MAX_SPAN:
        raise _bad("from", "Khoảng thời gian phải dương và không quá 366 ngày")
    return start, end


def _mean(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 1) if values else None


def _rate(flags: Iterable[bool]) -> float | None:
    flags = list(flags)
    return round(sum(flags) / len(flags), 4) if flags else None


def _row(key: str, rows: list[Any]) -> dict[str, Any]:
    acked = [r for r in rows if r.acknowledged_at]
    closed = [r for r in rows if r.closed_at]
    fp = sum(1 for r in rows if r.is_false_positive)
    ack_done = [(r.acknowledged_at or r.closed_at, r.ack_due_at) for r in rows]
    return {
        "key": key, "incidents": len(rows), "acknowledged": len(acked), "closed": len(closed), "false_positive": fp,
        "false_positive_rate": round(fp / len(rows), 4) if rows else None,
        "mtta_s": _mean([(r.acknowledged_at - r.opened_at).total_seconds() for r in acked]),
        "mttr_s": _mean([(r.closed_at - r.opened_at).total_seconds() for r in closed if not r.is_false_positive]),
        "sla_ack_met_rate": _rate(done <= due for done, due in ack_done if done and due),
        "sla_resolve_met_rate": _rate(r.closed_at <= r.resolve_due_at for r in closed if r.resolve_due_at),
    }


def _grouped(rows: list[Any], key) -> list[dict[str, Any]]:
    groups: dict[str, list[Any]] = defaultdict(list)
    for r in rows:
        groups[key(r)].append(r)
    return sorted((_row(k, g) for k, g in groups.items()), key=lambda x: (-x["incidents"], x["key"]))


def stats(db: Session, now: datetime, start: datetime | None, end: datetime | None, host: str | None, severity: str | None,
          tz_name: str) -> dict[str, Any]:
    tz = zone(tz_name)
    start, end = period(now, start, end, tz)
    i = m.Incident
    stmt = select(i.alertname, i.host, i.opened_at, i.acknowledged_at, i.closed_at, i.ack_due_at, i.resolve_due_at,
                  i.is_false_positive, i.is_test.label("is_test")).where(i.opened_at >= start, i.opened_at < end)
    if host:
        stmt = stmt.where(i.host == host)
    if severity:
        stmt = stmt.where(i.severity == severity)
    found = db.execute(stmt).all()
    rows = [r for r in found if not r.is_test]
    weeks: dict[date, list[Any]] = {}
    week, last = _monday(start, tz), _monday(end - timedelta(microseconds=1), tz)
    while week <= last:  # đủ mọi tuần, kể cả tuần không có sự cố
        weeks[week] = []
        week += timedelta(days=7)
    for r in rows:
        weeks[_monday(r.opened_at, tz)].append(r)
    return {"from": start, "to": end, "tz": tz_name, "test_excluded": len(found) - len(rows), "summary": _row("all", rows),
            "by_week": [_row(k.isoformat(), v) for k, v in weeks.items()],
            "by_host": _grouped(rows, lambda r: r.host or UNKNOWN_HOST), "by_alertname": _grouped(rows, lambda r: r.alertname)}


def to_csv(data: dict[str, Any]) -> str:
    """Một file nhiều khối, mỗi khối có dòng tên (# ...) và dòng tiêu đề cột riêng."""
    buf = io.StringIO()
    buf.write("\ufeff")  # BOM để Excel đọc đúng tiếng Việt
    w = csv.writer(buf, lineterminator="\r\n")
    for i, (name, rows) in enumerate((("summary", [data["summary"]]), ("by_week", data["by_week"]),
                                      ("by_host", data["by_host"]), ("by_alertname", data["by_alertname"]))):
        if i:
            w.writerow([])
        w.writerow([f"# {name}"])
        w.writerow(FIELDS)
        w.writerows([cell(r[f]) for f in FIELDS] for r in rows)
    return buf.getvalue()
