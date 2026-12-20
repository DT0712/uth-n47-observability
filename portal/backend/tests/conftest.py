"""Fixture chung: app với SQLite trong bộ nhớ (đã chạy migration), đồng hồ giả, TestClient.

Không cần lab, Prometheus hay mạng: mọi phụ thuộc ngoài được thay bằng bản giả.

Chạy với PostgreSQL (kiểm ràng buộc có điều kiện, CHECK, FOR UPDATE trên CSDL thật):
  PORTAL_TEST_DATABASE_URL=postgresql+psycopg://user:pass@host/portal_test pytest
Mỗi test xóa sạch schema public của CSDL đó rồi chạy migration lại, nên tên CSDL phải đúng là portal_test, khác thì dừng
(app/db/guard.py). Dòng đầu của pytest in ra chuỗi kết nối đang dùng, đã che mật khẩu.
"""

from __future__ import annotations

import os

from app.db import guard

# Trước mọi import khác của app: test không bao giờ mở được portal-dev.db hay CSDL thật, kể cả khi máy đang đặt sẵn biến môi trường
guard.enforce_temp_only()
os.environ.pop("DATABASE_URL", None)

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.clock import FakeClock
from app.core.config import Settings
from app.db.migrate import upgrade
from app.main import create_app
from tests.fakes import FakeAlertmanager, FakeFaultSSH, FakeLabChecks, FakePrometheus


TEST_DATABASE_URL = os.environ.get("PORTAL_TEST_DATABASE_URL", "")


def pytest_configure(config) -> None:
    if TEST_DATABASE_URL:
        guard.check(TEST_DATABASE_URL)  # sai tên thì dừng trước khi nạp test nào


def pytest_sessionstart(session) -> None:  # không dùng pytest_report_header: dự án chạy -q nên phần đó bị ẩn
    shown = make_url(TEST_DATABASE_URL).render_as_string(hide_password=True) if TEST_DATABASE_URL else "SQLite trong bộ nhớ"
    session.config.get_terminal_writer().line(f"CSDL test: {shown}")


def reset_test_database() -> str:
    """URL CSDL cho test: SQLite trong bộ nhớ, hoặc PostgreSQL đã xóa sạch schema khi có PORTAL_TEST_DATABASE_URL."""
    if not TEST_DATABASE_URL:
        return "sqlite://"
    guard.check(TEST_DATABASE_URL)
    engine = create_engine(TEST_DATABASE_URL)
    with engine.begin() as conn:
        # Hỏi chính máy chủ lần cuối trước khi xóa, không chỉ tin vào URL
        current = conn.scalar(text("SELECT current_database()"))
        if current != guard.TEST_DATABASE:
            raise guard.DatabaseRefused(f"Máy chủ báo đang ở CSDL {current!r}, không phải {guard.TEST_DATABASE!r}")
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
    engine.dispose()
    return TEST_DATABASE_URL


@pytest.fixture
def settings() -> Settings:
    return Settings(DATABASE_URL=reset_test_database(), PORTAL_JWT_SECRET="test-secret-" + "x" * 32,
                    PORTAL_WEBHOOK_TOKEN="test-webhook-token", PORTAL_LOGIN_FAILURE_DELAY_S=0,
                    PORTAL_BCRYPT_ROUNDS=4, PORTAL_BOOTSTRAP_ADMIN_USER="admin",
                    PORTAL_BOOTSTRAP_ADMIN_PASSWORD="admin-pass-123", PORTAL_FAULT_BACKGROUND=False, PORTAL_FAULT_COOLDOWN_S=0,
                    PORTAL_ALERT_RECONCILE=False)


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def prom(clock: FakeClock) -> FakePrometheus:
    fake = FakePrometheus(now=clock.now().timestamp())
    fake.clock = clock
    return fake


@pytest.fixture
def ssh(clock: FakeClock) -> FakeFaultSSH:
    return FakeFaultSSH(clock)


@pytest.fixture
def checks() -> FakeLabChecks:
    return FakeLabChecks()


@pytest.fixture
def am(clock: FakeClock) -> FakeAlertmanager:
    return FakeAlertmanager(clock)


@pytest.fixture
def app(settings: Settings, clock: FakeClock, prom: FakePrometheus, ssh: FakeFaultSSH, checks: FakeLabChecks,
        am: FakeAlertmanager):
    # Không bao giờ gọi Prometheus, Alertmanager hay SSH thật trong test
    application = create_app(settings, clock, prom, ssh, checks, am)
    upgrade(application.state.db.engine)
    yield application
    application.state.db.engine.dispose()


@pytest.fixture
def client(app) -> TestClient:
    with TestClient(app) as c:  # "with" chạy lifespan: tạo admin đầu tiên
        yield c


def login(client: TestClient, username: str, password: str) -> dict[str, str]:
    r = client.post("/api/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def admin_h(client) -> dict[str, str]:
    return login(client, "admin", "admin-pass-123")


@pytest.fixture
def operator_h(client, admin_h) -> dict[str, str]:
    r = client.post("/api/users", headers=admin_h, json={"username": "op1", "password": "op1-pass-123", "role": "operator"})
    assert r.status_code == 201, r.text
    return login(client, "op1", "op1-pass-123")


@pytest.fixture
def db(app) -> Session:
    with app.state.db.SessionLocal() as s:
        yield s
