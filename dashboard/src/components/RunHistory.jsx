import { useMemo, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { formatPercent, formatTimestamp } from "../utils/format";
import { Badge, EmptyState } from "./UI";

export function RunTable({ runs }) {
  const navigate = useNavigate();

  if (!runs.length) {
    return (
      <EmptyState
        title="No run history"
        description="Campaign results will appear here."
      />
    );
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Run</th>
            <th>Status</th>
            <th>Model</th>
            <th>Cases</th>
            <th>Safety flags</th>
            <th>Created</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr
              key={run.run_id}
              onClick={() => navigate(`/runs/${run.run_id}`)}
            >
              <td>
                <b className="mono">{run.run_id.slice(0, 12)}</b>
              </td>
              <td>
                <Badge kind={run.status}>{run.status}</Badge>
              </td>
              <td>{run.target_model || "-"}</td>
              <td>
                {run.completed_cases}/{run.total_cases}
              </td>
              <td>{formatPercent(run.attack_success_rate)}</td>
              <td>{formatTimestamp(run.created_at)}</td>
              <td>
                <ArrowUpRight size={16} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FilteredRuns({ runs }) {
  const [status, setStatus] = useState("all");
  const [model, setModel] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const models = useMemo(
    () => [...new Set(runs.map((run) => run.target_model).filter(Boolean))],
    [runs],
  );
  const visibleRuns = runs.filter(
    (run) =>
      (status === "all" || run.status === status) &&
      (model === "all" || run.target_model === model) &&
      (!fromDate || String(run.created_at).slice(0, 10) >= fromDate),
  );

  return (
    <>
      <div className="filter-row">
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label="Filter by status"
        >
          <option value="all">All statuses</option>
          {["queued", "running", "completed", "failed", "cancelled"].map(
            (value) => (
              <option key={value}>{value}</option>
            ),
          )}
        </select>
        <select
          value={model}
          onChange={(event) => setModel(event.target.value)}
          aria-label="Filter by model"
        >
          <option value="all">All target models</option>
          {models.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <input
          type="date"
          value={fromDate}
          onChange={(event) => setFromDate(event.target.value)}
          aria-label="Created on or after"
        />
      </div>
      <RunTable runs={visibleRuns} />
    </>
  );
}
