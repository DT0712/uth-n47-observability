"""Thống kê thời gian phát hiện (GĐ5 nâng cấp): theo trường hợp và theo máy × kịch bản.

CHỈ tính lần chạy đo (measure) đã hoàn tất và hợp lệ. Giá trị là thời gian tới cảnh báo GỐC (root_detection_s), nên:
  runs = số lần chạy hợp lệ; n = số lần có cảnh báo gốc = cỡ mẫu của mọi con số (TB, trung vị, p95...).
n < MIN_SAMPLES thì few = True: giao diện và báo cáo ghi "ít mẫu", số liệu chỉ để tham khảo.
Phân vị dùng nội suy tuyến tính (như numpy mặc định); n nhỏ thì p95 gần như bằng giá trị lớn nhất.
"""

from __future__ import annotations

import math
import statistics
from collections import defaultdict
from datetime import datetime
from typing import Any

from sqlalchemy import Select, or_, select
from sqlalchemy.orm import Session

from app.db import models as m
from app.services.fault_catalog import HOSTS, SERVICE_HOST

MIN_SAMPLES = 5

# Số liệu đo ở GĐ3 (docs/05-thu-nghiem/thoi-gian-phat-hien.md), n = 5 mỗi trường hợp. Dừng dịch vụ lấy gd3-dot4 (sau phương án
# D), latency/errors lấy gd3-dot5 (ngưỡng v1), còn lại gd3-dot3: đúng bộ luật và ngưỡng đang dùng. Test so khớp với tài liệu.
GD3_REFERENCE: dict[str, tuple[float, str]] = {
    "dừng nginx": (43.2, "gd3-dot4"), "dừng demo-app": (47.9, "gd3-dot4"), "dừng postgresql": (47.4, "gd3-dot4"),
    "memory db": (75.8, "gd3-dot3"), "disk db": (79.0, "gd3-dot3"), "cpu web": (113.9, "gd3-dot3"),
    "latency web": (84.3, "gd3-dot5"), "errors web": (85.0, "gd3-dot5"),
}
GD3_N = 5


def fault_name(scenario: str, host: str, params: dict[str, Any]) -> str:
    """Tên trường hợp của một lỗi cơ bản, cùng cách đặt với tools/detection_time.py."""
    return f"dừng {params.get('service')}" if scenario == "service-stop" else f"{scenario} {host}"


def reference(case: str) -> dict[str, Any] | None:
    ref = GD3_REFERENCE.get(case)
    return {"mean": ref[0], "suite": ref[1], "n": GD3_N} if ref else None


def filter_runs(stmt: Select, *, status: str | None = None, scenario: str | None = None, host: str | None = None,
                valid: bool | None = None, mode: str | None = None, start: datetime | None = None,
                end: datetime | None = None) -> Select:
    """Bộ lọc dùng chung cho lịch sử, thống kê và xuất báo cáo, để ba nơi cho cùng một tập lần chạy.

    status: một hay nhiều trạng thái cách nhau bằng dấu phẩy. start/end theo lúc yêu cầu chạy, [start, end).
    """
    if status:
        stmt = stmt.where(m.FaultRun.status.in_([s.strip() for s in status.split(",")]))
    if host:  # lần chạy nhiều máy: khớp bất kỳ bước nào
        stmt = stmt.where(or_(m.FaultRun.target_host == host, m.FaultRun.id.in_(
            select(m.FaultRunStep.fault_run_id).where(m.FaultRunStep.host == host))))
    for column, value in ((m.FaultRun.scenario, scenario), (m.FaultRun.valid, valid), (m.FaultRun.mode, mode)):
        if value is not None:
            stmt = stmt.where(column == value)
    if start:
        stmt = stmt.where(m.FaultRun.requested_at >= start)
    if end:
        stmt = stmt.where(m.FaultRun.requested_at < end)
    return stmt


def quantile(values: list[float], q: float) -> float:
    xs = sorted(values)
    pos = (len(xs) - 1) * q
    lo = math.floor(pos)
    hi = min(lo + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo)


def summarize(values: list[float]) -> dict[str, Any]:
    """Các con số của một nhóm; values rỗng thì mọi giá trị là None (không phải 0)."""
    n = len(values)
    out: dict[str, Any] = {"n": n, "few": n < MIN_SAMPLES}
    if not n:
        return out | dict.fromkeys(("mean", "median", "p95", "min", "max", "q1", "q3", "stdev"))
    out |= {"mean": statistics.mean(values), "median": quantile(values, 0.5), "p95": quantile(values, 0.95),
            "min": min(values), "max": max(values), "q1": quantile(values, 0.25), "q3": quantile(values, 0.75),
            "stdev": statistics.stdev(values) if n > 1 else None}
    return {k: round(v, 3) if isinstance(v, float) else v for k, v in out.items()}


COLUMNS: tuple[tuple[str, str], ...] = (
    ("cpu", "cpu"), ("memory", "memory"), ("disk", "disk"), ("latency", "latency"), ("errors", "errors"),
    *((f"service-stop:{s}", f"dừng {s}") for s in SERVICE_HOST))


def _column(run: m.FaultRun) -> str:
    return f"service-stop:{run.params.get('service')}" if run.scenario == "service-stop" else run.scenario


def countable(run: m.FaultRun) -> bool:
    return run.mode == "measure" and run.status == "completed" and run.valid


def stats(db: Session, **filters: Any) -> dict[str, Any]:
    """filters: scenario, host, start, end. Chế độ, hiệu lực và trạng thái cố định; số bị loại trả trong `excluded`."""
    runs = db.scalars(filter_runs(select(m.FaultRun), **filters).order_by(m.FaultRun.requested_at, m.FaultRun.id)).all()
    used = [r for r in runs if countable(r)]
    excluded = {"explore": 0, "unfinished": 0, "invalid": 0}
    for r in runs:
        if not countable(r):
            excluded["explore" if r.mode != "measure" else "unfinished" if r.status != "completed" else "invalid"] += 1

    cases: dict[str, list[m.FaultRun]] = defaultdict(list)
    cells: dict[tuple[str, str], list[m.FaultRun]] = defaultdict(list)
    for r in used:
        cases[fault_name(r.scenario, r.target_host, r.params)].append(r)
        cells[(r.target_host, _column(r))].append(r)

    def group(rs: list[m.FaultRun]) -> dict[str, Any]:
        return {"runs": len(rs), **summarize([r.root_detection_s for r in rs if r.root_detection_s is not None])}

    return {
        "min_samples": MIN_SAMPLES, "total": len(used), "detected": sum(r.root_detection_s is not None for r in used),
        "excluded": excluded,
        "cases": [{"case": case, "scenario": rs[0].scenario, "host": rs[0].target_host, "root_alert": rs[0].root_alert,
                   **group(rs), "reference": reference(case),
                   "points": [{"run_id": r.id, "at": r.injected_at or r.requested_at, "value": r.root_detection_s}
                              for r in rs if r.root_detection_s is not None]}
                  for case, rs in sorted(cases.items())],
        "matrix": {"hosts": list(HOSTS), "columns": [{"key": k, "label": v} for k, v in COLUMNS],
                   "cells": [{"host": h, "column": c, "scenario": rs[0].scenario, **group(rs)}
                             for (h, c), rs in sorted(cells.items())]},
    }
