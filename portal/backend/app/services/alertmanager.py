"""Client Alertmanager API v2: tạo / hết hạn / liệt kê silence cho lịch bảo trì (BR-15) và đọc cảnh báo (BR-15, BR-16).

Không có bộ nhớ đệm và không thử lại: thao tác ghi do admin bấm, lỗi thì báo ngay (503). Timeout 5 s.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Protocol

import httpx

from app.core.timeutil import parse_am_time


_UNKNOWN = datetime.min.replace(tzinfo=timezone.utc)  # không rõ lúc bắt đầu: coi như vẫn là đợt cũ


class AlertmanagerError(Exception):
    pass


Matchers = list[dict[str, str]]  # [{"name": "host", "value": "web"}, ...], luôn là so khớp bằng


class AlertmanagerAPI(Protocol):
    def create_silence(self, matchers: Matchers, starts_at: datetime, ends_at: datetime, created_by: str,
                       comment: str) -> str: ...
    def expire_silence(self, silence_id: str) -> None: ...
    def silence_states(self) -> dict[str, str]: ...
    def active_fingerprints(self, matchers: Matchers) -> set[str]: ...
    def active_alerts(self) -> dict[str, datetime]: ...


def _iso(t: datetime) -> str:
    return t.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _quote(v: str) -> str:
    return '"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"'


class AlertmanagerClient:
    def __init__(self, base_url: str, timeout: float = 5.0, transport: httpx.BaseTransport | None = None) -> None:
        self._http = httpx.Client(base_url=base_url.rstrip("/"), timeout=timeout, transport=transport)

    def _call(self, method: str, path: str, ok: tuple[int, ...] = (200,), **kw) -> httpx.Response:
        try:
            r = self._http.request(method, path, **kw)
        except httpx.HTTPError as e:
            raise AlertmanagerError(f"không kết nối được ({type(e).__name__})") from None
        if r.status_code not in ok:
            raise AlertmanagerError(f"trả lỗi {r.status_code}: {r.text[:200].strip()}")
        return r

    def _json(self, method: str, path: str, **kw):
        try:
            return self._call(method, path, **kw).json()
        except ValueError:
            raise AlertmanagerError("trả dữ liệu không phải JSON") from None

    def create_silence(self, matchers: Matchers, starts_at: datetime, ends_at: datetime, created_by: str,
                       comment: str) -> str:
        body = {"matchers": [{**m, "isRegex": False, "isEqual": True} for m in matchers], "startsAt": _iso(starts_at),
                "endsAt": _iso(ends_at), "createdBy": created_by, "comment": comment}
        return str(self._json("POST", "/api/v2/silences", json=body)["silenceID"])

    def expire_silence(self, silence_id: str) -> None:
        """Silence đã mất hoặc đã hết hạn thì coi như xong."""
        if self.silence_states().get(silence_id, "expired") == "expired":
            return
        self._call("DELETE", f"/api/v2/silence/{silence_id}", ok=(200, 404))

    def silence_states(self) -> dict[str, str]:
        return {s["id"]: s["status"]["state"] for s in self._json("GET", "/api/v2/silences")}

    def active_fingerprints(self, matchers: Matchers) -> set[str]:
        """Fingerprint các cảnh báo Alertmanager còn giữ (kể cả đang bị silence / inhibit)."""
        params = [("filter", f'{m["name"]}={_quote(m["value"])}') for m in matchers]
        return {a["fingerprint"] for a in self._json("GET", "/api/v2/alerts", params=params)}

    def active_alerts(self) -> dict[str, datetime]:
        """Fingerprint -> lúc bắt đầu của mọi cảnh báo Alertmanager còn giữ (kể cả đang bị silence / inhibit)."""
        return {a["fingerprint"]: parse_am_time(a["startsAt"]) or _UNKNOWN for a in self._json("GET", "/api/v2/alerts")}


class SimulatedAlertmanager:
    """Chế độ xem thử (PORTAL_FAKE_PROMETHEUS=true): silence chỉ nằm trong bộ nhớ, không gọi mạng.

    `firing` trả fingerprint các đợt đang firing của portal, nên đối soát không tự đánh dấu hết cảnh báo mẫu.
    """

    def __init__(self, now: Callable[[], datetime], firing: Callable[[], set[str]]) -> None:
        self._now, self._firing = now, firing
        self.silences: dict[str, dict] = {}

    def create_silence(self, matchers: Matchers, starts_at: datetime, ends_at: datetime, created_by: str,
                       comment: str) -> str:
        sid = str(uuid.uuid4())
        self.silences[sid] = {"matchers": matchers, "starts": starts_at, "ends": ends_at, "by": created_by,
                              "comment": comment}
        return sid

    def expire_silence(self, silence_id: str) -> None:
        if silence_id in self.silences:
            self.silences[silence_id]["ends"] = min(self.silences[silence_id]["ends"], self._now())

    def silence_states(self) -> dict[str, str]:
        now = self._now()
        return {k: "expired" if s["ends"] <= now else "pending" if s["starts"] > now else "active"
                for k, s in self.silences.items()}

    def active_fingerprints(self, matchers: Matchers) -> set[str]:
        return self._firing()

    def active_alerts(self) -> dict[str, datetime]:
        return {f: _UNKNOWN for f in self._firing()}
