"""Che secret trước khi ghi ra log (NFR-02).

redact() che theo hai cách: theo dạng (mật khẩu trong URL kết nối, password=..., Bearer, JWT, băm bcrypt) và theo đúng giá trị
các secret trong cấu hình. Nơi nào tự in ra ngoài logging thì gọi redact() trực tiếp; còn lại do install() lo: bọc formatter của
các handler nên che được cả tham số, traceback và access log của uvicorn.
"""

from __future__ import annotations

import logging
import re
from urllib.parse import quote, quote_plus

from sqlalchemy.engine import make_url

from app.core.config import Settings

MASK = "***"
MIN_LEN = 6  # secret ngắn hơn thì không che theo giá trị: dễ trùng chữ thường trong log
_PATTERNS = [
    (re.compile(r"(://[^\s:/@'\"]*:)[^\s'\"]+@"), rf"\g<1>{MASK}@"),  # tới @ cuối cùng: mật khẩu có thể chứa @ hoặc /
    (re.compile(r"(?i)\b((?:\w*_)?(?:password|passwd|pwd|secret|token|api_key)=)[^\s&;,'\")]+"), rf"\g<1>{MASK}"),
    (re.compile(r"(?i)\b(bearer\s+)[\w.~+/=-]{6,}"), rf"\g<1>{MASK}"),
    (re.compile(r"\beyJ[\w-]+\.[\w-]+\.[\w-]*"), MASK),
    (re.compile(r"\$2[abxy]\$\d\d\$[./A-Za-z0-9]{53}"), MASK),
]
_known: set[str] = set()


def register(settings: Settings) -> None:
    """Ghi nhớ giá trị secret của cấu hình để che dù xuất hiện ở dạng nào."""
    values = [settings.jwt_secret, settings.webhook_token, settings.bootstrap_admin_password]
    try:
        values.append(make_url(settings.database_url).password)
    except Exception:  # URL sai dạng: không tách được mật khẩu nên che cả chuỗi
        values.append(settings.database_url)
    for v in values:
        if v and len(v) >= MIN_LEN:
            _known.update((v, quote(v, safe=""), quote_plus(v)))


def redact(text: object) -> str:
    out = str(text)
    for pattern, repl in _PATTERNS:
        out = pattern.sub(repl, out)
    for v in sorted(_known, key=len, reverse=True):
        out = out.replace(v, MASK)
    return out


class RedactingFormatter(logging.Formatter):
    """Che trên chuỗi đã định dạng xong, gồm cả traceback."""

    def __init__(self, inner: logging.Formatter | None) -> None:
        super().__init__()
        self.inner = inner or logging.Formatter()

    def format(self, record: logging.LogRecord) -> str:
        return redact(self.inner.format(record))


def install(settings: Settings) -> None:
    """Gọi khi tạo app: uvicorn đã cấu hình logging xong. lastResort là nơi log của app đi ra khi root chưa có handler."""
    register(settings)
    handlers = [h for name in ("", "uvicorn", "uvicorn.error", "uvicorn.access") for h in logging.getLogger(name).handlers]
    if logging.lastResort is not None:
        handlers.append(logging.lastResort)
    for h in handlers:
        if not isinstance(h.formatter, RedactingFormatter):
            h.setFormatter(RedactingFormatter(h.formatter))
