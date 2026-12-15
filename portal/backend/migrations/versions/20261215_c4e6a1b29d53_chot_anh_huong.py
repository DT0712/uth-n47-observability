"""chot anh huong: fault_runs.impact_snapshot (số liệu ảnh hưởng chốt sau khi lần chạy kết thúc, cho báo cáo)

Revision ID: c4e6a1b29d53
Revises: b3d5f0a18c42
Create Date: 2026-12-15 20:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c4e6a1b29d53'
down_revision: Union[str, None] = 'b3d5f0a18c42'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('fault_runs', schema=None) as batch_op:
        batch_op.add_column(sa.Column('impact_snapshot', sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('fault_runs', schema=None) as batch_op:
        batch_op.drop_column('impact_snapshot')
