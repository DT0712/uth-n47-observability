"""nguoi phu trach, dang xu ly, SLA: cot moi tren incidents, bang sla_policies (BR-10, BR-11, BR-12)

Revision ID: a3f9c2d1e8b7
Revises: 7c1e2a9b4d30
Create Date: 2026-12-14 20:00:00

"""
from datetime import datetime, timedelta, timezone
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a3f9c2d1e8b7'
down_revision: Union[str, None] = '7c1e2a9b4d30'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

OLD_STATUSES = ('open', 'acknowledged', 'closed')
NEW_STATUSES = ('open', 'acknowledged', 'in_progress', 'closed')
OLD_TYPES = ('opened', 'episode_firing', 'episode_resolved', 'acknowledged', 'note', 'false_positive', 'closed',
             'fault_run')
NEW_TYPES = OLD_TYPES + ('assigned', 'in_progress')
# Mặc định BR-12 (phút): xác nhận, khắc phục, % sắp quá hạn
DEFAULT_SLA = {'critical': (5, 30, 80), 'warning': (15, 120, 80), 'info': (60, 480, 80)}


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


def upgrade() -> None:
    sla = op.create_table(
        'sla_policies',
        sa.Column('severity', sa.String(length=16), nullable=False),
        sa.Column('ack_minutes', sa.Integer(), nullable=False),
        sa.Column('resolve_minutes', sa.Integer(), nullable=False),
        sa.Column('warn_percent', sa.Integer(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('updated_by', sa.Integer(), nullable=True),
        sa.CheckConstraint("severity IN ('critical', 'warning', 'info')", name=op.f('ck_sla_policies_severity')),
        sa.CheckConstraint('ack_minutes BETWEEN 1 AND 10080 AND resolve_minutes BETWEEN ack_minutes AND 43200 '
                           'AND warn_percent BETWEEN 50 AND 95', name=op.f('ck_sla_policies_limits')),
        sa.ForeignKeyConstraint(['updated_by'], ['users.id'], name=op.f('fk_sla_policies_updated_by_users')),
        sa.PrimaryKeyConstraint('severity', name=op.f('pk_sla_policies')),
    )
    op.bulk_insert(sla, [{'severity': s, 'ack_minutes': a, 'resolve_minutes': r, 'warn_percent': w}
                         for s, (a, r, w) in DEFAULT_SLA.items()])

    with op.batch_alter_table('incidents', schema=None) as batch_op:
        for name in ('in_progress_at', 'assigned_at', 'ack_due_at', 'resolve_due_at', 'resolved_at'):
            batch_op.add_column(sa.Column(name, sa.DateTime(timezone=True), nullable=True))
        for name in ('in_progress_by', 'assignee_id'):
            batch_op.add_column(sa.Column(name, sa.Integer(), nullable=True))
            batch_op.create_foreign_key(batch_op.f(f'fk_incidents_{name}_users'), 'users', [name], ['id'])
        batch_op.drop_constraint(batch_op.f('ck_incidents_status'), type_='check')
        batch_op.create_check_constraint('status', _in('status', NEW_STATUSES))
        batch_op.create_check_constraint('ack_at', "status NOT IN ('acknowledged', 'in_progress') "
                                                   "OR acknowledged_at IS NOT NULL")
        batch_op.create_check_constraint('progress_at', "status <> 'in_progress' OR in_progress_at IS NOT NULL")
        batch_op.create_index('ix_incidents_assignee_status', ['assignee_id', 'status'], unique=False)
        batch_op.create_index('ix_incidents_host_opened', ['host', 'opened_at'], unique=False)
    with op.batch_alter_table('incident_events', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('ck_incident_events_type'), type_='check')
        batch_op.create_check_constraint('type', _in('type', NEW_TYPES))

    # Sự cố có sẵn: tính hạn theo chính sách mặc định; người xác nhận trước đây thành người phụ trách (BR-10)
    conn = op.get_bind()
    rows = conn.execute(sa.text('SELECT id, severity, opened_at, acknowledged_by, acknowledged_at FROM incidents')).all()
    for id_, severity, opened_at, ack_by, ack_at in rows:
        if isinstance(opened_at, str):  # SQLite trả chuỗi khi đọc bằng SQL thô
            opened_at = datetime.fromisoformat(opened_at)
        if opened_at.tzinfo is None:
            opened_at = opened_at.replace(tzinfo=timezone.utc)
        a, r, _ = DEFAULT_SLA.get(severity, DEFAULT_SLA['warning'])
        values = {'id': id_, 'ack_due': opened_at + timedelta(minutes=a), 'resolve_due': opened_at + timedelta(minutes=r),
                  'ack_by': ack_by, 'ack_at': ack_at}
        if conn.dialect.name == 'sqlite':  # SQLite lưu không múi giờ (UTCDateTime)
            values['ack_due'] = values['ack_due'].astimezone(timezone.utc).replace(tzinfo=None)
            values['resolve_due'] = values['resolve_due'].astimezone(timezone.utc).replace(tzinfo=None)
        conn.execute(sa.text('UPDATE incidents SET ack_due_at = :ack_due, resolve_due_at = :resolve_due, '
                             'assignee_id = :ack_by, assigned_at = :ack_at WHERE id = :id'), values)
    # resolved_at: sự cố đã hết firing = lúc nhận resolved muộn nhất của các đợt
    conn.execute(sa.text(
        'UPDATE incidents SET resolved_at = (SELECT MAX(e.resolved_received_at) FROM alert_episodes e '
        'WHERE e.incident_id = incidents.id) WHERE firing = false'))


def downgrade() -> None:
    op.execute("DELETE FROM incident_events WHERE type IN ('assigned', 'in_progress')")
    op.execute("UPDATE incidents SET status = 'acknowledged' WHERE status = 'in_progress'")
    with op.batch_alter_table('incident_events', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('ck_incident_events_type'), type_='check')
        batch_op.create_check_constraint('type', _in('type', OLD_TYPES))
    with op.batch_alter_table('incidents', schema=None) as batch_op:
        batch_op.drop_index('ix_incidents_host_opened')
        batch_op.drop_index('ix_incidents_assignee_status')
        batch_op.drop_constraint(batch_op.f('ck_incidents_progress_at'), type_='check')
        batch_op.drop_constraint(batch_op.f('ck_incidents_ack_at'), type_='check')
        batch_op.drop_constraint(batch_op.f('ck_incidents_status'), type_='check')
        batch_op.create_check_constraint('status', _in('status', OLD_STATUSES))
        for name in ('assignee_id', 'in_progress_by'):
            batch_op.drop_constraint(batch_op.f(f'fk_incidents_{name}_users'), type_='foreignkey')
            batch_op.drop_column(name)
        for name in ('resolved_at', 'resolve_due_at', 'ack_due_at', 'assigned_at', 'in_progress_at'):
            batch_op.drop_column(name)
    op.drop_table('sla_policies')
