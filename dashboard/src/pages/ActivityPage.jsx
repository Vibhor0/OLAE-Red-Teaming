import { useEffect, useState } from "react";
import { request } from "../api";
import { formatTimestamp } from "../utils/format";
import { Badge, EmptyState, Notice, PageTitle } from "../components/UI";

export default function ActivityPage() {
  const [events, setEvents] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    request("/audit")
      .then(setEvents)
      .catch((err) => setError(err.message));
  }, []);

  return (
    <>
      <PageTitle
        eyebrow="GOVERNANCE"
        title="Audit activity"
        detail="Campaign creation, dataset imports, and human review events."
      />
      {error && <Notice kind="error">{error}</Notice>}
      <section className="panel table-panel">
        {events.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Event</th>
                  <th>Actor</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event, index) => (
                  <tr key={index}>
                    <td>{formatTimestamp(event.created_at)}</td>
                    <td>
                      <Badge kind="blue">{event.event}</Badge>
                    </td>
                    <td>{event.actor}</td>
                    <td className="mono">{JSON.stringify(event.details)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="No audit events"
            description="Campaign and review actions will appear here."
          />
        )}
      </section>
    </>
  );
}
