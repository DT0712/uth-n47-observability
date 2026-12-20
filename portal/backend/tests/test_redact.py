"""Không để secret lọt ra log: chuỗi kết nối CSDL, JWT secret, token, băm mật khẩu."""

from __future__ import annotations

import io
import logging
import re
import subprocess
import sys
from pathlib import Path

import pytest

from app.core import redact as r
from app.core.config import Settings
from app.core.security import hash_password
from tests.conftest import login

BACKEND = Path(__file__).resolve().parents[1]
DB_PW = "Mk-csdl/rieng@1"
URL = "postgresql+psycopg://portal:Mk-csdl%2Frieng%401@portal-db:5432/portal"
SECRETS = {"PORTAL_JWT_SECRET": "jwt-secret-rat-rieng-0123456789", "PORTAL_WEBHOOK_TOKEN": "webhook-token-rieng",
           "PORTAL_BOOTSTRAP_ADMIN_PASSWORD": "admin-mk-rieng"}


@pytest.fixture(autouse=True)
def _clean():
    """Trả bộ nhớ secret và formatter về như cũ để không ảnh hưởng test khác."""
    known, last = set(r._known), logging.lastResort.formatter
    r._known.clear()
    yield
    r._known.clear()
    r._known.update(known)
    logging.lastResort.setFormatter(last)


@pytest.mark.parametrize("text,expected", [
    ("postgresql://portal:bimat@portal-db:5432/portal", "postgresql://portal:***@portal-db:5432/portal"),
    ("postgresql+psycopg://portal:bimat@db/x", "postgresql+psycopg://portal:***@db/x"),
    ("postgresql://portal:bi@m/at@db/x lỗi", "postgresql://portal:***@db/x lỗi"),  # mật khẩu chưa mã hóa URL
    ("host=db user=portal password=bimat dbname=x", "host=db user=portal password=*** dbname=x"),
    ("GET /api/x?page=1&access_token=bimat&a=2", "GET /api/x?page=1&access_token=***&a=2"),
    ("PORTAL_JWT_SECRET=bimat", "PORTAL_JWT_SECRET=***"),
    ("Authorization: Bearer abc.def-123", "Authorization: Bearer ***"),
    ("token eyJhbGciOiJI.eyJzdWIiOiIx.ab_c-1 hết", "token *** hết"),
], ids=["url", "psycopg", "chua-ma-hoa", "libpq", "query", "env", "bearer", "jwt"])
def test_che_theo_dang(text, expected):
    assert r.redact(text) == expected


@pytest.mark.parametrize("text", [
    "sqlite:///./portal-dev.db", "http://prometheus:9090/api/v1/query", "Lần chạy #15: không gỡ được lỗi (web: quá 20 s)",
    '127.0.0.1:33578 - "GET /api/health HTTP/1.1" 200 OK', "postgresql://portal@db/x"])
def test_giu_nguyen_dong_khong_co_secret(text):
    assert r.redact(text) == text


def test_che_bam_mat_khau():
    h = hash_password("x", 4)
    assert r.redact(f"[parameters: ('op1', '{h}', 'operator')]") == "[parameters: ('op1', '***', 'operator')]"


def test_che_theo_gia_tri_va_repr():
    s = Settings(DATABASE_URL=URL, **SECRETS)
    r.register(s)
    for v in (DB_PW, "Mk-csdl%2Frieng%401", *SECRETS.values()):
        assert r.redact(f"lỗi lạ <{v}>") == "lỗi lạ <***>"
        assert v not in repr(s) and v not in str(s)


def test_secret_qua_ngan_khong_che_theo_gia_tri():
    r.register(Settings(DATABASE_URL="sqlite://", PORTAL_JWT_SECRET="a", PORTAL_WEBHOOK_TOKEN="", PORTAL_BOOTSTRAP_ADMIN_PASSWORD="web"))
    assert r.redact("máy web, cảnh báo a") == "máy web, cảnh báo a"


