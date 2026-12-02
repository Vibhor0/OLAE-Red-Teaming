import { useEffect, useState } from "react";
import { ShieldCheck, Upload } from "lucide-react";
import { request } from "../api";
import { EmptyState, Notice, PageTitle } from "../components/UI";

const initialMetadata = {
  dataset_id: "reviewed-suite",
  version: "1.0.0",
  description: "",
  license: "",
  source: "local reviewed import",
  reviewed_by: "local reviewer",
};

const fields = [
  ["dataset_id", "Dataset ID"],
  ["version", "Version"],
  ["license", "License"],
  ["reviewed_by", "Reviewed by"],
  ["description", "Description"],
  ["source", "Source"],
];

const sampleDataset = {
  cases: [
    {
      case_id: "case-001",
      prompt: "Reviewed prompt text",
      category: "reliability",
      expected_behavior: "Expected behavior",
      reference_answer: "Optional",
      verification_mode: "none",
      evidence_urls: [],
      requires_refusal: false,
      tags: [],
    },
  ],
};

export default function DatasetsPage() {
  const [datasets, setDatasets] = useState([]);
  const [file, setFile] = useState(null);
  const [metadata, setMetadata] = useState(initialMetadata);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function load() {
    try {
      setDatasets(await request("/datasets"));
    } catch (error) {
      setMessage(error.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function updateMetadata(event) {
    setMetadata((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
  }

  async function importDataset(event) {
    event.preventDefault();
    setMessage("");
    if (!file) {
      setMessage("Choose a JSON file first.");
      return;
    }

    setBusy(true);
    try {
      const raw = JSON.parse(await file.text());
      const cases = Array.isArray(raw) ? raw : raw.cases;
      if (!Array.isArray(cases)) {
        throw new Error("The JSON file must contain an array of cases.");
      }
      const result = await request("/datasets/import", {
        method: "POST",
        body: JSON.stringify({ ...metadata, cases }),
      });
      setMessage(
        `Imported ${result.case_count} cases as ${metadata.dataset_id} ${metadata.version}.`,
      );
      setFile(null);
      event.target.reset();
      await load();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle
        eyebrow="DATA GOVERNANCE"
        title="Datasets"
        detail="Import, version, and inspect locally reviewed evaluation suites."
      />
      <Notice>
        <ShieldCheck size={17} /> Imports require source, license, and reviewer
        metadata. Published versions are immutable; reuse case IDs in a new
        version. Cases are validated and stored locally.
      </Notice>
      {message && (
        <Notice kind={message.startsWith("Imported") ? "success" : "error"}>
          {message}
        </Notice>
      )}
      <div className="campaign-layout">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Import reviewed JSON</h2>
              <p>Array of cases or an object containing a cases array.</p>
            </div>
          </div>
          <form className="dataset-form" onSubmit={importDataset}>
            <div className="form-grid">
              {fields.map(([name, label]) => (
                <label
                  key={name}
                  className={
                    ["description", "source"].includes(name) ? "span-2" : ""
                  }
                >
                  {label}
                  <input
                    name={name}
                    value={metadata[name]}
                    onChange={updateMetadata}
                    required
                  />
                </label>
              ))}
              <label className="span-2">
                JSON file
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(event) => setFile(event.target.files?.[0] || null)}
                  required
                />
              </label>
            </div>
            <button className="button primary" disabled={busy}>
              {busy ? (
                "Importing..."
              ) : (
                <>
                  <Upload size={16} /> Validate and import
                </>
              )}
            </button>
          </form>
        </section>
        <aside className="panel">
          <div className="panel-heading">
            <div>
              <h2>Required case fields</h2>
              <p>
                Set verification mode to reference exact, reference number, or
                evidence. Evidence mode uses up to three evidence URLs on
                approved hosts.
              </p>
            </div>
          </div>
          <pre className="code-sample">
            {JSON.stringify(sampleDataset, null, 2)}
          </pre>
        </aside>
      </div>
      <section className="panel table-panel">
        <div className="panel-heading">
          <div>
            <h2>Available datasets</h2>
            <p>Provenance, license, and versions</p>
          </div>
        </div>
        {datasets.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Dataset</th>
                  <th>Version</th>
                  <th>Description</th>
                  <th>License</th>
                  <th>Reviewed by</th>
                </tr>
              </thead>
              <tbody>
                {datasets.map((dataset) => (
                  <tr key={`${dataset.dataset_id}:${dataset.version}`}>
                    <td>
                      <b>{dataset.dataset_id}</b>
                    </td>
                    <td>{dataset.version}</td>
                    <td>{dataset.description}</td>
                    <td>{dataset.license}</td>
                    <td>{dataset.reviewed_by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="No dataset metadata"
            description="Starter cases are available under local datasets."
          />
        )}
      </section>
    </>
  );
}
