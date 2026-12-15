"""Định dạng lỗi thống nhất của API: {"error": {"code", "message", "details"}} (docs/02-thiet-ke/api/README.md mục 2)."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class ApiError(Exception):
    """Lỗi nghiệp vụ có mã. Ném ở bất kỳ đâu trong request, handler đổi thành JSON."""

    def __init__(self, status: int, code: str, message: str, details: list[dict[str, Any]] | None = None,
                 headers: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.status, self.code, self.message, self.details, self.headers = status, code, message, details, headers


def not_found(what: str = "đối tượng") -> ApiError:
    return ApiError(404, "not_found", f"Không tìm thấy {what}")


def conflict(code: str, message: str) -> ApiError:
    return ApiError(409, code, message)


def _body(code: str, message: str, details: list | None = None) -> dict:
    err: dict[str, Any] = {"code": code, "message": message}
    if details:
        err["details"] = details
    return {"error": err}


_HTTP_CODES = {401: "not_authenticated", 403: "forbidden", 404: "not_found", 405: "method_not_allowed"}


# Lỗi kiểm dữ liệu của pydantic, dịch sang tiếng Việt vì giao diện hiện thẳng ở form; loại chưa có ở đây giữ nguyên văn
_VALIDATION_VI = {
    "missing": "Bắt buộc nhập", "greater_than_equal": "Phải lớn hơn hoặc bằng {ge}", "less_than_equal": "Phải nhỏ hơn hoặc bằng {le}",
    "greater_than": "Phải lớn hơn {gt}", "less_than": "Phải nhỏ hơn {lt}",
    "string_too_short": "Tối thiểu {min_length} ký tự", "string_too_long": "Tối đa {max_length} ký tự",
    "too_short": "Tối thiểu {min_length} mục", "too_long": "Tối đa {max_length} mục",
    "int_parsing": "Phải là số nguyên", "int_type": "Phải là số nguyên", "int_from_float": "Phải là số nguyên",
    "float_parsing": "Phải là số", "float_type": "Phải là số", "string_type": "Phải là chuỗi", "bool_parsing": "Phải là đúng hoặc sai",
    "extra_forbidden": "Trường không được hỗ trợ",
}


def validation_message(err: dict[str, Any]) -> str:
    if err["type"] == "value_error":  # ValueError tự ném, đã là tiếng Việt
        return err["msg"].removeprefix("Value error, ")
    template = _VALIDATION_VI.get(err["type"])
    return template.format(**err.get("ctx", {})) if template else err["msg"]


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(_body(exc.code, exc.message, exc.details), status_code=exc.status, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        details = [{"field": ".".join(str(p) for p in e["loc"] if p != "body"), "message": validation_message(e), "type": e["type"]}
                   for e in exc.errors()]
        return JSONResponse(_body("validation_error", "Dữ liệu không hợp lệ", details), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _HTTP_CODES.get(exc.status_code, "http_error")
        message = exc.detail if isinstance(exc.detail, str) else "Lỗi"
        if exc.status_code == 404 and message == "Not Found":
            message = "Không tìm thấy"
        return JSONResponse(_body(code, message), status_code=exc.status_code, headers=getattr(exc, "headers", None))
