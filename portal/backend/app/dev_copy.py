"""Chạy backend trên BẢN SAO của portal-dev.db để thử các nút đổi dữ liệu mà không đụng file thật.

  python -m app.dev_copy --port 8001

Chép file (mở nguồn ở chế độ chỉ đọc) sang thư mục tạm, nâng migration trên bản sao, chạy uvicorn ở chế độ xem thử (Prometheus,
SSH, Alertmanager giả) với chốt chặn "chỉ CSDL tạm" (app/db/guard.py). Dừng bằng Ctrl+C thì bản sao tự xóa.
"""

from __future__ import annotations

import argparse
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path

from app.db import guard


def make_copy(folder: Path, source: Path = guard.REAL_FILE) -> Path:
    if not source.is_file():
        raise SystemExit(f"Không thấy {source}. Tạo CSDL mẫu trước: xem portal/frontend/README.md")
    target = folder / "ban-sao.db"
    src, dst = sqlite3.connect(f"{source.as_uri()}?mode=ro", uri=True), sqlite3.connect(target)
    try:
        src.backup(dst)  # bản chụp nhất quán kể cả khi có tiến trình khác đang ghi
    finally:
        dst.close()
        src.close()
    return target


def main() -> int:
    parser = argparse.ArgumentParser(description="Chạy backend trên bản sao tạm của portal-dev.db")
    parser.add_argument("--port", type=int, default=8001)
    port = parser.parse_args().port
    folder = Path(tempfile.mkdtemp(prefix="obslab-ban-sao-"))
    try:
        copy = make_copy(folder)
        env = {**os.environ, "DATABASE_URL": f"sqlite:///{copy.as_posix()}", guard.STRICT: "temp", "PORTAL_FAKE_PROMETHEUS": "true"}
        env.pop(guard.USE_DEV, None)
        print(f"Bản sao: {copy} (tự xóa khi dừng)", flush=True)
        subprocess.run([sys.executable, "-m", "app.db.migrate"], env=env, check=True)
        return subprocess.run([sys.executable, "-m", "uvicorn", "app.main:app", "--port", str(port)], env=env).returncode
    except KeyboardInterrupt:
        return 0
    finally:
        shutil.rmtree(folder, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
