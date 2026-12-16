"""Tự đối chiếu các đợt "đang kích hoạt" với Alertmanager và Prometheus (BR-16).

Lab tắt (hoặc portal mất kết nối) trước khi Alertmanager gửi "resolved" thì portal không bao giờ nhận được tin đó: lần bật sau
Alertmanager không còn nhớ cảnh báo, đợt kẹt ở firing và sự cố không đóng được (BR-01). Luồng nền hỏi lại định kỳ, kể từ lúc khởi động.

Một đợt chỉ được coi là đã hết khi, trong suốt CONFIRM và ở mọi lần hỏi:
- Alertmanager không còn giữ cảnh báo đó, và Prometheus cũng không báo firing; hoặc
- Alertmanager đang giữ chính cảnh báo đó nhưng bắt đầu muộn hơn, tức là đã sang đợt khác.
Cần chờ vì ngay sau khi bật lab cả hai nơi đều trống cho tới khi luật đủ thời gian `for` (dài nhất 2 phút). Một nơi không trả lời thì
đếm lại từ đầu. Kết luận nhầm cũng không mất cảnh báo: còn firing thật thì Alertmanager gửi lại theo repeat_interval và có đợt mới.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import Clock
from app.db import models as m
from app.services.alert_ingest import resolve_stale
from app.services.alertmanager import AlertmanagerAPI, AlertmanagerError
from app.services.prometheus import PrometheusAPI, PrometheusError, as_float, selector

log = logging.getLogger(__name__)

CONFIRM = timedelta(minutes=5)
SAME_START = timedelta(seconds=1)  # sai số làm tròn của startsAt
GAP_S = 300.0  # cảnh báo vắng quá bấy lâu trong lịch sử Prometheus thì coi là đợt khác


class AlertReconciler:
    def __init__(self, am: AlertmanagerAPI, prom: PrometheusAPI, clock: Clock, session: Callable[[], Session],
                 tick_s: float = 30.0) -> None:
        self.am, self.prom, self.clock, self.session, self.tick_s = am, prom, clock, session, tick_s
        self._missing: dict[int, datetime] = {}  # id đợt -> lần đầu thấy vắng; mất khi portal khởi động lại là đúng ý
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
                log.exception("alert-reconcile tick lỗi")

    def tick(self) -> int:
        """Một lần đối chiếu; trả số đợt vừa đánh dấu hết. Không có đợt nào đang firing thì không gọi mạng."""
        with self.session() as db:
            episodes = list(db.scalars(select(m.AlertEpisode).where(m.AlertEpisode.status == "firing")
                                       .order_by(m.AlertEpisode.id)))
            if not episodes:
                self._missing.clear()
                return 0
            try:
                known = self.am.active_alerts()
                firing = {(r["metric"].get("alertname"), r["metric"].get("instance", ""))
                          for r in self.prom.query('ALERTS{alertstate="firing"}')}
                now = self.clock.now()
                self._missing = {e.id: self._missing.get(e.id, now) for e in episodes if self._gone(e, known, firing)}
                due = [(e.id, self._last_seen(e, now)) for e in episodes
                       if e.id in self._missing and now - self._missing[e.id] >= CONFIRM]
            except (AlertmanagerError, PrometheusError) as e:
                self._missing.clear()
                log.warning("Chưa đối chiếu được cảnh báo đang kích hoạt: %s", e)
                return 0
            done = 0
            for episode_id, ends_at in due:
                done += resolve_stale(db, episode_id, now, ends_at)
                db.commit()
                self._missing.pop(episode_id, None)
            if done:
                log.info("Đối chiếu: đánh dấu hết %d đợt cảnh báo bị kẹt", done)
            return done

    @staticmethod
    def _gone(ep: m.AlertEpisode, known: dict[str, datetime], firing: set[tuple[str | None, str]]) -> bool:
        if ep.fingerprint in known:
            return known[ep.fingerprint] > ep.starts_at + SAME_START
        return (ep.alertname, ep.instance) not in firing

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
