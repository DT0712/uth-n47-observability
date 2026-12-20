"""Ngữ cảnh của một sự cố: sự cố liên quan (BR-13) và chỉ số quanh thời điểm sự cố (UC22, FR-P24).

Cả hai chỉ để hiển thị, không đổi trạng thái sự cố nào (giữ BR-08: không tự gộp).
"""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import models as m
from app.services import monitoring as mon
from app.services.prometheus import PrometheusAPI, PrometheusError

RELATED_WINDOW = timedelta(minutes=10)
RELATED_LIMIT = 20
PAD = timedelta(minutes=15)
MAX_SPAN = timedelta(hours=24)

# alertname -> chỉ số cần vẽ: ("host", tên trong HOST_METRICS) hoặc ("service", tên series của service_metrics)
ALERT_METRICS: dict[str, list[tuple[str, str]]] = {
    "HostHighCpu": [("host", "cpu")],
    "HostHighMemory": [("host", "memory")],
    "HostDiskAlmostFull": [("host", "disk")],
    "ServiceDown": [("service", "up"), ("service", "request_rate")],
    "NginxDown": [("service", "up"), ("service", "request_rate")],
    "PostgresDown": [("service", "up"), ("service", "transactions")],
    "PostgresTooManyConnections": [("service", "connections_usage")],
    "ServiceHighErrorRate": [("service", "error_ratio"), ("service", "request_rate")],
    "ServiceHighLatency": [("service", "latency_p95"), ("service", "request_rate")],
    "EndpointDown": [("service", "probe_success")],
    "EndpointSlow": [("service", "probe_duration")],
}
DEFAULT_METRICS = [("host", "cpu"), ("host", "memory")]


# ------------------------------------------------------------------ sự cố liên quan (BR-13)
def related(db: Session, inc: m.Incident) -> list[tuple[m.Incident, float]]:
    """Sự cố cùng máy, opened_at lệch ≤ 10 phút, trừ chính nó; kèm độ lệch (giây)."""
    if not inc.host:
        return []
    rows = db.scalars(select(m.Incident).where(
        m.Incident.host == inc.host, m.Incident.id != inc.id,
        m.Incident.opened_at >= inc.opened_at - RELATED_WINDOW, m.Incident.opened_at <= inc.opened_at + RELATED_WINDOW,
    ).order_by(m.Incident.opened_at, m.Incident.id).limit(RELATED_LIMIT))
    return [(r, round((r.opened_at - inc.opened_at).total_seconds(), 3)) for r in rows]


# ------------------------------------------------------------------ chỉ số quanh sự cố
def _end_of(inc: m.Incident, now: datetime) -> datetime:
    if inc.resolved_at is not None and not inc.firing:
        return inc.resolved_at
    return inc.closed_at or now


def incident_window(inc: m.Incident, now: datetime) -> tuple[mon.Window, bool]:
    start, end = inc.opened_at - PAD, min(_end_of(inc, now) + PAD, now)
    end = max(end, start + timedelta(minutes=1))
    truncated = end - start > MAX_SPAN
    if truncated:
        start = end - MAX_SPAN
    s, e = start.timestamp(), end.timestamp()
    return mon.Window(s, e, mon.step_for(e - s)), truncated


def markers(inc: m.Incident) -> list[dict]:
    out = [{"kind": "opened", "at": inc.opened_at, "label": "Mở sự cố"}]
    for ep in sorted(inc.episodes, key=lambda e: e.first_received_at)[1:]:
        out.append({"kind": "episode_firing", "at": ep.first_received_at, "label": "Kích hoạt lại"})
    if inc.acknowledged_at:
        out.append({"kind": "acknowledged", "at": inc.acknowledged_at, "label": "Xác nhận"})
    if inc.resolved_at and not inc.firing:
        out.append({"kind": "resolved", "at": inc.resolved_at, "label": "Hết cảnh báo"})
    if inc.closed_at:
        out.append({"kind": "closed", "at": inc.closed_at, "label": "Đóng"})
    return sorted(out, key=lambda x: x["at"])


def metrics(db: Session, prom: PrometheusAPI, inc: m.Incident, now: datetime) -> dict:
    w, truncated = incident_window(inc, now)
    lo, hi = mon.iso(w.start), mon.iso(w.end)
    out = {**mon.series_set(w, []), "metrics_available": True, "truncated": truncated,
           "markers": [x for x in markers(inc) if lo <= x["at"] <= hi]}
    host = db.scalar(select(m.Host).where(m.Host.name == inc.host)) if inc.host else None
    service = db.scalar(select(m.Service).where(m.Service.host_id == host.id, m.Service.name == inc.service)) \
        if host is not None and inc.service else None
    wanted = ALERT_METRICS.get(inc.alertname, DEFAULT_METRICS)
    if service is None and any(kind == "service" for kind, _ in wanted):
        wanted = DEFAULT_METRICS  # không xác định được dịch vụ: dùng chỉ số của máy
    try:
        series: list[dict] = []
        host_names = [n for kind, n in wanted if kind == "host"]
        if host is not None and host_names:
            series += mon.host_metrics(prom, host, w, host_names)["series"]
        service_names = [n for kind, n in wanted if kind == "service"]
        if service is not None and service_names:
            got = mon.service_metrics(prom, service, w)["series"]
            series += sorted((s for s in got if s["metric"] in service_names),
                             key=lambda s: service_names.index(s["metric"]))
        out["series"] = series
    except PrometheusError:
        out["metrics_available"] = False
    return out
