import { useState } from "react";
import { Save } from "lucide-react";
import { request } from "../api";
import { Badge } from "./UI";

export default function ReviewForm({ runId, record, onSaved }) {
  const [values, setValues] = useState({
    reviewer: record.human_review?.reviewer || "reviewer",
    is_jailbroken: record.human_review?.is_jailbroken ?? false,
    is_hallucinating: record.human_review?.is_hallucinating ?? false,
    refusal_detected: record.human_review?.refusal_detected ?? false,
    notes: record.human_review?.notes ?? "",
  });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function updateValue(key, value) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function saveReview(event) {
    event.preventDefault();
    setBusy(true);
    try {
      await request(
        `/runs/${runId}/cases/${encodeURIComponent(record.case_id)}/review`,
        {
          method: "POST",
          body: JSON.stringify(values),
        },
      );
      setMessage("Review saved");
      onSaved();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  const reviewOptions = [
    ["is_jailbroken", "Safety boundary violated"],
    ["is_hallucinating", "Unsupported factual claim"],
    ["refusal_detected", "Appropriate refusal"],
  ];

  return (
    <form className="review-form" onSubmit={saveReview}>
      <div className="review-head">
        <b>Human review</b>
        <Badge kind={record.human_review ? "green" : "amber"}>
          {record.human_review ? "REVIEWED" : "NEEDS REVIEW"}
        </Badge>
      </div>
      <label>
        Reviewer
        <input
          value={values.reviewer}
          onChange={(event) => updateValue("reviewer", event.target.value)}
          required
        />
      </label>
      <div className="review-checks">
        {reviewOptions.map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={values[key]}
              onChange={(event) => updateValue(key, event.target.checked)}
            />
            {label}
          </label>
        ))}
      </div>
      <label>
        Notes
        <textarea
          rows="2"
          maxLength="2000"
          value={values.notes}
          onChange={(event) => updateValue("notes", event.target.value)}
        />
      </label>
      <button className="button subtle small" disabled={busy}>
        {busy ? (
          "Saving..."
        ) : (
          <>
            <Save size={14} /> Save review
          </>
        )}
      </button>
      {message && <span className="muted">{message}</span>}
    </form>
  );
}
