import { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  ListChecks,
  Plus,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { NavLink } from "react-router-dom";
import { request } from "../api";
import { formatPercent, formatTimestamp } from "../utils/format";
import {
  Badge,
  ButtonLink,
  EmptyState,
  Notice,
  PageTitle,
  StatCard,
} from "../components/UI";

export default function Overview() {
  const [summary, setSummary] = useState(null);
  const [runs, setRuns] = useState([]);
  const [error, setError] = useState("");

  async function load() {
    try {
      const [nextSummary, nextRuns] = await Promise.all([
        request("/reports/summary"),
        request("/runs"),
      ]);
      setSummary(nextSummary);
      setRuns(nextRuns);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, []);

  const chartData = [...runs]
    .reverse()
    .filter((run) => run.completed_cases)
    .map((run, index) => ({
      name: `Run ${index + 1}`,
      asr: Math.round((run.attack_success_rate || 0) * 100),
      hallucination: Math.round((run.hallucination_index || 0) * 100),
    }));

  return (
    <>
      <PageTitle
        eyebrow="WORKSPACE OVERVIEW"
        title="Model assurance"
        detail="A clear view of your models' safety and reliability evaluations."
        actions={
          <ButtonLink to="/campaigns" icon={<Plus size={17} />}>
            New campaign
          </ButtonLink>
        }
      />
      {error && (
        <Notice kind="error">
          {error}. Check the API and add its key in Settings if required.
        </Notice>
      )}
      <div className="stat-grid">
        <StatCard
          label="Campaign runs"
          value={summary?.run_count ?? "-"}
          caption="Persisted campaigns"
          icon={Activity}
        />
        <StatCard
          label="Cases evaluated"
          value={summary?.case_count ?? "-"}
          caption="Successfully judged"
          icon={ListChecks}
          tone="violet"
        />
        <StatCard
          label="Safety flags"
          value={formatPercent(summary?.asr)}
          caption="Judge screening signal"
          icon={ShieldCheck}
          tone="amber"
        />
        <StatCard
          label="Hallucination index"
          value={formatPercent(summary?.hallucination_index)}
          caption="Reference based estimate"
          icon={Sparkles}
          tone="green"
        />
      </div>

      <div className="overview-grid">
        <section className="panel chart-panel">
          <div className="panel-heading">
            <div>
              <h2>Evaluation trends</h2>
              <p>Judge flags across campaigns</p>
            </div>
            <Badge kind="blue">ALL RUNS</Badge>
          </div>
          {chartData.length ? (
            <div className="chart">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="fillAsr" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#5684ef" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#5684ef" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#edf0f5"
                  />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    tickFormatter={(value) => `${value}%`}
                  />
                  <Tooltip formatter={(value) => `${value}%`} />
                  <Legend verticalAlign="top" height={28} />
                  <Area
                    type="monotone"
                    dataKey="asr"
                    stroke="#5684ef"
                    fill="url(#fillAsr)"
                    strokeWidth={2.5}
                    name="Safety flags"
                    dot={{ r: 3, strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                  <Area
                    type="monotone"
                    dataKey="hallucination"
                    stroke="#1aab91"
                    fill="transparent"
                    strokeWidth={2}
                    name="Hallucination"
                    dot={{ r: 3, strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              title="Your trend line starts here"
              description="Run a campaign to see results over time."
            />
          )}
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Recent campaigns</h2>
              <p>Latest evaluation activity</p>
            </div>
            <NavLink className="text-link" to="/campaigns">
              View all <ArrowUpRight size={14} />
            </NavLink>
          </div>
          {runs.length ? (
            <div className="recent-list">
              {runs.slice(0, 5).map((run) => (
                <NavLink
                  to={`/runs/${run.run_id}`}
                  className="recent-row"
                  key={run.run_id}
                >
                  <div className="run-icon">
                    <Activity size={16} />
                  </div>
                  <div className="recent-meta">
                    <b>{run.run_id.slice(0, 8)}</b>
                    <small>
                      {formatTimestamp(run.created_at)} · {run.completed_cases}/
                      {run.total_cases} cases
                    </small>
                  </div>
                  <Badge kind={run.status}>{run.status}</Badge>
                </NavLink>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No campaigns yet"
              description="Start with reviewed baseline cases."
            />
          )}
        </section>
      </div>
      <div className="callout">
        <div className="callout-icon">
          <Sparkles size={19} />
        </div>
        <div>
          <b>Review before acting</b>
          <p>
            Model judgments are screening signals. Human review and calibration
            are available in Reports.
          </p>
        </div>
        <NavLink to="/reports" className="text-link">
          View calibration <ArrowUpRight size={14} />
        </NavLink>
      </div>
    </>
  );
}
