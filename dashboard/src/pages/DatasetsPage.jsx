import { useEffect, useState } from "react";
import { ShieldCheck, Upload } from "lucide-react";
import { request } from "../api";
import { Badge, EmptyState, Notice, PageTitle } from "../components/UI";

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
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("admin");

  async function load() {
    try {
      setDatasets(await request("/datasets"));
    } catch (error) {
      setMessage(error.message);
    }
  }

  useEffect(() => {
    load();
    request("/me").then((r) => r?.role && setRole(r.role)).catch(() => {});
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
        actions={<Badge kind="green">{datasets.length} DATASETS</Badge>}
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
            <button className="button primary" disabled={busy || role !== "admin"} title={role !== "admin" ? "Only Administrators can import datasets" : ""}>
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
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter datasets..."
            aria-label="Filter datasets"
            style={{
              height: 34,
              border: "1px solid #e2e7ef",
              borderRadius: 7,
              padding: "0 10px",
              fontSize: 11,
              minWidth: 200,
            }}
          />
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
                {datasets
                  .filter((dataset) => {
                    const q = query.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      dataset.dataset_id.toLowerCase().includes(q) ||
                      dataset.description.toLowerCase().includes(q)
                    );
                  })
                  .map((dataset) => (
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
