"""Chốt chặn CSDL: không để test, script hay một biến môi trường gõ sai tên ghi nhầm vào CSDL thật.

"CSDL thật" trên máy phát triển là portal-dev.db (dữ liệu mẫu của người dùng); trên VM là PostgreSQL tên portal.

Hai mức:
- Bình thường (mọi tiến trình): không có DATABASE_URL thì DỪNG, không âm thầm mở portal-dev.db như trước. Muốn dùng đúng file đó
  phải nói rõ bằng PORTAL_USE_DEV_DB=1.
- Chỉ CSDL tạm (PORTAL_DB_GUARD=temp; pytest và app.dev_copy tự bật): chỉ nhận SQLite trong bộ nhớ, SQLite nằm trong thư mục tạm
  của hệ thống, hoặc PostgreSQL tên đúng portal_test. PORTAL_USE_DEV_DB không có tác dụng. Thêm audit hook của Python nên cả lời gọi
  sqlite3.connect() trực tiếp vào portal-dev.db trong tiến trình đó cũng bị chặn.

Vi phạm thì ném DatabaseRefused (SystemExit): `except Exception` không nuốt được, tiến trình dừng ngay kèm lý do.
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

REAL_NAME = "portal-dev.db"
TEST_DATABASE = "portal_test"  # CSDL PostgreSQL duy nhất test được dùng (và được xóa sạch)
REAL_FILE = Path(__file__).resolve().parents[2] / REAL_NAME
REAL_URL = f"sqlite:///{REAL_FILE.as_posix()}"
USE_DEV, STRICT = "PORTAL_USE_DEV_DB", "PORTAL_DB_GUARD"


class DatabaseRefused(SystemExit):
    def __init__(self, reason: str) -> None:
        super().__init__(f"[chốt chặn CSDL] {reason}")


def strict() -> bool:
    return os.environ.get(STRICT) == "temp"


def dev_allowed() -> bool:
    return not strict() and os.environ.get(USE_DEV) == "1"


def _path(database: str) -> Path:
    """Đường dẫn file từ phần database của URL SQLite, kể cả dạng file:...?mode=ro."""
    text = database.split("?", 1)[0]
    return Path(text[5:] if text.lower().startswith("file:") else text).resolve()


def is_real_file(database: str) -> bool:
    """Đúng portal-dev.db: theo tên (ở bất kỳ thư mục nào, không phân biệt hoa thường) hoặc là chính file đó qua liên kết."""
    path = _path(database)
    if path.name.lower() == REAL_NAME:
        return True
    try:
        return path.samefile(REAL_FILE)
    except OSError:  # một trong hai chưa tồn tại
        return False


def _in_memory(database: str | None) -> bool:
    return not database or database == ":memory:"


def check(url: str) -> None:
    """Gọi trước khi tạo engine (app/db/base.py). Không mở kết nối nào."""
    if not url:
        wrong = [k for k in os.environ if k.upper() != "DATABASE_URL" and k.upper().endswith("DATABASE_URL")
                 and k.upper() != "PORTAL_TEST_DATABASE_URL"]
        hint = f" Đang có biến {', '.join(wrong)}: có phải định đặt DATABASE_URL?" if wrong else ""
        raise DatabaseRefused(f"Chưa đặt DATABASE_URL nên không biết mở CSDL nào.{hint} Dùng CSDL mẫu {REAL_NAME} thì đặt "
                              f"{USE_DEV}=1; chạy thử trên bản sao thì dùng: python -m app.dev_copy")
    try:
        u = make_url(url)
    except ArgumentError:
        raise DatabaseRefused("DATABASE_URL không đúng định dạng") from None
    sqlite = u.get_backend_name() == "sqlite"
    if sqlite and _in_memory(u.database):
        return
    if sqlite and is_real_file(u.database) and not dev_allowed():
        raise DatabaseRefused(f"{u.database} là CSDL thật. " + (
            "Test và script thử chỉ được dùng CSDL tạm." if strict() else f"Chắc chắn muốn dùng thì đặt {USE_DEV}=1."))
    if strict():
        if sqlite and not _path(u.database).is_relative_to(Path(tempfile.gettempdir()).resolve()):
            raise DatabaseRefused(f"Đang ở chế độ chỉ CSDL tạm, {u.database} không nằm trong {tempfile.gettempdir()}")
        if not sqlite and (u.get_backend_name() != "postgresql" or u.database != TEST_DATABASE):
            raise DatabaseRefused(f"Đang ở chế độ chỉ CSDL tạm, CSDL {u.database!r} phải là PostgreSQL tên đúng {TEST_DATABASE!r}")
        if not sqlite and u.query:  # ?dbname=portal, ?service=... đè lên tên CSDL ở trên
            raise DatabaseRefused("Đang ở chế độ chỉ CSDL tạm, URL PostgreSQL không được có tham số sau dấu ?")


_hooked = False


def enforce_temp_only() -> None:
    """Bật chế độ chỉ CSDL tạm cho tiến trình này (và tiến trình con). Không tắt lại được."""
    global _hooked
    os.environ[STRICT] = "temp"
    os.environ.pop(USE_DEV, None)
    if _hooked:
        return
    _hooked = True

    def hook(event: str, args: tuple) -> None:
        if event == "sqlite3.connect":
            database = os.fsdecode(args[0]) if isinstance(args[0], (bytes, os.PathLike)) else str(args[0])
            if not _in_memory(database) and is_real_file(database):
                raise DatabaseRefused(f"Chặn mở trực tiếp {database}: đây là CSDL thật")

    sys.addaudithook(hook)
