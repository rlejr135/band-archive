"""Persist the selected theme for each band.

Revision ID: 20261124_27
Revises: 20261115_26
"""
from importlib import import_module

from alembic import op
import sqlalchemy as sa


revision = '20261124_27'
down_revision = '20261115_26'
branch_labels = None
depends_on = None


def _assert_private(bind):
    security = import_module('migrations.versions.20261019_20_reusable_invite_links')
    security._assert_private(bind, (*security.PREVIOUS_TABLES, 'band_invite_link',
                                    'invite_resume_context', 'content_restriction', 'public_archive_like'))


def upgrade():
    bind = op.get_bind()
    postgres = bind.dialect.name == 'postgresql'
    if postgres:
        if op.get_context().as_sql:
            raise RuntimeError('Band themes require a live PostgreSQL migration.')
        timeouts = import_module('migrations.versions.20261023_23_admission_positions_rehearsal_type')
        timeouts._bound_timeouts(bind)
        _assert_private(bind)
    elif bind.dialect.name != 'sqlite':
        raise RuntimeError('Band themes support PostgreSQL and SQLite only.')
    op.add_column('band', sa.Column('theme', sa.String(16), nullable=False, server_default='signal'))
    if postgres:
        _assert_private(bind)


def downgrade():
    bind = op.get_bind()
    if bind.dialect.name == 'postgresql':
        bind.exec_driver_sql('LOCK TABLE public.band IN ACCESS EXCLUSIVE MODE')
    if bind.execute(sa.text("SELECT 1 FROM band WHERE theme <> 'signal' LIMIT 1")).scalar_one_or_none():
        raise RuntimeError('Refusing to discard a saved band theme.')
    op.drop_column('band', 'theme')
