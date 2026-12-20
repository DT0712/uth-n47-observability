"""Cấu hình đọc từ biến môi trường (cùng tên với .env.example ở gốc repo).

Không có CSDL mặc định: phải đặt DATABASE_URL, hoặc PORTAL_USE_DEV_DB=1 để dùng portal-dev.db (app/db/guard.py).
"""

from __future__ import annotations

from functools import lru_cache

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.db import guard


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=None, extra="ignore", case_sensitive=False)

    # repr=False: in cả Settings ra log cũng không lộ secret (xem thêm core/redact.py)
    # CSDL: PostgreSQL trong Compose (postgresql+psycopg://...) hoặc SQLite khi phát triển/test
    database_url: str = Field("", alias="DATABASE_URL", repr=False)

    jwt_secret: str = Field("change-me-generate-a-random-string", alias="PORTAL_JWT_SECRET", repr=False)
    jwt_expire_minutes: int = Field(60, alias="PORTAL_JWT_EXPIRE_MINUTES", ge=1, le=24 * 60)
    bootstrap_admin_user: str = Field("admin", alias="PORTAL_BOOTSTRAP_ADMIN_USER")
    bootstrap_admin_password: str = Field("change-me-lab-only", alias="PORTAL_BOOTSTRAP_ADMIN_PASSWORD", repr=False)
    webhook_token: str = Field("change-me-lab-only", alias="PORTAL_WEBHOOK_TOKEN", repr=False)

    prometheus_url: str = Field("http://prometheus:9090", alias="PORTAL_PROMETHEUS_URL")
    alertmanager_url: str = Field("http://alertmanager:9093", alias="PORTAL_ALERTMANAGER_URL")  # lịch bảo trì (BR-15)
    # CHỈ để xem thử giao diện trên Windows: thay Prometheus bằng bộ sinh số giả (không kết nối mạng)
    fake_prometheus: bool = Field(False, alias="PORTAL_FAKE_PROMETHEUS")
    grafana_public_url: str = Field("http://localhost:3000", alias="PORTAL_GRAFANA_PUBLIC_URL")
    runbooks_dir: str = Field("/runbooks", alias="PORTAL_RUNBOOKS_DIR")  # không có thì dùng runbooks/ của repo
    load_runbooks: bool = Field(True, alias="PORTAL_LOAD_RUNBOOKS")  # nạp lúc khởi động
    fault_max_duration_s: int = Field(840, alias="PORTAL_FAULT_MAX_DURATION_S", ge=30, le=840)
    lab_keys_dir: str = Field("/lab-keys", alias="PORTAL_LAB_KEYS_DIR")  # không có thì dùng .lab-keys/ của repo
    vm_web_ip: str = Field("192.168.56.11", alias="VM_WEB_IP")
    vm_db_ip: str = Field("192.168.56.12", alias="VM_DB_IP")
    fault_background: bool = Field(True, alias="PORTAL_FAULT_BACKGROUND")  # luồng nền theo dõi lần chạy (test tắt)
    alert_reconcile: bool = Field(True, alias="PORTAL_ALERT_RECONCILE")  # BR-16, luồng nền đối chiếu cảnh báo (test tắt)
    fault_resolve_wait_s: float = Field(180, alias="PORTAL_FAULT_RESOLVE_WAIT_S", ge=0)
    # Cơ chế an toàn (GĐ4 nâng cấp, services/fault_runner.py)
    fault_prom_lost_s: float = Field(60, alias="PORTAL_FAULT_PROM_LOST_S", ge=5)  # mất Prometheus quá lâu: tự hủy
    fault_abort_countdown_s: float = Field(15, alias="PORTAL_FAULT_ABORT_COUNTDOWN_S", ge=0)  # đếm ngược trước khi tự hủy
    fault_abort_score: int = Field(70, alias="PORTAL_FAULT_ABORT_SCORE", ge=1, le=100)  # explore: điểm ảnh hưởng mặc định
    fault_cooldown_s: float = Field(60, alias="PORTAL_FAULT_COOLDOWN_S", ge=0)  # nghỉ giữa hai lần chạy trên cùng máy

    # Nạp 3 VM mẫu (monitor, web, db) khi bảng hosts còn trống
    seed_inventory: bool = Field(True, alias="PORTAL_SEED_INVENTORY")

    # bcrypt cost (NFR-02); test hạ xuống 4 cho nhanh
    bcrypt_rounds: int = Field(12, alias="PORTAL_BCRYPT_ROUNDS", ge=4, le=15)
    # Đăng nhập sai: chờ bấy nhiêu giây trước khi trả lỗi (test đặt 0)
    login_failure_delay_s: float = Field(1.0, alias="PORTAL_LOGIN_FAILURE_DELAY_S", ge=0)
    # Sai bấy nhiêu lần trong cửa sổ thì tạm khóa cặp tên đăng nhập + IP (services/login_guard.py)
    login_max_failures: int = Field(5, alias="PORTAL_LOGIN_MAX_FAILURES", ge=1, le=100)
    login_window_s: int = Field(300, alias="PORTAL_LOGIN_WINDOW_S", ge=10, le=86400)
    login_lockout_s: int = Field(300, alias="PORTAL_LOGIN_LOCKOUT_S", ge=10, le=3600)  # tối đa 1 giờ: luôn tự mở

    version: str = "0.1.0"

    @model_validator(mode="after")
    def _dev_database(self) -> Settings:
        if not self.database_url and guard.dev_allowed():
            self.database_url = guard.REAL_URL
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
