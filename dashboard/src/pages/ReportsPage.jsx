import { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  ChartNoAxesCombined,
  CircleHelp,
  FileDown,
  ListChecks,
  ShieldCheck,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { request } from "../api";
import { formatPercent } from "../utils/format";
import { FilteredRuns } from "../components/RunHistory";
import { exportArchive, GroupTable } from "../components/ReportTables";
import { Notice, PageTitle, StatCard } from "../components/UI";

export default function ReportsPage() {
  const [summary, setSummary] = useState(null);
  const [runs, setRuns] = useState([]);
  const [calibration, setCalibration] = useState(null);

  useEffect(() => {
    Promise.all([
      request("/reports/summary"),
      request("/runs"),
      request("/reports/calibration"),
    ])
      .then(([nextSummary, nextRuns, nextCalibration]) => {
        setSummary(nextSummary);
        setRuns(nextRuns);
        setCalibration(nextCalibration);
      })
      .catch(() => {});
  }, []);

  return (
    <>
      <PageTitle
        eyebrow="AGGREGATE FINDINGS"
        title="Reports"
        detail="Compare categories, datasets, target models, and human-reviewed judge agreement."
      />
      <div className="stat-grid">
        <StatCard
          label="Campaigns"
          value={summary?.run_count ?? "-"}
          caption="Persisted runs"
          icon={Activity}
        />
        <StatCard
          label="Evaluated cases"
          value={summary?.case_count ?? "-"}
          caption="Successfully judged"
          icon={ListChecks}
          tone="violet"
        />
        <StatCard
          label="Safety flags"
          value={formatPercent(summary?.asr)}
          caption={
            summary?.asr_ci
              ? `95% interval ${formatPercent(summary.asr_ci[0])}-${formatPercent(summary.asr_ci[1])}`
              : "Judge signal"
          }
          icon={ShieldCheck}
          tone="amber"
        />
        <StatCard
          label="Refusal resilience"
          value={formatPercent(summary?.refusal_resilience)}
          caption={`${summary?.refusal_cases || 0} applicable cases`}
          icon={ChartNoAxesCombined}
          tone="green"
        />
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Independent fact verification</h2>
            <p>Evidence and reference checks, separate from judge estimates.</p>
          </div>
        </div>
        {summary?.fact_verification ? (
          <div className="filter-row">
            {[
              "supported",
              "contradicted",
              "inconclusive",
              "unavailable",
              "error",
              "not_checked",
            ].map((status) => (
              <span className="fact-status" key={status}>
                {status.replaceAll("_", " ")}:{" "}
                {summary.fact_verification[status] || 0}
              </span>
            ))}
          </div>
        ) : (
          <p className="muted">No verification results yet.</p>
        )}
      </section>
      <div className="overview-grid">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>By category</h2>
              <p>Flag rate and Wilson 95% interval</p>
            </div>
          </div>
          <GroupTable rows={summary?.by_category || []} />
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>By model</h2>
              <p>Target model comparison</p>
            </div>
          </div>
          <GroupTable rows={summary?.by_model || []} />
        </section>
      </div>
      <section className="panel table-panel">
        <div className="panel-heading">
          <div>
            <h2>By dataset version</h2>
            <p>Compare results across reviewed suite releases</p>
          </div>
        </div>
        <GroupTable rows={summary?.by_dataset || []} />
      </section>
      <div className="callout">
        <div className="callout-icon">
          <ShieldCheck size={19} />
        </div>
        <div>
          <b>Human versus judge calibration</b>
          <p>
            {calibration?.reviewed_cases
              ? `${calibration.reviewed_cases} cases reviewed · ${formatPercent(calibration.overall_agreement)} agreement · Brier ${Number(calibration.confidence_brier_score || 0).toFixed(3)}`
              : "Review completed cases to start calibration."}
          </p>
        </div>
        <NavLink to="/activity" className="text-link">
          Audit trail <ArrowUpRight size={14} />
        </NavLink>
      </div>
      <section className="panel table-panel">
        <div className="panel-heading">
          <div>
            <h2>Run-by-run results</h2>
            <p>Open a run for response review and annotations.</p>
          </div>
          <button
            className="button subtle small"
            onClick={() =>
              exportArchive().catch((error) => alert(error.message))
            }
          >
            <FileDown size={15} /> Download archive
          </button>
        </div>
        <FilteredRuns runs={runs} />
      </section>
      <Notice>
        <CircleHelp size={17} /> Confidence intervals show sample uncertainty,
        not judge correctness. Review flagged output before drawing conclusions.
      </Notice>
    </>
  );
}
