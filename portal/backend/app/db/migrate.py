"""Chạy migration Alembic từ mã Python (test và khi khởi động container).

  python -m app.db.migrate          # = alembic upgrade head với DATABASE_URL hiện tại
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, Engine

BACKEND_DIR = Path(__file__).resolve().parents[2]


def alembic_config() -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    cfg.attributes["configure_logger"] = False
    return cfg


@contextmanager
def _connection(engine: Engine) -> Iterator[Connection]:
    """Kết nối trong một transaction. SQLite: tạm tắt kiểm khóa ngoại, vì batch_alter_table xóa rồi tạo lại bảng; để bật thì
    DROP TABLE báo lỗi, hoặc xóa lây các dòng con có ON DELETE CASCADE. PRAGMA chỉ có tác dụng ngoài transaction."""
    with engine.connect() as conn:
        sqlite = conn.dialect.name == "sqlite"
        if sqlite:
            conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
            conn.commit()
        try:
            with conn.begin():
                yield conn
                if sqlite and (broken := conn.exec_driver_sql("PRAGMA foreign_key_check").fetchall()):
                    raise RuntimeError(f"Migration làm hỏng khóa ngoại: {broken[:5]}")
        finally:
            if sqlite:
                conn.exec_driver_sql("PRAGMA foreign_keys=ON")
                conn.commit()


def upgrade(engine: Engine, revision: str = "head") -> None:
    cfg = alembic_config()
    with _connection(engine) as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, revision)


def downgrade(engine: Engine, revision: str = "base") -> None:
    cfg = alembic_config()
    with _connection(engine) as conn:
        cfg.attributes["connection"] = conn
        command.downgrade(cfg, revision)


if __name__ == "__main__":
    from app.core.config import Settings
    from app.db.base import make_engine

    url = Settings().database_url
    upgrade(make_engine(url))
    print(f"Đã nâng CSDL lên phiên bản mới nhất: {url}")
