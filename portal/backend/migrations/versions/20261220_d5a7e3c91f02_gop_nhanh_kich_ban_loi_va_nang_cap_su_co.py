"""gop nhanh kich ban loi va nang cap su co: nối hai head sau khi gộp nhánh bich-hue/nang-cap-su-co vào main

Không đổi lược đồ. Hai nhánh migration độc lập (không cùng bảng, không cùng cột):
- c4e6a1b29d53: kịch bản lỗi nhiều bước, cơ chế an toàn, chốt ảnh hưởng (main)
- b4e1d7a6c205: người phụ trách, SLA, lịch bảo trì (bich-hue)

Revision ID: d5a7e3c91f02
Revises: c4e6a1b29d53, b4e1d7a6c205
Create Date: 2026-12-20 14:31:30.028436

"""
from typing import Sequence, Union

revision: str = 'd5a7e3c91f02'
down_revision: Union[str, None] = ('c4e6a1b29d53', 'b4e1d7a6c205')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
