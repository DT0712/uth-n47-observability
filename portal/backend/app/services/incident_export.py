"""Xuất danh sách sự cố ra CSV (UC24, FR-P26). Cột theo openapi.yaml, giờ UTC ISO-8601, UTF-8 có BOM để Excel đọc đúng."""

from __future__ import annotations

import csv
import io
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import ApiError
from app.services.incidents import summaries

MAX_ROWS = 10_000
CHUNK = 500  # số sự cố mỗi lần tra đợt cảnh báo, giữ câu IN (...) ngắn
COLUMNS = ["id", "alertname", "instance", "host", "service", "severity", "status", "firing", "is_false_positive", "test",
           "assignee", "opened_at", "acknowledged_at", "in_progress_at", "closed_at", "tta_s", "ttr_s", "ack_due_at",
           "resolve_due_at", "sla_ack", "sla_resolve", "episode_count", "summary", "conclusion"]


def cell(v: Any) -> Any:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, datetime):
        return v.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    # Chữ bắt đầu bằng = + - @ bị Excel hiểu là công thức (nội dung do người dùng hoặc cảnh báo nhập): thêm dấu nháy
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + v
    return v


def to_csv(db: Session, stmt, now: datetime) -> str:
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    if total > MAX_ROWS:
        raise ApiError(422, "export_too_large", f"Có {total} sự cố, vượt giới hạn {MAX_ROWS} dòng. Hãy thu hẹp bộ lọc.")
    rows = list(db.scalars(stmt))
    buf = io.StringIO()
    buf.write("﻿")
    w = csv.writer(buf, lineterminator="\r\n")
    w.writerow(COLUMNS)
    for i in range(0, len(rows), CHUNK):
        part = rows[i:i + CHUNK]
        for inc, s in zip(part, summaries(db, part, now)):
            ack, resolve = s.sla.ack, s.sla.resolve
            extra = {"test": s.fault_run_id is not None, "assignee": s.assignee.username if s.assignee else None,
                     "ack_due_at": ack.due_at if ack else None, "resolve_due_at": resolve.due_at if resolve else None,
                     "sla_ack": ack.state if ack else None, "sla_resolve": resolve.state if resolve else None,
                     "conclusion": inc.conclusion}
            w.writerow([cell(extra[c] if c in extra else getattr(s, c)) for c in COLUMNS])
    return buf.getvalue()
