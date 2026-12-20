"""Schema lịch bảo trì (BR-15), khớp openapi.yaml."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, Field, StringConstraints, model_validator

State = Literal["scheduled", "active", "expired", "cancelled"]


class MaintenanceCreate(BaseModel):
    host_id: int
    service_id: int | None = None
    starts_at: AwareDatetime | None = None
    ends_at: AwareDatetime | None = None
    duration_minutes: int | None = Field(None, ge=5, le=10080)
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=500)]

    @model_validator(mode="after")
    def _one_end(self) -> MaintenanceCreate:
        if (self.ends_at is None) == (self.duration_minutes is None):
            raise ValueError("Cần đúng một trong hai: ends_at hoặc duration_minutes")
        return self


class Matcher(BaseModel):
    name: str
    value: str


class Maintenance(BaseModel):
    id: int
    host: str
    service: str | None
    matchers: list[Matcher]
    starts_at: datetime
    ends_at: datetime
    reason: str
    state: State
    silence_id: str
    silence_state: Literal["pending", "active", "expired", "missing", "unknown"]
    created_by: str
    created_at: datetime
    cancelled_by: str | None
    cancelled_at: datetime | None
    reconciled_at: datetime | None
