"""Tự đối chiếu các đợt "đang kích hoạt" với Alertmanager và Prometheus (BR-16).

Lab tắt (hoặc portal mất kết nối) trước khi Alertmanager gửi "resolved" thì portal không bao giờ nhận được tin đó: lần bật sau
Alertmanager không còn nhớ cảnh báo, đợt kẹt ở firing và sự cố không đóng được (BR-01). Luồng nền hỏi lại định kỳ, kể từ lúc khởi động.

Một đợt chỉ được coi là đã hết khi mọi lần hỏi liên tiếp đều thấy:
- Alertmanager không còn giữ cảnh báo đó, và Prometheus cũng không báo firing; hoặc
- Alertmanager đang giữ chính cảnh báo đó nhưng bắt đầu muộn hơn, tức là đã sang đợt khác.

"Không thấy" chưa chắc là đã hết: vừa bật lab, vừa tỉnh dậy sau khi máy ngủ, hay luật đang lỗi thì hai nơi cũng trống. Vì vậy phải đủ cả:
- CONFIRM (5 phút) và MIN_ASKS (10) lần hỏi liên tiếp; hai lần hỏi cách nhau quá MAX_GAP thì đếm lại;
- ở mỗi lần hỏi, mọi luật cảnh báo đã nạp, không lỗi, vừa được đánh giá; một nơi không trả lời cũng đếm lại;
- luật được đánh giá ít nhất 2 chu kỳ từ lúc bắt đầu đếm;
- chính Prometheus đã chạy lâu hơn `for` dài nhất (đọc từ API luật) cộng STARTUP_MARGIN.
Vẫn gỡ nhầm thì tin nhắc lại của Alertmanager chuyển đợt về đang kích hoạt (alert_ingest._reopen_stale).
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import Clock
from app.db import models as m
from app.db.models import LAB_TEST_ALERT
from app.services.alert_ingest import _iso, resolve_stale
from app.services.alertmanager import AlertmanagerAPI, AlertmanagerError
from app.services.prometheus import AlertRule, PrometheusAPI, PrometheusError, as_float, selector

log = logging.getLogger(__name__)

CONFIRM = timedelta(minutes=5)
MIN_ASKS = 10
MAX_GAP = timedelta(minutes=2)
STARTUP_MARGIN = timedelta(minutes=1)
EVAL_SLACK = timedelta(seconds=15)  # đánh giá chậm hoặc lệch nhịp một chút vẫn là "vừa đánh giá"
SAME_START = timedelta(seconds=1)  # sai số làm tròn của startsAt
GAP_S = 300.0  # cảnh báo vắng quá bấy lâu trong lịch sử Prometheus thì coi là đợt khác


@dataclass(frozen=True)
class Missing:
    since: datetime  # lần đầu thấy vắng
    asked: int = 0  # số lần hỏi liên tiếp đều vắng

    def seen(self) -> Missing:
        return Missing(self.since, self.asked + 1)


class AlertReconciler:
    def __init__(self, am: AlertmanagerAPI, prom: PrometheusAPI, clock: Clock, session: Callable[[], Session],
                 tick_s: float = 30.0) -> None:
        self.am, self.prom, self.clock, self.session, self.tick_s = am, prom, clock, session, tick_s
        self._missing: dict[int, Missing] = {}  # theo id đợt; mất khi portal khởi động lại là đúng ý
        self._last_tick: datetime | None = None
        self._held: str | None = None
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is None:
            self._thread = threading.Thread(target=self._loop, name="alert-reconcile", daemon=True)
            self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=5)

    def _loop(self) -> None:
        while not self._stop.wait(self.tick_s):
            try:
                self.tick()
            except Exception:
                self._missing.clear()
                log.exception("alert-reconcile tick lỗi")

    def tick(self) -> int:
        """Một lần đối chiếu; trả số đợt vừa đánh dấu hết. Không có đợt nào đang firing thì không gọi mạng."""
        with self.session() as db:
            episodes = list(db.scalars(select(m.AlertEpisode).where(m.AlertEpisode.status == "firing")
                                       .order_by(m.AlertEpisode.id)))
            now = self.clock.now()
            if self._last_tick is None or not timedelta(0) <= now - self._last_tick <= MAX_GAP:
                self._missing.clear()  # máy ảo tạm dừng, laptop ngủ, đồng hồ nhảy: những gì thấy trước đó không còn giá trị
            self._last_tick = now
            if not episodes:
                self._missing.clear()
                return 0
            hold = None
            try:
                known = self.am.active_alerts()
                firing = {(r["metric"].get("alertname"), r["metric"].get("instance", ""))
                          for r in self.prom.query('ALERTS{alertstate="firing"}')}
                gone = {e.id: why for e in episodes if (why := self._gone(e, known, firing))}
                rules = self._trusted_rules(now) if gone else []
                self._missing = {i: self._missing.get(i, Missing(now)).seen() for i in gone}
                due = [e for e in episodes if e.id in gone and self._missing[e.id].asked >= MIN_ASKS
                       and now - self._missing[e.id].since >= CONFIRM]
                if due:
                    hold, due = self._gate(due, rules, now)
                ends = {e.id: self._last_seen(e, now) for e in due}
            except (AlertmanagerError, PrometheusError) as e:
                self._missing.clear()
                self._hold(f"{e}; đếm lại từ đầu")
                return 0
            self._hold(hold)
            done = 0
            for ep in due:
                if resolve_stale(db, ep.id, now, ends[ep.id], gone[ep.id]):
                    db.commit()
                    done += 1
                    # WARNING: luôn hiện trong log container, không cần cấu hình mức log
                    log.warning("Tự đối chiếu: đánh dấu hết đợt #%s của sự cố #%s | cảnh báo %s | máy %s | bắt đầu %s | "
                                "lần cuối còn thấy %s | gỡ lúc %s | lý do: %s", ep.id, ep.incident_id, ep.alertname,
                                ep.host or ep.instance, _iso(ep.starts_at), _iso(ends[ep.id]), _iso(now), gone[ep.id])
                else:
                    db.rollback()  # vừa hết theo đường webhook; nhả khóa dòng
                self._missing.pop(ep.id, None)
            return done

    def _hold(self, reason: str | None) -> None:
        """Ghi lý do chưa gỡ được, chỉ khi lý do đổi (hỏi mỗi 30 giây, không làm đầy log)."""
        if reason and reason != self._held:
            log.warning("Tự đối chiếu: chưa gỡ đợt nào, %s", reason)
        self._held = reason

    def _trusted_rules(self, now: datetime) -> list[AlertRule]:
        """Danh sách cảnh báo trống chỉ đáng tin khi mọi luật đã nạp, không lỗi và vừa được đánh giá."""
        rules = self.prom.alert_rules()
        if not rules:
            raise PrometheusError("Prometheus chưa nạp luật cảnh báo nào")
        for r in rules:
            if r.health != "ok":
                raise PrometheusError(f"luật {r.name} của Prometheus chưa đánh giá được ({r.health})")
            if r.last_evaluation is None or now - r.last_evaluation > timedelta(seconds=2 * r.interval_s) + EVAL_SLACK:
                raise PrometheusError(f"luật {r.name} của Prometheus lâu rồi không được đánh giá")
        return rules

    def _gate(self, due: list[m.AlertEpisode], rules: list[AlertRule],
              now: datetime) -> tuple[str | None, list[m.AlertEpisode]]:
        """Điều kiện cuối trước khi gỡ: (lý do còn chờ, các đợt được gỡ)."""
        started, longest = self.prom.started_at(), max(rules, key=lambda r: r.for_s)
        ready_at = started + timedelta(seconds=longest.for_s) + STARTUP_MARGIN
        if now <= ready_at:
            return (f"Prometheus mới khởi động lúc {_iso(started)}, chờ tới {_iso(ready_at)} "
                    f"(`for` dài nhất {longest.for_s:g} giây của {longest.name}, cộng 1 phút)"), []
        names, ok, hold = {r.name for r in rules}, [], None
        for e in due:
            since = self._missing[e.id].since
            if e.alertname not in names and e.alertname != LAB_TEST_ALERT:  # check_lab gửi thẳng Alertmanager, không có luật
                hold = f"Prometheus không có luật {e.alertname} (đợt #{e.id}) nên không xác nhận được là đã hết"
            elif any(r.last_evaluation < since + timedelta(seconds=2 * r.interval_s) for r in rules):
                hold = "luật cảnh báo chưa được đánh giá đủ 2 chu kỳ từ lúc bắt đầu đếm"
            else:
                ok.append(e)
        return hold, ok

    @staticmethod
    def _gone(ep: m.AlertEpisode, known: dict[str, datetime], firing: set[tuple[str | None, str]]) -> str | None:
        """Lý do coi đợt này là vắng; None nếu vẫn còn."""
        if ep.fingerprint in known:
            if known[ep.fingerprint] > ep.starts_at + SAME_START:
                return f"Alertmanager đã sang đợt mới của cùng cảnh báo (bắt đầu {_iso(known[ep.fingerprint])})"
            return None
        return None if (ep.alertname, ep.instance) in firing else "Alertmanager và Prometheus không còn cảnh báo này"

    def _last_seen(self, ep: m.AlertEpisode, now: datetime) -> datetime:
        """Lần cuối Prometheus còn thấy cảnh báo của đợt này; không có lịch sử thì lấy lần cuối Alertmanager báo cho portal."""
        labels = {k: ep.labels[k] for k in ("alertname", "instance", "job", "service") if ep.labels.get(k)}
        start, end = ep.starts_at.timestamp(), now.timestamp()
        step = max(15.0, (end - start) // 10000 + 1)  # Prometheus giới hạn 11000 điểm mỗi truy vấn
        # timestamp(): giờ của mẫu thật, không phải giờ truy vấn (Prometheus lặp lại mẫu cũ tới 5 phút sau khi bị tắt ngang)
        rows = self.prom.query_range(f'timestamp({selector("ALERTS", {**labels, "alertstate": "firing"})})', start, end, step)
        last = ep.last_received_at.timestamp()
        for seen in sorted({t for r in rows for _, v in r["values"] if (t := as_float(v)) is not None and t >= start}):
            if seen - last > max(GAP_S, 2 * step):
                break
            last = max(last, seen)
        return min(datetime.fromtimestamp(last, timezone.utc), now)