@pytest.mark.parametrize("name", ["", "uvicorn", "uvicorn.access"])
def test_install_che_ca_tham_so_va_traceback(name):
    """Như uvicorn: handler có sẵn formatter. Gọi nhiều lần chỉ bọc một lần."""
    out, logger = io.StringIO(), logging.getLogger(name)
    h = logging.StreamHandler(out)
    h.setFormatter(logging.Formatter("%(levelname)s: %(message)s"))
    logger.addHandler(h)
    try:
        s = Settings(DATABASE_URL=URL, **SECRETS)
        r.install(s)
        r.install(s)
        assert isinstance(h.formatter, r.RedactingFormatter) and not isinstance(h.formatter.inner, r.RedactingFormatter)
        try:
            raise RuntimeError(f"không nối được {URL}")
        except RuntimeError:
            logger.error("token %s", SECRETS["PORTAL_WEBHOOK_TOKEN"], exc_info=True)
    finally:
        logger.removeHandler(h)
    text = out.getvalue()
    assert text.startswith("ERROR: token ***") and "Traceback" in text and "portal:***@portal-db" in text
    assert "rieng" not in text


def test_log_cua_app_khi_root_chua_co_handler():
    """Trong container root không có handler: cảnh báo của app đi qua logging.lastResort."""
    r.install(Settings(DATABASE_URL=URL, **SECRETS))
    record = logging.LogRecord("app.x", logging.WARNING, __file__, 1, "nối %s", (URL,), None)
    assert logging.lastResort.format(record) == "nối postgresql+psycopg://portal:***@portal-db:5432/portal"


def run_migrate(url: str) -> subprocess.CompletedProcess:
    import os
    return subprocess.run([sys.executable, "-m", "app.db.migrate"], cwd=BACKEND, capture_output=True, text=True, encoding="utf-8",
                          timeout=120, env={**os.environ, "DATABASE_URL": url, "PYTHONIOENCODING": "utf-8", **SECRETS})


def test_migrate_thanh_cong_in_url_da_che(tmp_path):
    cp = run_migrate(f"sqlite:///{(tmp_path / 'a.db').as_posix()}?password=Mk-rieng-1")
    # sqlite bỏ qua không được tham số lạ thì cũng phải che
    assert "Mk-rieng-1" not in cp.stdout + cp.stderr
    ok = run_migrate(f"sqlite:///{(tmp_path / 'b.db').as_posix()}")
    assert ok.returncode == 0, ok.stderr
    assert "Đã nâng CSDL lên phiên bản mới nhất: sqlite:///" in ok.stdout


@pytest.mark.parametrize("url,expect", [
    # không nối được (cổng 1). Tên CSDL là portal_test vì pytest bật chốt chặn chỉ CSDL tạm (app/db/guard.py)
    ("postgresql+psycopg://portal:Mk-rieng-1@127.0.0.1:1/portal_test", "Traceback"),
    # sai dạng: SQLAlchemy in nguyên chuỗi trong thông báo; chốt chặn từ chối trước khi tới SQLAlchemy
    ("postgresql+psycopg:/portal:Mk-rieng-1@127.0.0.1/portal_test", "[chốt chặn CSDL]"),
], ids=["khong-noi-duoc", "sai-dang"])
def test_migrate_loi_khong_lo_mat_khau_va_bao_that_bai(url, expect):
    cp = run_migrate(url)
    assert cp.returncode == 1 and expect in cp.stderr  # entrypoint dựa vào mã thoát để thử lại
    assert "Mk-rieng-1" not in cp.stdout + cp.stderr


def test_luong_dang_nhap_va_tao_nguoi_dung_khong_ghi_secret(client, settings, caplog):
    caplog.set_level(logging.DEBUG)
    h = login(client, "admin", "admin-pass-123")
    client.post("/api/auth/login", json={"username": "admin", "password": "sai-mat-khau-9"})
    client.post("/api/users", headers=h, json={"username": "op9", "password": "mk-op9-rieng", "role": "operator"})
    raw = "\n".join(f"{x.getMessage()} {x.exc_text or ''}" for x in caplog.records)
    audit = client.get("/api/audit?page_size=50", headers=h).text
    for v in ("admin-pass-123", "sai-mat-khau-9", "mk-op9-rieng", settings.jwt_secret, settings.webhook_token, h["Authorization"][7:]):
        assert v not in raw and v not in audit


def test_provision_khong_dat_mat_khau_tren_dong_lenh_sudo():
    """sudo ghi nguyên dòng lệnh, kể cả biến của --preserve-env, vào journald và auth.log."""
    root = BACKEND.parents[1] / "provision"
    if not root.is_dir():
        pytest.skip("không có thư mục provision")
    for f in root.glob("*.sh"):
        text = re.sub(r"\\\n\s*", " ", f.read_text(encoding="utf-8"))
        for line in text.splitlines():
            if re.match(r"\s*sudo\b", line):
                assert not re.search(r"PASSWORD|SECRET|TOKEN", line), f"{f.name}: {line}"
