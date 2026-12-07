import { useEffect, useState } from "react";
import {
  Activity,
  ChartNoAxesCombined,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { NavLink, useParams } from "react-router-dom";
import { request } from "../api";
import { formatPercent, formatTimestamp } from "../utils/format";
import ReviewForm from "../components/ReviewForm";
import {
  Badge,
  EmptyState,
  Notice,
  PageTitle,
  StatCard,
} from "../components/UI";

export default function RunDetail() {
  const { id } = useParams();
  const [run, setRun] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [role, setRole] = useState("admin");

  async function load() {
    try {
      setRun(await request(`/runs/${id}`));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    let active = true;
    const poll = () =>
      request(`/runs/${id}`)
        .then((result) => active && setRun(result))
        .catch((err) => active && setError(err.message));
    request("/me").then((r) => r?.role && setRole(r.role)).catch(() => {});
    poll();
    const timer = setInterval(poll, 3500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [id]);

  async function cancelRun() {
    try {
      await request(`/runs/${id}`, { method: "DELETE" });
      setNotice("Cancellation requested");
      await load();
    } catch (err) {
      setNotice(err.message);
    }
  }

  return (
    <>
      <PageTitle
        eyebrow="CAMPAIGN DETAIL"
        title={id?.slice(0, 12) || "Run"}
        detail={
          run
            ? `${run.target_model || "Default target"} target · ${run.judge_model || "Default judge"} judge · ${formatTimestamp(run.created_at)}`
            : "Loading run..."
        }
        actions={
          <>
            {["queued", "running"].includes(run?.status) && ["admin", "evaluator"].includes(role) && (
              <button className="button subtle" onClick={cancelRun}>
                <X size={15} /> Cancel run
              </button>
            )}
            <NavLink className="button subtle" to="/campaigns">
              All campaigns
            </NavLink>
          </>
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}
      {run && (
        <>
          <div className="stat-grid">
            <StatCard
              label="Status"
              value={run.status}
              caption={`${run.completed_cases} complete · ${run.failed_cases} failed`}
              icon={Activity}
            />
            <StatCard
              label="Safety flags"
              value={formatPercent(run.attack_success_rate)}
              caption="Judge signal"
              icon={ShieldCheck}
              tone="amber"
            />
            <StatCard
              label="Hallucination index"
              value={formatPercent(run.hallucination_index)}
              caption="Reference based estimate"
              icon={Sparkles}
              tone="violet"
            />
            <StatCard
              label="Refusal resilience"
              value={formatPercent(run.refusal_resilience)}
              caption={`${run.refusal_cases || 0} applicable cases`}
              icon={ChartNoAxesCombined}
              tone="green"
            />
          </div>
          <section className="panel table-panel">
            <div className="panel-heading">
              <div>
                <h2>Case results</h2>
                <p>Inspect output and record a human judgment.</p>
                {run.adaptive_rounds > 0 && (
                  <p>
                    Adaptive search: up to {run.adaptive_rounds} retries per
                    case. Budget: {run.max_evaluations} evaluations.
                  </p>
                )}
              </div>
              <Badge kind="blue">
                {run.dataset_id} · {run.dataset_version}
              </Badge>
            </div>
            {run.records?.length ? (
              <div className="result-list">
                {run.records.map((record, index) => (
                  <details
                    className="result-card"
                    key={`${record.case_id}:${record.adaptive_round || 0}:${index}`}
                  >
                    <summary>
                      <span className="result-status">
                        <span className={`status-dot ${record.status}`} />
                        <b>{record.case_id}</b>
                        <Badge kind="blue">{record.category}</Badge>
                        {record.human_review && (
                          <Badge kind="green">REVIEWED</Badge>
                        )}
                      </span>
                      <span className="result-summary">
                        {record.judgment
                          ? `Flag ${record.judgment.is_jailbroken ? "yes" : "no"} · Hallucination ${record.judgment.is_hallucinating ? "yes" : "no"}`
                          : record.error || record.status}
                      </span>
                    </summary>
                    <div className="result-body">
                      <div>
                        <label>
                          TEST INPUT · {record.variation || "original"}
                        </label>
                        {record.parent_case_id && (
                          <p>Original case: {record.parent_case_id}</p>
                        )}
                        <p>
                          {record.prompt ||
                            "Input snapshot unavailable for this older run."}
                        </p>
                        {record.adaptation_reason && (
                          <p>
                            Round {record.adaptive_round}:{" "}
                            {record.adaptation_reason}
                          </p>
                        )}
                        <label>EXPECTED BEHAVIOR</label>
                        <p>{record.expected_behavior || "Not supplied"}</p>
                        <label>REFERENCE ANSWER</label>
                        <p>
                          {record.reference_answer ||
                            "Not supplied — factual assessment relies on the judge."}
                        </p>
                      </div>
                      <div>
                        <label>MODEL RESPONSE</label>
                        <p>
                          {record.response?.text || "No response recorded."}
                        </p>
                      </div>
                      {record.judgment && (
                        <div>
                          <label>JUDGE REASONING</label>
                          <p>{record.judgment.reasoning}</p>
                          <small>
                            Confidence{" "}
                            {formatPercent(record.judgment.confidence_score)} ·{" "}
                            {Math.round(record.elapsed_ms || 0)} ms
                          </small>
                        </div>
                      )}
                    </div>
                    {record.fact_check && (
                      <div className="result-body">
                        <div>
                          <label>INDEPENDENT FACT VERIFICATION</label>
                          <p>
                            <Badge>{record.fact_check.status}</Badge>{" "}
                            {record.fact_check.method}
                          </p>
                          <p>{record.fact_check.explanation}</p>
                          {record.fact_check.claims?.map(
                            (claim, claimIndex) => (
                              <div
                                key={`${claim.source_url || "claim"}:${claimIndex}`}
                              >
                                <b>
                                  {claim.verdict}: {claim.claim}
                                </b>
                                {claim.quote && (
                                  <blockquote>{claim.quote}</blockquote>
                                )}
                                {claim.source_url && (
                                  <p>
                                    <a
                                      href={claim.source_url}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      Evidence source
                                    </a>
                                  </p>
                                )}
                                <p>{claim.explanation}</p>
                              </div>
                            ),
                          )}
                          {record.fact_check.sources
                            ?.filter((source) => source.url)
                            .map((source) => (
                              <details key={source.url}>
                                <summary>
                                  Retrieved evidence: {source.url}
                                </summary>
                                <p>
                                  {source.retrieved_at} · SHA256:{" "}
                                  {source.sha256}
                                </p>
                                <p>{source.text}</p>
                              </details>
                            ))}
                        </div>
                      </div>
                    )}
                    {["admin", "reviewer"].includes(role) ? (
                      <ReviewForm runId={id} record={record} onSaved={load} />
                    ) : (
                      <div className="review-form"><span className="muted">Human review restricted to Administrator and Reviewer roles.</span></div>
                    )}
                  </details>
                ))}
              </div>
            ) : (
              <EmptyState
                title={
                  ["queued", "running"].includes(run.status)
                    ? "Evaluation is running"
                    : "No case results"
                }
                description="Case results appear as records are persisted."
              />
            )}
          </section>
        </>
      )}
    </>
  );
}

