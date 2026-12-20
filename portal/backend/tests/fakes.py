"""Prometheus giả cho test: đủ hiểu các biểu thức trong danh mục services/monitoring.py.

Dữ liệu là bảng (tên metric, nhãn) -> giá trị. Fake lọc theo bộ chọn nhãn (=, =~), hỗ trợ `time() - X`,
`avg_over_time(X[..])` và truy vấn ngưỡng `{__name__=~"lab:threshold:.*"}`. Ghi lại mọi truy vấn để test kiểm
portal không gửi biểu thức lạ. Đặt `fail = True` để giả lập Prometheus chết.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any

from app.services.alertmanager import AlertmanagerError, SimulatedAlertmanager
from app.services.prometheus import AlertRule, PrometheusError

SEL = re.compile(r"(?P<name>[a-zA-Z_:][\w:]*)?\{(?P<body>[^}]*)\}|(?P<bare>[a-zA-Z_:][\w:]*)")
MATCHER = re.compile(r'(\w+)\s*(=~|=)\s*"((?:[^"\\]|\\.)*)"')

LAB = [
    # host
    ("up", {"job": "node", "instance": "monitor"}, 1), ("up", {"job": "node", "instance": "web"}, 1),
    ("up", {"job": "node", "instance": "db"}, 1),
    ("lab:host_cpu_usage:percent", {"instance": "monitor"}, 1.6), ("lab:host_cpu_usage:percent", {"instance": "web"}, 2.3),
    ("lab:host_cpu_usage:percent", {"instance": "db"}, 1.7),
    ("lab:host_memory_usage:percent", {"instance": "monitor"}, 30.1), ("lab:host_memory_usage:percent", {"instance": "web"}, 37.5),
    ("lab:host_memory_usage:percent", {"instance": "db"}, 23.3),
    ("lab:filesystem_usage:percent", {"instance": "web", "mountpoint": "/"}, 21.3),
    ("lab:filesystem_usage:percent", {"instance": "web", "mountpoint": "/mnt/labdisk"}, 7.4),
    ("lab:filesystem_usage:percent", {"instance": "db", "mountpoint": "/"}, 21.9),
    ("lab:filesystem_usage:percent", {"instance": "monitor", "mountpoint": "/"}, 26.0),
    ("lab:host_network_receive:bytes_per_second", {"instance": "web"}, 1580.0),
    ("lab:host_network_transmit:bytes_per_second", {"instance": "web"}, 4100.0),
    ("node_boot_time_seconds", {"job": "node", "instance": "web"}, 1795670000.0),
    # service
    ("up", {"job": "nginx", "service": "nginx", "instance": "web"}, 1),
    ("up", {"job": "demo-app", "service": "demo-app", "instance": "web"}, 1),
    ("nginx_up", {"job": "nginx", "service": "nginx", "instance": "web"}, 1),
    ("pg_up", {"job": "postgres", "service": "postgresql", "instance": "db"}, 1),
    ("up", {"job": "postgres", "service": "postgresql", "instance": "db"}, 1),
    ("probe_success", {"instance": "web:80"}, 1), ("probe_success", {"instance": "http://web/health"}, 1),
    ("probe_success", {"instance": "db:5432"}, 1),
    ("probe_duration_seconds", {"job": "blackbox-http", "instance": "http://web/health"}, 0.004),
    ("lab:service_request_rate:rps", {"service": "demo-app", "instance": "web"}, 1.47),
    ("lab:service_latency_p95:seconds", {"service": "demo-app", "instance": "web"}, 0.047),
    ("lab:service_error_ratio:ratio", {"service": "demo-app", "instance": "web"}, 0.0),
    ("lab:nginx_request_rate:rps", {"service": "nginx", "instance": "web"}, 6.2),
    ("lab:postgres_connections_usage:percent", {"service": "postgresql", "instance": "db"}, 2.0),
    # ngưỡng
    ("lab:threshold:host_cpu_usage_percent", {"threshold_status": "provisional", "basis": "chua do baseline"}, 85),
    ("lab:threshold:host_memory_usage_percent", {"threshold_status": "provisional", "basis": "chua do baseline"}, 90),
    ("lab:threshold:filesystem_usage_percent", {"threshold_status": "provisional", "basis": "chua do baseline"}, 90),
    ("lab:threshold:service_latency_p95_seconds", {"threshold_status": "provisional", "basis": "chua do baseline"}, 1),
    ("lab:threshold:endpoint_probe_duration_seconds", {"threshold_status": "provisional", "basis": "chua do baseline"}, 2),
]


class FakePrometheus:
    def __init__(self, now: float = 1795676400.0) -> None:
        self.data: list[tuple[str, dict[str, str], float]] = list(LAB)
        self.now = now
        self.fail = False
        self.calls: list[tuple[str, str]] = []
        self.is_ready = True
        self.gaps: list[tuple[float, float, str]] = []  # (từ, đến, tên metric hoặc ""): không có mẫu nào trong khoảng [từ, đến)
        self.clock = None  # conftest gắn đồng hồ giả: luật luôn vừa được đánh giá
        self.rules: list[AlertRule] | None = None  # None: hai luật khỏe, `for` dài nhất 2 phút
        self.started: datetime | None = None  # None: Prometheus đã chạy từ lâu
        self.alert_samples: list[float] = []  # giờ các mẫu ALERTS trong lịch sử, cho timestamp(ALERTS{...})

    def set(self, name: str, labels: dict[str, str], value: float) -> None:
        self.data = [d for d in self.data if not (d[0] == name and d[1] == labels)] + [(name, labels, value)]

    # ---------------------------------------------------------- đánh giá biểu thức đơn giản
    def _select(self, expr: str) -> list[tuple[dict[str, str], float]]:
        inner = expr
        if inner.startswith("time() - "):
            inner = inner[len("time() - "):]
        elif inner.startswith("avg_over_time("):
            inner = inner[len("avg_over_time("):inner.rindex("[")]
        match = SEL.search(inner)
        assert match, f"Biểu thức lạ: {expr}"
        name = match.group("name") or match.group("bare")
        matchers = MATCHER.findall(match.group("body") or "")
        assert match.start() == 0, f"Biểu thức lạ: {expr}"
        out = []
        for metric, labels, value in self.data:
            full = {"__name__": metric, **labels}
            if name and metric != name:
                continue
            ok = True
            for key, op, raw in matchers:
                want = raw.replace('\\"', '"').replace("\\\\", "\\")
                have = full.get(key, "")
                ok &= have == want if op == "=" else re.fullmatch(want, have) is not None
            if ok:
                out.append(({"__name__": metric, **labels} if not name else dict(labels), value))
        if expr.startswith("time() - "):
            out = [(lab, self.now - v) for lab, v in out]
        return out

    def _check(self, kind: str, expr: str) -> None:
        self.calls.append((kind, expr))
        if self.fail:
            raise PrometheusError("Prometheus giả đang tắt")

    def query(self, expr: str) -> list[dict[str, Any]]:
        self._check("query", expr)
        return [{"metric": lab, "value": [self.now, str(v)]} for lab, v in self._select(expr)]

    def query_range(self, expr: str, start: float, end: float, step: float) -> list[dict[str, Any]]:
        self._check("range", expr)
        if expr.startswith("timestamp(ALERTS"):
            return [{"metric": {}, "values": [[t, str(t)] for t in self.alert_samples if start <= t <= end]}]
        n = int((end - start) // step) + 1
        if expr.startswith("timestamp("):
            inner = expr[len("timestamp("):-1]
            rows = []
            for lab, _ in self._select(inner):
                points = [(t, self._last_sample(inner, t)) for t in (start + i * step for i in range(n))]
                rows.append({"metric": lab, "values": [[t, str(ts)] for t, ts in points if ts is not None]})
            return [r for r in rows if r["values"]]
        return [{"metric": lab, "values": [[start + i * step, str(v)] for i in range(n)]} for lab, v in self._select(expr)]

    def _last_sample(self, expr: str, t: float) -> float | None:
        """Mốc mẫu gần nhất tới t như Prometheus thật: scrape mỗi 15 s, nhìn lại tối đa 5 phút."""
        ts = t // 15 * 15
        while ts > t - 300:
            if not any(a <= ts < b and expr.startswith(name) for a, b, name in self.gaps):
                return ts
            ts -= 15
        return None

    def _now(self) -> datetime:
        return self.clock.now() if self.clock else datetime.fromtimestamp(self.now, timezone.utc)

    def alert_rules(self) -> list[AlertRule]:
        self._check("rules", "")
        if self.rules is not None:
            return self.rules
        return [AlertRule("NginxDown", 30, 15, "ok", self._now()), AlertRule("HostHighCpu", 120, 15, "ok", self._now())]

    def started_at(self) -> datetime:
        self._check("runtimeinfo", "")
        return self.started or self._now() - timedelta(days=1)

    def ready(self) -> bool:
        self.calls.append(("ready", ""))
        return self.is_ready and not self.fail


class FakeFaultSSH:
    """obslab-fault giả: nhớ kịch bản đang chạy trên mỗi VM, trả JSON giống bản thật, giả lập lỗi khi cần.

    started_ts/ts là đồng hồ VM = đồng hồ giả + vm_offset (giây).
    """

    def __init__(self, clock) -> None:
        from app.services.fault_ssh import FaultSSHError
        self.Error = FaultSSHError
        self.clock = clock
        self.vm_offset = 0.0
        self.active: dict[str, dict] = {}
        self.calls: list[tuple[str, str]] = []
        self.down: set[str] = set()  # VM không phản hồi (mọi lệnh)
        self.fail_next: tuple[str, int | None] | None = None  # (thông báo, mã thoát; None = không kết nối được)

    def call(self, host: str, command: str) -> dict:
        self.calls.append((host, command))
        if host in self.down:
            raise self.Error(f"{host}: quá 15 s không phản hồi", None)
        if self.fail_next:
            msg, code = self.fail_next
            self.fail_next = None
            raise self.Error(msg, code)
        ts = round(self.clock.now().timestamp() + self.vm_offset, 3)
        words = command.split()
        if words == ["status"]:
            st = self.active.get(host)
            return {"ok": True, "action": "status", "host": host, "ts": ts, "active": bool(st),
                    **({"scenario": st["scenario"]} if st else {})}
        if words == ["recover"]:
            self.active.pop(host, None)
            return {"ok": True, "action": "recover", "host": host, "ts": ts, "active": False}
        scenario, action = words[0], words[1]
        if action == "start":
            if host in self.active:
                raise self.Error("đang có kịch bản khác chạy trên VM này (xem status)", 3)
            self.active[host] = {"scenario": scenario, "params": words[2:]}
            return {"ok": True, "action": "start", "host": host, "ts": ts, "active": True, "scenario": scenario,
                    "params": " ".join(words[2:]), "started_ts": ts, "until_ts": ts + 300}
        self.active.pop(host, None)
        return {"ok": True, "action": "stop", "host": host, "ts": ts, "active": False}


class FakeAlertmanager(SimulatedAlertmanager):
    """Silence trong bộ nhớ; `alerts` là fingerprint các cảnh báo Alertmanager còn giữ; `fail` giả lập mất kết nối."""

    def __init__(self, clock) -> None:
        self.alerts: set[str] = set()
        self.starts: dict[str, datetime] = {}  # cảnh báo còn giữ kèm lúc bắt đầu
        self.fail = False
        super().__init__(clock.now, lambda: set(self.alerts))

    def _check(self) -> None:
        if self.fail:
            raise AlertmanagerError("không kết nối được (giả lập)")

    def create_silence(self, *a, **kw):
        self._check()
        return super().create_silence(*a, **kw)

    def expire_silence(self, silence_id):
        self._check()
        super().expire_silence(silence_id)

    def silence_states(self):
        self._check()
        return super().silence_states()

    def active_fingerprints(self, matchers):
        self._check()
        return super().active_fingerprints(matchers)

    def active_alerts(self):
        self._check()
        return {**super().active_alerts(), **self.starts}


class FakeLabChecks:
    def __init__(self) -> None:
        self.lag: float | None = 0.002
        self.offset: float | None = 0.0  # khớp FakeFaultSSH.vm_offset mặc định
        self.problem: str | None = None
        self.alerts: list[str] = []

    def eval_lag(self):
        return self.lag

    def clock_offset(self, host):
        return self.offset

    def clock_problem(self, host):
        return self.problem

    def active_alerts(self):
        return list(self.alerts)
