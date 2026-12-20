"""Lịch bảo trì (BR-15): bảng maintenance_windows

Revision ID: b4e1d7a6c205
Revises: a3f9c2d1e8b7
Create Date: 2026-12-15
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = 'b4e1d7a6c205'
down_revision: Union[str, None] = 'a3f9c2d1e8b7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'maintenance_windows',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('host_id', sa.Integer(), nullable=False),
        sa.Column('service_id', sa.Integer(), nullable=True),
        sa.Column('matchers', sa.JSON(), nullable=False),
        sa.Column('starts_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('ends_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('reason', sa.Text(), nullable=False),
        sa.Column('silence_id', sa.String(length=64), nullable=False),
        sa.Column('created_by', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('cancelled_by', sa.Integer(), nullable=True),
        sa.Column('cancelled_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('reconciled_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint('ends_at > starts_at', name=op.f('ck_maintenance_windows_span')),
        sa.ForeignKeyConstraint(['host_id'], ['hosts.id'], name=op.f('fk_maintenance_windows_host_id_hosts')),
        sa.ForeignKeyConstraint(['service_id'], ['services.id'], name=op.f('fk_maintenance_windows_service_id_services')),
        sa.ForeignKeyConstraint(['created_by'], ['users.id'], name=op.f('fk_maintenance_windows_created_by_users')),
        sa.ForeignKeyConstraint(['cancelled_by'], ['users.id'], name=op.f('fk_maintenance_windows_cancelled_by_users')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_maintenance_windows')),
        sa.UniqueConstraint('silence_id', name=op.f('uq_maintenance_windows_silence_id')),
    )
    op.create_index('ix_maintenance_windows_host_ends', 'maintenance_windows', ['host_id', 'ends_at'])


def downgrade() -> None:
    op.drop_index('ix_maintenance_windows_host_ends', table_name='maintenance_windows')
    op.drop_table('maintenance_windows')
