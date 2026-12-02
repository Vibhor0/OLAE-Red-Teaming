from alembic import op
import sqlalchemy as sa

revision = "0001 initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    tables = set(inspector.get_table_names())
    if "campaigns" not in tables:
        op.create_table(
            "campaigns",
            sa.Column("run_id", sa.String(length=36), primary_key=True),
            sa.Column("status", sa.String(length=20), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("payload", sa.JSON(), nullable=False),
        )
    if "evaluation_records" not in tables:
        op.create_table(
            "evaluation_records",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("run_id", sa.String(length=36), nullable=False),
            sa.Column("case_id", sa.String(length=128), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("payload", sa.JSON(), nullable=False),
            sa.UniqueConstraint("run_id", "case_id", name="uq_run_case"),
        )
    if "audit_events" not in tables:
        op.create_table(
            "audit_events",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("event", sa.String(length=80), nullable=False),
            sa.Column("actor", sa.String(length=120), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("details", sa.JSON(), nullable=False),
        )
    indexes = {
        table: {row["name"] for row in inspector.get_indexes(table)} for table in tables
    }
    for name, table, column in (
        ("ix_campaigns_status", "campaigns", "status"),
        ("ix_campaigns_created_at", "campaigns", "created_at"),
        ("ix_evaluation_records_run_id", "evaluation_records", "run_id"),
        ("ix_audit_events_event", "audit_events", "event"),
        ("ix_audit_events_created_at", "audit_events", "created_at"),
    ):
        if name not in indexes.get(table, set()):
            op.create_index(name, table, [column])


def downgrade():
    pass
