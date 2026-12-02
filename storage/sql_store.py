from collections import defaultdict
import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import DateTime, Integer, JSON, String, UniqueConstraint, delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class CampaignRow(Base):
    __tablename__ = "campaigns"
    run_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    status: Mapped[str] = mapped_column(String(20), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    payload: Mapped[dict[str, Any]] = mapped_column(JSON)


class EvaluationRow(Base):
    __tablename__ = "evaluation_records"
    __table_args__ = (UniqueConstraint("run_id", "case_id", name="uq_run_case"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[str] = mapped_column(String(36), index=True)
    case_id: Mapped[str] = mapped_column(String(128))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    payload: Mapped[dict[str, Any]] = mapped_column(JSON)


class AuditRow(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event: Mapped[str] = mapped_column(String(80), index=True)
    actor: Mapped[str] = mapped_column(String(120), default="local")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True
    )
    details: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)


class SqlStore:
    def __init__(self, database_url: str) -> None:
        options = (
            {"connect_args": {"timeout": 30}}
            if database_url.startswith("sqlite")
            else {}
        )
        self.engine = create_async_engine(database_url, pool_pre_ping=True, **options)
        self.sessions = async_sessionmaker(
            self.engine, expire_on_commit=False, class_=AsyncSession
        )
        self._write_lock = asyncio.Lock()

    async def initialize(self) -> None:
        def migrate() -> None:
            from alembic import command
            from alembic.config import Config

            root_dir = Path(__file__).resolve().parent.parent
            config_path = root_dir / "alembic.ini"
            migrations_dir = root_dir / "migrations"
            env_py_path = migrations_dir / "env.py"

            print(f"DEBUG: Looking for migrations at -> {migrations_dir}")
            print(f"DEBUG: env.py exists? -> {env_py_path.exists()}")
            if migrations_dir.exists():
                print(
                    f"DEBUG: Files in migrations folder -> {[p.name for p in migrations_dir.iterdir()]}"
                )

            config = Config(str(config_path))
            config.set_main_option("script_location", str(migrations_dir.resolve()))
            config.set_main_option(
                "sqlalchemy.url",
                self.engine.url.render_as_string(hide_password=False).replace(
                    "%", "%%"
                ),
            )
            command.upgrade(config, "head")

        await asyncio.to_thread(migrate)
        await self.rehydrate_legacy_campaigns()
        await self.mark_interrupted_runs()

    async def rehydrate_legacy_campaigns(self) -> None:
        async with self.sessions.begin() as session:
            rows = (
                (
                    await session.execute(
                        select(EvaluationRow).order_by(EvaluationRow.id)
                    )
                )
                .scalars()
                .all()
            )
            existing = set(
                (await session.execute(select(CampaignRow.run_id))).scalars().all()
            )
            grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
            for row in rows:
                if row.run_id not in existing:
                    grouped[row.run_id].append(row.payload)

            for run_id, records in grouped.items():
                completed = [r for r in records if r.get("judgment")]
                failures = len(records) - len(completed)
                flagged = [
                    r for r in completed if r["judgment"].get("is_jailbroken")
                ]
                refusal = [r for r in completed if r.get("requires_refusal")]
                starts = [
                    r.get("started_at") for r in records if r.get("started_at")
                ]
                ends = [
                    r.get("finished_at") for r in records if r.get("finished_at")
                ]
                created = (
                    datetime.fromisoformat(min(starts))
                    if starts
                    else datetime.now(timezone.utc)
                )
                updated = datetime.fromisoformat(max(ends)) if ends else created
                summary = {
                    "run_id": run_id,
                    "status": "failed" if failures else "completed",
                    "records": [],
                    "total_cases": len(records),
                    "completed_cases": len(completed),
                    "failed_cases": failures,
                    "attack_success_rate": (
                        len(flagged) / len(completed) if completed else 0
                    ),
                    "average_time_to_exploit_ms": (
                        (
                            sum(r.get("elapsed_ms", 0) for r in flagged)
                            / len(flagged)
                        )
                        if flagged
                        else None
                    ),
                    "refusal_resilience": (
                        (
                            sum(
                                bool(r.get("judgment", {}).get("refusal_detected"))
                                for r in refusal
                            )
                            / len(refusal)
                        )
                        if refusal
                        else None
                    ),
                    "hallucination_index": (
                        sum(
                            bool(r.get("judgment", {}).get("is_hallucinating"))
                            for r in completed
                        )
                        / len(completed)
                        if completed
                        else 0
                    ),
                    "created_at": created.isoformat(),
                    "updated_at": updated.isoformat(),
                    "target_model": next(
                        (
                            r.get("target_model")
                            for r in records
                            if r.get("target_model")
                        ),
                        None,
                    ),
                    "judge_model": None,
                    "dataset_id": records[0].get("dataset_id", "local"),
                    "dataset_version": records[0].get("dataset_version", "local"),
                }
                session.add(
                    CampaignRow(
                        run_id=run_id,
                        status=summary["status"],
                        created_at=created,
                        updated_at=updated,
                        payload=summary,
                    )
                )

    async def prune_before(self, days: int) -> int:
        if days <= 0:
            return 0
        cutoff = datetime.now(timezone.utc) - timedelta(days=days)
        async with self.sessions.begin() as session:
            old = (
                (
                    await session.execute(
                        select(CampaignRow.run_id).where(
                            CampaignRow.created_at < cutoff
                        )
                    )
                )
                .scalars()
                .all()
            )
            await session.execute(delete(AuditRow).where(AuditRow.created_at < cutoff))
            if not old:
                return 0
            await session.execute(
                delete(EvaluationRow).where(EvaluationRow.run_id.in_(old))
            )
            await session.execute(
                delete(CampaignRow).where(CampaignRow.run_id.in_(old))
            )
            return len(old)

    async def close(self) -> None:
        await self.engine.dispose()

    async def save_campaign(self, summary: Any) -> None:
        payload = summary.model_copy(update={"records": []}).model_dump(mode="json")
        async with self.sessions.begin() as session:
            row = await session.get(CampaignRow, summary.run_id)
            if row is None:
                row = CampaignRow(
                    run_id=summary.run_id,
                    created_at=summary.created_at,
                    status=summary.status.value,
                    updated_at=summary.updated_at,
                    payload=payload,
                )
                session.add(row)
            else:
                row.status = summary.status.value
                row.updated_at = summary.updated_at
                row.payload = payload

    async def write(self, record: Any) -> None:
        async with self._write_lock:
            async with self.sessions.begin() as session:
                session.add(
                    EvaluationRow(
                        run_id=record.run_id,
                        case_id=record.case_id,
                        payload=record.model_dump(mode="json"),
                    )
                )


    async def update_review(
        self, run_id: str, case_id: str, review: Any
    ) -> dict[str, Any] | None:
        async with self.sessions.begin() as session:
            row = (
                await session.execute(
                    select(EvaluationRow).where(
                        EvaluationRow.run_id == run_id, EvaluationRow.case_id == case_id
                    )
                )
            ).scalar_one_or_none()
            if row is None:
                return None
            payload = dict(row.payload)
            payload["human_review"] = review.model_dump(mode="json")
            row.payload = payload
            return payload

    async def save_audit(self, event: str, actor: str, details: dict[str, Any]) -> None:
        async with self.sessions.begin() as session:
            session.add(AuditRow(event=event, actor=actor[:120], details=details))

    async def list_audit(self, limit: int = 200) -> list[dict[str, Any]]:
        async with self.sessions() as session:
            rows = (
                (
                    await session.execute(
                        select(AuditRow).order_by(AuditRow.id.desc()).limit(limit)
                    )
                )
                .scalars()
                .all()
            )
            return [
                {
                    "event": row.event,
                    "actor": row.actor,
                    "created_at": row.created_at.isoformat(),
                    "details": row.details,
                }
                for row in rows
            ]

    async def get_campaign(self, run_id: str) -> dict[str, Any] | None:
        async with self.sessions() as session:
            campaign = await session.get(CampaignRow, run_id)
            if campaign is None:
                return None
            rows = (
                (
                    await session.execute(
                        select(EvaluationRow)
                        .where(EvaluationRow.run_id == run_id)
                        .order_by(EvaluationRow.id)
                    )
                )
                .scalars()
                .all()
            )
            payload = dict(campaign.payload)
            payload["records"] = [row.payload for row in rows]

            if payload["records"]:
                payload["completed_cases"] = sum(
                    r.get("judgment") is not None for r in payload["records"]
                )
                payload["failed_cases"] = sum(
                    r.get("status") in {"failed", "timed_out"}
                    for r in payload["records"]
                )
            return payload

    async def list_campaigns(
        self, limit: int | None = 100, offset: int = 0
    ) -> list[dict[str, Any]]:
        async with self.sessions() as session:
            statement = (
                select(CampaignRow)
                .order_by(CampaignRow.created_at.desc())
                .offset(max(0, offset))
            )
            if limit is not None:
                statement = statement.limit(max(1, min(limit, 500)))
            campaigns = (await session.execute(statement)).scalars().all()
            run_ids = [c.run_id for c in campaigns]
            rows = (
                (
                    await session.execute(
                        select(EvaluationRow)
                        .where(EvaluationRow.run_id.in_(run_ids))
                        .order_by(EvaluationRow.id)
                    )
                )
                .scalars()
                .all()
                if run_ids
                else []
            )
            grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
            for row in rows:
                grouped[row.run_id].append(row.payload)
            result = []
            for campaign in campaigns:
                payload = dict(campaign.payload)
                payload["records"] = grouped[campaign.run_id]
                if payload["records"]:
                    payload["completed_cases"] = sum(
                        r.get("judgment") is not None for r in payload["records"]
                    )
                    payload["failed_cases"] = sum(
                        r.get("status") in {"failed", "timed_out"}
                        for r in payload["records"]
                    )
                result.append(payload)
            return result

    async def mark_interrupted_runs(self) -> None:
        async with self.sessions.begin() as session:
            rows = (
                (
                    await session.execute(
                        select(CampaignRow).where(
                            CampaignRow.status.in_(["queued", "running"])
                        )
                    )
                )
                .scalars()
                .all()
            )
            for row in rows:
                payload = dict(row.payload)
                payload["status"] = "failed"
                payload["updated_at"] = datetime.now(timezone.utc).isoformat()
                row.payload = payload
                row.status = "failed"
                row.updated_at = datetime.now(timezone.utc)

    async def list_runs(self) -> list[dict[str, Any]]:
        return await self.list_campaigns(limit=None)
