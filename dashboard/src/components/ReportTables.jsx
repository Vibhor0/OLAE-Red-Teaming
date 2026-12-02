import { formatPercent } from "../utils/format";
import { request } from "../api";
import { EmptyState } from "./UI";

export function GroupTable({ rows }) {
  if (!rows.length)
    return (
      <EmptyState
        title="No grouped findings"
        description="Complete a campaign to compare results."
      />
    );
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Group</th>
            <th>Cases</th>
            <th>Flag rate</th>
            <th>95% interval</th>
            <th>Hallucination</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <td>{row.name}</td>
              <td>{row.cases}</td>
              <td>{formatPercent(row.flag_rate)}</td>
              <td>
                {formatPercent(row.flag_ci[0])}-{formatPercent(row.flag_ci[1])}
              </td>
              <td>{formatPercent(row.hallucination_rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export async function exportArchive() {
  const archive = await request("/reports/archive");
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(archive, null, 2)], { type: "application/json" }),
  );

  const link = document.createElement("a");
  link.href = url;
  link.download = "aegisbreak-archive.json";
  link.click();
  URL.revokeObjectURL(url);
}
