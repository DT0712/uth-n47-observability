"""Đối chiếu CSV của portal với tools/detection_time.py trên CÙNG dữ liệu: phát lại các đợt đo thật của GĐ3
(docs/05-thu-nghiem/du-lieu; đợt 1 là đợt không hợp lệ vì SC-04) qua API + webhook của portal, xuất CSV, rồi so header và từng giá trị."""

from __future__ import annotations

import csv
import importlib.util
import io
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest

from tests.conftest import login
from tests.test_faults import start
from tests.test_incidents import payload, send

REPO = Path(__file__).resolve().parents[3]
DATA = REPO / "docs" / "05-thu-nghiem" / "du-lieu"
REPORT = "/api/reports/fault-runs"
# Header của bản đã commit trước khi nâng cấp (54e1709), chép nguyên văn
COLUMNS_21 = ("run_id,case,scenario,target,params,injected_at,valid,invalid_reason,detected,first_alert,first_s,root_alert,"
              "root_s,extra_alerts,recover_noise,unrelated_alerts,recovered_at,root_resolved_s,stop_reason,vm_clock_offset_s,"
              "eval_lag_s").split(",")
# Cột cùng tên ở hai file. Portal không có fault_id (dùng run_id) và gộp extra_before_root + extra_after_root thành extra_alerts;
# tool không có stop_reason.
TEXT = ("case", "target", "injected_at", "valid", "detected", "first_alert", "root_alert", "recovered_at")
NUMBERS = ("first_s", "root_s", "root_resolved_s")
EXACT = ("vm_clock_offset_s", "eval_lag_s")


@pytest.fixture(scope="module")
def tool():
    sys.path.insert(0, str(REPO / "tools"))
    try:
        spec = importlib.util.spec_from_file_location("detection_time", REPO / "tools" / "detection_time.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        yield mod
    finally:
        sys.path.remove(str(REPO / "tools"))


def lines(name: str) -> list[dict]:
    return [json.loads(x) for x in (DATA / name).read_text(encoding="utf-8").splitlines() if x.strip()]


def replay(app, client, clock, ssh, checks, events: list[dict], alerts: list[dict]) -> dict[str, str]:
    """Phát lại đúng mốc giờ: gây lỗi, nhận từng cảnh báo, gỡ lỗi. Portal tự khớp và tự tính."""
    def at(ts: float) -> None:
        clock._t = datetime.fromtimestamp(round(ts, 3), tz=timezone.utc)

    def tick(ts: float) -> None:
        at(ts)
        app.state.fault_runner.tick()

    queue = sorted(alerts, key=lambda a: a["received_ts"])

    def deliver(until: float) -> None:
        while queue and queue[0]["received_ts"] <= until:
            a = queue.pop(0)
            at(a["received_ts"])
            send(client, payload({k: a[k] for k in ("status", "labels", "annotations", "startsAt", "endsAt", "fingerprint")}))
            app.state.fault_runner.tick()

    h: dict[str, str] = {}
    for i, ev in enumerate(events):
        t0, t_rec = ev["injected_ts_receiver"], ev["recovered_ts_receiver"]
        deliver(t0)
        at(t0)
        h = login(client, "admin", "admin-pass-123")
        ssh.vm_offset = checks.offset = ev.get("vm_clock_offset_s") or 0.0
        checks.lag = ev.get("eval_lag_s")
        r = start(client, h, scenario=ev["scenario"].split(":")[0], host=ev["target"], params=ev["params"], hold_s=int(t_rec - t0), stop_on_alert=False)
        assert r.status_code == 202, r.text
        deliver(t_rec)
        tick(t_rec)  # hết thời gian giữ: portal gỡ lỗi
        nxt = events[i + 1]["injected_ts_receiver"] if i + 1 < len(events) else t_rec + 900
        deliver(min(t_rec + 181, nxt - 2))
        tick(min(t_rec + 181, nxt - 1))
    at(events[-1]["recovered_ts_receiver"] + 1000)
    return login(client, "admin", "admin-pass-123")


def export(client, h, extra: str = "") -> tuple[list[str], list[dict[str, str]]]:
    r = client.get(f"{REPORT}?format=csv&valid_only=false{extra}", headers=h)
    assert r.status_code == 200
    reader = csv.DictReader(io.StringIO(r.content.decode("utf-8-sig")))
    return list(reader.fieldnames or []), list(reader)


def names(s: str) -> list[str]:
    """"EndpointSlow[http://web/health]=84.2" (tool) và "EndpointSlow@84.2s" (portal) -> tên cảnh báo."""
    return sorted(re.match(r"\w+", x.strip()).group() for x in s.split(";") if x.strip())


@pytest.mark.parametrize("suite", ["gd3-dot1", "gd3-dot2", "gd3-dot3", "gd3-dot4", "gd3-dot5"])
def test_csv_portal_khop_detection_time(app, client, clock, ssh, checks, tool, suite, tmp_path):
    events, alerts = sorted(lines(f"{suite}-su-kien.jsonl"), key=lambda e: e["injected_ts_receiver"]), lines(f"{suite}-canh-bao.jsonl")
    expected = list(csv.DictReader(io.StringIO((DATA / f"{suite}.csv").read_text(encoding="utf-8-sig"))))
    fresh = tool.analyse(events, alerts, 900, 2)  # chạy lại công cụ, không chỉ tin file đã lưu
    assert [r["fault_id"] for r in fresh] == [r["fault_id"] for r in expected]
    h = replay(app, client, clock, ssh, checks, events, alerts)
    header, rows = export(client, h)
    assert header == COLUMNS_21
    assert len(rows) == len(fresh) == len(events)
    diffs = []
    for p, t in zip(rows, fresh):
        def check(col: str, ok: bool, a, b) -> None:
            if not ok:
                diffs.append(f"{t['fault_id']} {col}: portal={a!r} tool={b!r}")
        for c in TEXT:
            check(c, p[c] == str(t[c]), p[c], t[c])
        for c in NUMBERS:
            a, b = p[c], t[c]
            check(c, (a == "" and b is None) or (a != "" and b is not None and abs(float(a) - b) <= 0.06), a, b)
        for c in EXACT:
            check(c, (p[c] or None) == (None if t[c] is None else str(t[c])), p[c], t[c])
        # CLI ghi "service-stop:nginx", portal ghi "service-stop" + params service=nginx (khác từ đầu, không do nâng cấp)
        check("scenario", p["scenario"] == t["scenario"].split(":")[0], p["scenario"], t["scenario"])
        # Portal ghi cả tham số mặc định (vd. percent=95), CLI chỉ ghi tham số được truyền
        check("params", set(filter(None, t["params"].split(";"))) <= set(p["params"].split(";")), p["params"], t["params"])
        check("extra", names(p["extra_alerts"]) == names(t["extra_before_root"] + ";" + t["extra_after_root"]),
              p["extra_alerts"], (t["extra_before_root"], t["extra_after_root"]))
        for c in ("recover_noise", "unrelated_alerts"):
            check(c, names(p[c]) == names(t[c]), p[c], t[c])
    assert diffs == []
