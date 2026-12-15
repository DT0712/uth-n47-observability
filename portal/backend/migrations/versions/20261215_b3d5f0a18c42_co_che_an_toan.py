"""co che an toan: fault_runs.abort_code/abort_at/abort_score (tự hủy có đếm ngược), lab_lock (khóa lab)

Revision ID: b3d5f0a18c42
Revises: 7e7b0cfce308
Create Date: 2026-12-15 17:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b3d5f0a18c42'
down_revision: Union[str, None] = '7e7b0cfce308'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('lab_lock',
    sa.Column('id', sa.Integer(), autoincrement=False, nullable=False),
    sa.Column('reason', sa.Text(), nullable=False),
    sa.Column('locked_by', sa.Integer(), nullable=True),
    sa.Column('locked_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['locked_by'], ['users.id'], name=op.f('fk_lab_lock_locked_by_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_lab_lock'))
    )
    with op.batch_alter_table('fault_runs', schema=None) as batch_op:
        batch_op.add_column(sa.Column('abort_code', sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column('abort_at', sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column('abort_score', sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('fault_runs', schema=None) as batch_op:
        batch_op.drop_column('abort_score')
        batch_op.drop_column('abort_at')
        batch_op.drop_column('abort_code')
    op.drop_table('lab_lock')
