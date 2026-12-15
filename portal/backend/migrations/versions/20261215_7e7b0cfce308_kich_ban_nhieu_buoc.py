"""kich ban nhieu buoc: fault_templates, fault_run_steps, fault_host_locks; fault_runs.mode (measure/explore)

Lần chạy cũ thành mode = measure, mỗi lần chạy thêm đúng một bước (idx 0) chép từ các cột của lần chạy; cảnh báo đã khớp
gắn vào bước đó; lần chạy đang hoạt động được khóa máy của nó.

Revision ID: 7e7b0cfce308
Revises: 7c1e2a9b4d30
Create Date: 2026-12-15 09:00:00

"""
from datetime import datetime, timezone
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '7e7b0cfce308'
down_revision: Union[str, None] = '7c1e2a9b4d30'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SCENARIOS = "scenario IN ('cpu', 'memory', 'disk', 'service-stop', 'latency', 'errors')"
STEP_STATUSES = "status IN ('pending', 'running', 'recovering', 'done', 'failed', 'cancelled')"
RUN_TO_STEP = {"pending": "pending", "running": "running", "recovering": "recovering", "completed": "done",
               "failed": "failed", "cancelled": "cancelled"}


def upgrade() -> None:
    op.create_table('fault_templates',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('builtin_key', sa.String(length=32), nullable=True),
    sa.Column('name', sa.String(length=128), nullable=False),
    sa.Column('description', sa.Text(), nullable=True),
    sa.Column('tags', sa.JSON(), nullable=False),
    sa.Column('steps', sa.JSON(), nullable=False),
    sa.Column('is_builtin', sa.Boolean(), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('created_by', sa.Integer(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['created_by'], ['users.id'], name=op.f('fk_fault_templates_created_by_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_fault_templates')),
    sa.UniqueConstraint('builtin_key', name=op.f('uq_fault_templates_builtin_key'))
    )
    op.create_table('fault_run_steps',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('fault_run_id', sa.Integer(), nullable=False),
    sa.Column('idx', sa.Integer(), nullable=False),
    sa.Column('scenario', sa.String(length=32), nullable=False),
    sa.Column('host', sa.String(length=64), nullable=False),
    sa.Column('params', sa.JSON(), nullable=False),
    sa.Column('start_after_s', sa.Integer(), nullable=False),
    sa.Column('hold_s', sa.Integer(), nullable=False),
    sa.Column('root_alert', sa.String(length=128), nullable=False),
    sa.Column('expected_alerts', sa.JSON(), nullable=False),
    sa.Column('match_labels', sa.JSON(), nullable=False),
    sa.Column('vm_duration_s', sa.Integer(), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('vm_clock_offset_s', sa.Float(), nullable=True),
    sa.Column('injected_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('injected_at_vm', sa.DateTime(timezone=True), nullable=True),
    sa.Column('recovered_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('stop_reason', sa.String(length=64), nullable=True),
    sa.Column('error', sa.Text(), nullable=True),
    sa.Column('first_detection_s', sa.Float(), nullable=True),
    sa.Column('root_detection_s', sa.Float(), nullable=True),
    sa.Column('root_resolved_s', sa.Float(), nullable=True),
    sa.CheckConstraint(SCENARIOS, name=op.f('ck_fault_run_steps_scenario')),
    sa.CheckConstraint(STEP_STATUSES, name=op.f('ck_fault_run_steps_status')),
    sa.ForeignKeyConstraint(['fault_run_id'], ['fault_runs.id'], name=op.f('fk_fault_run_steps_fault_run_id_fault_runs'),
                            ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_fault_run_steps')),
    sa.UniqueConstraint('fault_run_id', 'idx', name=op.f('uq_fault_run_steps_fault_run_id_idx'))
    )
    with op.batch_alter_table('fault_run_steps', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_fault_run_steps_fault_run_id'), ['fault_run_id'], unique=False)

    op.create_table('fault_host_locks',
    sa.Column('host', sa.String(length=64), nullable=False),
    sa.Column('fault_run_id', sa.Integer(), nullable=False),
    sa.Column('locked_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['fault_run_id'], ['fault_runs.id'], name=op.f('fk_fault_host_locks_fault_run_id_fault_runs'),
                            ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('host', name=op.f('pk_fault_host_locks'))
    )

    with op.batch_alter_table('fault_runs', schema=None) as batch_op:
        batch_op.add_column(sa.Column('mode', sa.String(length=16), server_default='measure', nullable=False))
        batch_op.add_column(sa.Column('template_id', sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column('template_snapshot', sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column('abort_reason', sa.Text(), nullable=True))
        batch_op.add_column(sa.Column('max_total_s', sa.Integer(), nullable=True))
        batch_op.create_check_constraint('mode', "mode IN ('measure', 'explore')")
        batch_op.create_foreign_key(batch_op.f('fk_fault_runs_template_id_fault_templates'), 'fault_templates',
                                    ['template_id'], ['id'], ondelete='SET NULL')

    with op.batch_alter_table('fault_run_alerts', schema=None) as batch_op:
        batch_op.add_column(sa.Column('step_id', sa.Integer(), nullable=True))
        batch_op.create_foreign_key(batch_op.f('fk_fault_run_alerts_step_id_fault_run_steps'), 'fault_run_steps',
                                    ['step_id'], ['id'], ondelete='SET NULL')

    _backfill()


def _backfill() -> None:
    """Mỗi lần chạy cũ -> một bước idx 0; cảnh báo đã khớp -> bước đó; lần chạy đang hoạt động -> khóa máy."""
    conn = op.get_bind()
    runs = sa.table('fault_runs', sa.column('id', sa.Integer), sa.column('scenario', sa.String),
                    sa.column('target_host', sa.String), sa.column('params', sa.JSON), sa.column('hold_s', sa.Integer),
                    sa.column('root_alert', sa.String), sa.column('expected_alerts', sa.JSON),
                    sa.column('status', sa.String), sa.column('config', sa.JSON),
                    sa.column('vm_clock_offset_s', sa.Float), sa.column('injected_at', sa.DateTime(timezone=True)),
                    sa.column('injected_at_vm', sa.DateTime(timezone=True)),
                    sa.column('recovered_at', sa.DateTime(timezone=True)), sa.column('stop_reason', sa.String),
                    sa.column('error', sa.Text), sa.column('first_detection_s', sa.Float),
                    sa.column('root_detection_s', sa.Float), sa.column('root_resolved_s', sa.Float),
                    sa.column('max_total_s', sa.Integer))
    steps = sa.table('fault_run_steps', *[sa.column(c) for c in (
        'id', 'fault_run_id', 'idx', 'scenario', 'host', 'start_after_s', 'hold_s', 'root_alert', 'status',
        'vm_duration_s', 'vm_clock_offset_s', 'injected_at', 'injected_at_vm', 'recovered_at', 'stop_reason', 'error',
        'first_detection_s', 'root_detection_s', 'root_resolved_s')],
        sa.column('params', sa.JSON), sa.column('expected_alerts', sa.JSON), sa.column('match_labels', sa.JSON))
    alerts = sa.table('fault_run_alerts', sa.column('fault_run_id', sa.Integer), sa.column('step_id', sa.Integer))
    locks = sa.table('fault_host_locks', sa.column('host', sa.String), sa.column('fault_run_id', sa.Integer),
                     sa.column('locked_at', sa.DateTime(timezone=True)))
    now = datetime.now(timezone.utc)
    for r in conn.execute(sa.select(runs)).mappings().all():
        config = r['config'] or {}
        conn.execute(steps.insert().values(
            fault_run_id=r['id'], idx=0, scenario=r['scenario'], host=r['target_host'], params=r['params'] or {},
            start_after_s=0, hold_s=r['hold_s'], root_alert=r['root_alert'], expected_alerts=r['expected_alerts'] or [],
            match_labels=config.get('match_labels') or {'host': r['target_host']},
            vm_duration_s=config.get('vm_duration_s') or min(900, r['hold_s'] + 60),
            status=RUN_TO_STEP[r['status']], vm_clock_offset_s=r['vm_clock_offset_s'], injected_at=r['injected_at'],
            injected_at_vm=r['injected_at_vm'], recovered_at=r['recovered_at'], stop_reason=r['stop_reason'],
            error=r['error'], first_detection_s=r['first_detection_s'], root_detection_s=r['root_detection_s'],
            root_resolved_s=r['root_resolved_s']))
        step_id = conn.execute(sa.select(steps.c.id).where(steps.c.fault_run_id == r['id'])).scalar_one()
        conn.execute(alerts.update().where(alerts.c.fault_run_id == r['id']).values(step_id=step_id))
        conn.execute(runs.update().where(runs.c.id == r['id']).values(max_total_s=r['hold_s']))
        if r['status'] in ('pending', 'running', 'recovering'):
            conn.execute(locks.insert().values(host=r['target_host'], fault_run_id=r['id'], locked_at=now))


def downgrade() -> None:
    # Lần chạy explore không biểu diễn được bằng lược đồ cũ: bỏ chúng (sự cố vẫn còn, chỉ mất liên kết thử nghiệm)
    op.execute("UPDATE incidents SET fault_run_id = NULL WHERE fault_run_id IN "
               "(SELECT id FROM fault_runs WHERE mode = 'explore')")
    op.execute("DELETE FROM fault_run_alerts WHERE fault_run_id IN (SELECT id FROM fault_runs WHERE mode = 'explore')")
    op.execute("DELETE FROM fault_host_locks")
    op.execute("DELETE FROM fault_run_steps WHERE fault_run_id IN (SELECT id FROM fault_runs WHERE mode = 'explore')")
    op.execute("DELETE FROM fault_runs WHERE mode = 'explore'")
    with op.batch_alter_table('fault_run_alerts', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('fk_fault_run_alerts_step_id_fault_run_steps'), type_='foreignkey')
        batch_op.drop_column('step_id')
    with op.batch_alter_table('fault_runs', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('fk_fault_runs_template_id_fault_templates'), type_='foreignkey')
        batch_op.drop_constraint(batch_op.f('ck_fault_runs_mode'), type_='check')
        batch_op.drop_column('max_total_s')
        batch_op.drop_column('abort_reason')
        batch_op.drop_column('template_snapshot')
        batch_op.drop_column('template_id')
        batch_op.drop_column('mode')
    op.drop_table('fault_host_locks')
    with op.batch_alter_table('fault_run_steps', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_fault_run_steps_fault_run_id'))
    op.drop_table('fault_run_steps')
    op.drop_table('fault_templates')
