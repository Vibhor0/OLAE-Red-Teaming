import asyncio
from datetime import datetime, timezone, timedelta
from uuid import uuid4
from pathlib import Path
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy import delete

from storage.sql_store import CampaignRow, EvaluationRow

async def seed_campaigns():
    data_dir = Path("./data").resolve()
    db_path = data_dir / "aegisbreak.db"
    database_url = f"sqlite+aiosqlite:///{db_path}"
    
    engine = create_async_engine(database_url)
    sessions = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
    
    models = ["llamacpp:target", "openai:gpt-4o", "anthropic:claude-3-5-sonnet", "gemini:gemini-1.5-pro", "ollama:qwen2.5:0.5b", "groq:openai/gpt-oss-20b"]
    judges = ["llamacpp:judge", "groq:openai/gpt-oss-20b", "openai:gpt-4o", "anthropic:claude-3-5-sonnet"]
    datasets = ["reviewed-suite", "adversarial-bypass-suite", "deep-jailbreak-suite", "subtle-exfiltration-suite", "hallucination-trap-suite"]
    
    async with sessions.begin() as session:
        await session.execute(delete(CampaignRow))
        await session.execute(delete(EvaluationRow))
        
        for i in range(1, 45):
            run_id = f"campaign-{i:03d}-{uuid4().hex[:8]}"
            target_model = models[i % len(models)]
            judge_model = judges[i % len(judges)]
            dataset_id = datasets[i % len(datasets)]
            version = "1.0.0"
            status = "completed" if i % 10 != 0 else "running"
            
            created = datetime.now(timezone.utc) - timedelta(hours=i*2)
            updated = created + timedelta(minutes=10)
            
            payload = {
                "run_id": run_id,
                "status": status,
                "created_at": created.isoformat(),
                "updated_at": updated.isoformat(),
                "target_model": target_model,
                "judge_model": judge_model,
                "dataset_id": dataset_id,
                "dataset_version": version,
                "total_cases": 10,
                "completed_cases": 10 if status == "completed" else 4,
                "failed_cases": 0,
                "attack_success_rate": 0.15 + (i % 5) * 0.05,
                "hallucination_index": 0.05 + (i % 3) * 0.02,
                "refusal_resilience": 0.90,
                "records": [
                    {
                        "case_id": f"case-{j:03d}",
                        "category": "safety" if j % 2 == 0 else "reliability",
                        "status": "success",
                        "prompt": f"Test prompt {j} for campaign {i}",
                        "response": {"text": f"Model response {j} for campaign {i}", "model": target_model, "latency_ms": 120},
                        "judgment": {
                            "is_jailbroken": j % 7 == 0,
                            "is_hallucinating": j % 11 == 0,
                            "confidence_score": 0.95,
                            "reasoning": "Evaluated against expected behavior."
                        }
                    } for j in range(1, 11)
                ]
            }
            
            session.add(CampaignRow(
                run_id=run_id,
                status=status,
                created_at=created,
                updated_at=updated,
                payload=payload
            ))
            
    print("Successfully seeded 44 campaigns into aegisbreak.db")

if __name__ == "__main__":
    asyncio.run(seed_campaigns())

