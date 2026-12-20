"""Chốt chặn CSDL: test và script không bao giờ mở được CSDL thật; thiếu cấu hình thì dừng thay vì dùng portal-dev.db.

Các tình huống "bình thường" chạy trong tiến trình con: tiến trình pytest luôn ở chế độ chỉ CSDL tạm, không tắt được.
Không test nào ở đây cần chạm vào file portal-dev.db thật.
"""

from __future__ import annotations

import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

from app.core.config import Settings
from app.db import guard
from app.db.base import make_engine
from app.dev_copy import make_copy

BACKEND = Path(__file__).resolve().parents[1]


def run(code: str, cwd: Path = BACKEND, **env: str) -> subprocess.CompletedProcess:
    clean = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL", guard.STRICT, guard.USE_DEV)}
    return subprocess.run([sys.executable, "-X", "utf8", "-c", code], cwd=cwd, capture_output=True, encoding="utf-8",
                          env={**clean, "PYTHONPATH": str(BACKEND), **env}, timeout=60)


URL = "from app.core.config import Settings; from app.db import guard; u = Settings().database_url; guard.check(u); print(u)"


@pytest.mark.parametrize("url", [
    guard.REAL_URL, "sqlite:///./portal-dev.db", "sqlite:///PORTAL-DEV.DB", "sqlite:////noi/khac/portal-dev.db",
    "sqlite:///file:portal-dev.db?mode=ro&uri=true", "postgresql+psycopg://u:p@portal-db/portal", "sqlite:///./khac.db", "", "xau"])
def test_che_do_test_tu_choi(url):
    with pytest.raises(guard.DatabaseRefused):
        make_engine(url)


def test_che_do_test_nhan_csdl_tam(tmp_path):
    for url in ("sqlite://", f"sqlite:///{(tmp_path / 'a.db').as_posix()}"):
        make_engine(url).dispose()
    guard.check("postgresql+psycopg://u:p@portal-db/portal_test")


PG = "postgresql+psycopg://u:matkhau@127.0.0.1:9/"


@pytest.mark.parametrize("url", [PG + n for n in (
    "portal", "khac_test", "portal_test2", "my_portal_test", "PORTAL_TEST", "portal_test ", "", "postgres",
    "portal_test?dbname=portal", "portal_test?service=that", "portal_test?host=portal-db")]
    + ["mysql+pymysql://u:p@h/portal_test"])
def test_postgresql_chi_nhan_dung_portal_test(url):
    with pytest.raises(guard.DatabaseRefused):
        guard.check(url)


@pytest.mark.parametrize("name, ok", [("portal", False), ("khac_test", False), ("portal_test", True)])
def test_pytest_dung_ngay_khi_sai_ten_va_in_chuoi_ket_noi(name, ok):
    r = subprocess.run([sys.executable, "-X", "utf8", "-m", "pytest", "--collect-only", "-p", "no:cacheprovider", "tests/test_auth.py"],
                       cwd=BACKEND, capture_output=True, encoding="utf-8", timeout=60,
                       env={**os.environ, "PORTAL_TEST_DATABASE_URL": PG + name})
    out = r.stdout + r.stderr
    assert "matkhau" not in out
    if ok:
        assert r.returncode == 0 and "CSDL test: postgresql+psycopg://u:***@127.0.0.1:9/portal_test" in out
    else:
        assert r.returncode != 0 and "phải là PostgreSQL tên đúng 'portal_test'" in out and "test_auth.py" not in out


def test_may_chu_bao_ten_khac_thi_khong_xoa(monkeypatch):
    """URL đúng nhưng máy chủ (ví dụ proxy) đưa tới CSDL khác: dừng trước DROP SCHEMA."""
    from tests import conftest
    ran = []

    class Conn:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def scalar(self, q): return "portal"
        def execute(self, q): ran.append(str(q))

    monkeypatch.setattr(conftest, "TEST_DATABASE_URL", PG + "portal_test")
    monkeypatch.setattr(conftest, "create_engine", lambda url: type("E", (), {"begin": lambda s: Conn(), "dispose": lambda s: None})())
    with pytest.raises(guard.DatabaseRefused):
        conftest.reset_test_database()
    assert ran == []


def test_bien_cho_phep_khong_mo_duoc_khoa_trong_test(monkeypatch):
    monkeypatch.setenv(guard.USE_DEV, "1")
    assert Settings().database_url == ""
    with pytest.raises(guard.DatabaseRefused):
        make_engine(guard.REAL_URL)


def test_mo_truc_tiep_bang_sqlite3_cung_bi_chan(tmp_path):
    fake = tmp_path / "portal-dev.db"  # cùng tên, ở thư mục tạm: nếu chốt hỏng cũng không chạm file thật
    for target in (str(fake), fake, f"{fake.as_uri()}?mode=ro"):
        with pytest.raises(guard.DatabaseRefused):
            sqlite3.connect(target, uri=str(target).startswith("file:"))
    assert not fake.exists()


def test_khong_dat_bien_thi_dung_va_nhac_ten_dung():
    r = run(URL)
    assert r.returncode == 1 and "Chưa đặt DATABASE_URL" in r.stderr
    r = run(URL, PORTAL_DATABASE_URL="sqlite:///tam.db")  # đúng lỗi gõ nhầm ngày 16/12/2026
    assert r.returncode == 1 and "PORTAL_DATABASE_URL: có phải định đặt DATABASE_URL?" in r.stderr


def test_csdl_mau_can_cho_phep_ro_rang():
    r = run(URL, DATABASE_URL=guard.REAL_URL)
    assert r.returncode == 1 and "là CSDL thật" in r.stderr
    r = run(URL, PORTAL_USE_DEV_DB="1")
    assert r.returncode == 0 and r.stdout.strip() == guard.REAL_URL
    r = run(URL, PORTAL_USE_DEV_DB="1", PORTAL_DB_GUARD="temp")
    assert r.returncode == 1


def test_cac_lenh_dung_ngay_khi_thieu_bien(tmp_path):
    for module in ("app.db.migrate", "app.dev_seed"):
        r = run(f"import runpy; runpy.run_module({module!r}, run_name='__main__')", cwd=tmp_path)
        assert r.returncode == 1 and "chốt chặn CSDL" in r.stderr, module
    r = run("from app.main import app", cwd=tmp_path)
    assert r.returncode == 1 and "chốt chặn CSDL" in r.stderr
    r = run("from app.dev_seed import main; main()", cwd=tmp_path, DATABASE_URL="postgresql+psycopg://u:p@127.0.0.1:9/portal")
    assert r.returncode == 1 and "chỉ nạp dữ liệu mẫu vào SQLite" in r.stderr
    assert list(tmp_path.iterdir()) == []


def test_ban_sao_khong_doi_nguon(tmp_path):
    source = tmp_path / "nguon.db"
    with sqlite3.connect(source) as c:
        c.execute("create table t (x)")
        c.execute("insert into t values (1)")
    c.close()
    before = source.read_bytes()
    folder = tmp_path / "sao"
    folder.mkdir()
    copy = sqlite3.connect(make_copy(folder, source))
    copy.execute("insert into t values (2)")
    copy.commit()
    assert copy.execute("select count(*) from t").fetchone() == (2,)
    copy.close()
    assert source.read_bytes() == before
