"""Mọi endpoint backend đã hiện thực phải có trong hợp đồng docs/02-thiet-ke/api/openapi.yaml, đúng vai trò tối thiểu."""

from __future__ import annotations

import re
from pathlib import Path

import yaml
from fastapi.routing import APIRoute

SPEC = Path(__file__).resolve().parents[3] / "docs" / "02-thiet-ke" / "api" / "openapi.yaml"
ROLE_DEPS = {"require_operator": "operator", "require_admin": "admin"}


def _spec() -> dict:
    return yaml.safe_load(SPEC.read_text(encoding="utf-8"))


def _min_role(route: APIRoute) -> str | None:
    found = []

    def walk(dep):
        name = getattr(dep.call, "__name__", "")
        if name in ROLE_DEPS:
            found.append(ROLE_DEPS[name])
        for d in dep.dependencies:
            walk(d)

    walk(route.dependant)
    return found[0] if found else None


def test_endpoint_co_trong_hop_dong_va_dung_vai_tro(app):
    spec = _spec()["paths"]
    checked = 0
    for route in app.routes:
        if not isinstance(route, APIRoute) or not route.include_in_schema:
            continue
        path = re.sub(r"\{(\w+)\}", r"{\1}", route.path)
        assert path in spec, f"{path} không có trong openapi.yaml"
        for method in route.methods - {"HEAD"}:
            op = spec[path].get(method.lower())
            assert op is not None, f"{method} {path} không có trong openapi.yaml"
            assert _min_role(route) == op.get("x-min-role"), f"{method} {path}: vai trò lệch hợp đồng"
            checked += 1
    assert checked >= 40  # tăng dần theo từng phần của GĐ5


# ------------------------------------------------------------------ tham số và trường trả về
METHODS = {"get", "post", "put", "patch", "delete"}


def _deref(doc: dict, node: dict) -> dict:
    while "$ref" in node:
        ref, node = node["$ref"], doc
        for key in ref.split("/")[1:]:
            node = node[key]
    return node


def _fields(doc: dict, schema: dict, prefix: str = "", depth: int = 0) -> set[str]:
    """Mọi đường dẫn trường của schema ("items[].id"), đi qua allOf/anyOf/oneOf."""
    schema, out = _deref(doc, schema), set()
    if depth > 12:
        return out
    for key in ("allOf", "anyOf", "oneOf"):
        for part in schema.get(key, []):
            out |= _fields(doc, part, prefix, depth + 1)
    if "items" in schema:
        out |= _fields(doc, schema["items"], prefix + "[]", depth + 1)
    for name, sub in schema.get("properties", {}).items():
        out |= {f"{prefix}.{name}"} | _fields(doc, sub, f"{prefix}.{name}", depth + 1)
    return out


def _params(doc: dict, path: dict, op: dict) -> set[tuple[str, str]]:
    return {(p["name"], p["in"]) for p in (_deref(doc, x) for x in path.get("parameters", []) + op.get("parameters", []))}


def _ok_schema(doc: dict, op: dict) -> tuple[list[str], dict]:
    ok = {str(k): v for k, v in op["responses"].items() if str(k).startswith("2")}
    content = _deref(doc, next(iter(ok.values()))).get("content", {})
    return sorted(ok), content.get("application/json", {}).get("schema", {})


def test_tham_so_ma_trang_thai_va_truong_tra_ve_khop_hop_dong(app):
    """Trường trả về: mọi trường code khai báo phải có trong hợp đồng (chiều ngược lại không xét, vì vài endpoint trả dict)."""
    code, spec = app.openapi(), _spec()
    spec_ops = {(p, me) for p, item in spec["paths"].items() for me in item if me in METHODS}
    code_ops = {(p, me) for p, item in code["paths"].items() for me in item if me in METHODS}
    assert spec_ops - code_ops == {("/metrics", "get")}  # /metrics ẩn khỏi schema của FastAPI
    problems = []
    for path, me in sorted(code_ops & spec_ops):
        a, b = code["paths"][path], spec["paths"][path]
        if (pa := _params(code, a, a[me])) != (pb := _params(spec, b, b[me])):
            problems.append(f"{me} {path}: tham số lệch {pa ^ pb}")
        (sa, ra), (sb, rb) = _ok_schema(code, a[me]), _ok_schema(spec, b[me])
        if sa != sb:
            problems.append(f"{me} {path}: mã trạng thái {sa} != {sb}")
        if missing := _fields(code, ra) - _fields(spec, rb):
            problems.append(f"{me} {path}: hợp đồng thiếu {sorted(missing)}")
    assert not problems, "\n".join(problems)
