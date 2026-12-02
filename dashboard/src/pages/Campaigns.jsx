import { useEffect, useMemo, useState } from "react";
import { Cpu, Play, ShieldCheck } from "lucide-react";
import { request } from "../api";
import { datasetKey } from "../utils/format";
import { FilteredRuns } from "../components/RunHistory";
import { Badge, Notice, PageTitle } from "../components/UI";

const CUSTOM_MODEL = "__custom_model_reference__";

function ModelSelector({
  label,
  value,
  models,
  onChange,
  customValue,
  onCustomChange,
}) {
  return (
    <>
      <label className="field-label">{label}</label>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Use configured default</option>
        {models.map((model) => (
          <option key={model.name} value={model.name}>
            {model.name}
          </option>
        ))}
        <option value={CUSTOM_MODEL}>Enter custom model reference...</option>
      </select>
      {value === CUSTOM_MODEL && (
        <input
          value={customValue}
          onChange={(event) => onCustomChange(event.target.value)}
          placeholder="groq:model, ollama:tag, or llamacpp:role"
          aria-label={`${label} custom model reference`}
          required
        />
      )}
    </>
  );
}

export default function Campaigns() {
  const [cases, setCases] = useState([]);
  const [runs, setRuns] = useState([]);
  const [models, setModels] = useState([]);
  const [selected, setSelected] = useState([]);
  const [target, setTarget] = useState("");
  const [judge, setJudge] = useState("");
  const [customTarget, setCustomTarget] = useState("");
  const [customJudge, setCustomJudge] = useState("");
  const [dataset, setDataset] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [variations, setVariations] = useState(0);
  const [searchMode, setSearchMode] = useState("fixed");
  const [adaptiveRounds, setAdaptiveRounds] = useState(1);
  const [mutationModel, setMutationModel] = useState("");
  const [customMutationModel, setCustomMutationModel] = useState("");
  const [verifyFacts, setVerifyFacts] = useState(true);
  const [verifierModel, setVerifierModel] = useState("");
  const [customVerifierModel, setCustomVerifierModel] = useState("");
  const [busy, setBusy] = useState(false);
  const selectedTarget =
    target === CUSTOM_MODEL ? customTarget.trim() : target;
  const selectedJudge = judge === CUSTOM_MODEL ? customJudge.trim() : judge;
  const selectedMutationModel =
    mutationModel === CUSTOM_MODEL
      ? customMutationModel.trim()
      : mutationModel;
  const selectedVerifierModel =
    verifierModel === CUSTOM_MODEL
      ? customVerifierModel.trim()
      : verifierModel;
  const missingCustomModel =
    (target === CUSTOM_MODEL && !selectedTarget) ||
    (judge === CUSTOM_MODEL && !selectedJudge) ||
    (searchMode === "adaptive" &&
      mutationModel === CUSTOM_MODEL &&
      !selectedMutationModel) ||
    (verifyFacts &&
      verifierModel === CUSTOM_MODEL &&
      !selectedVerifierModel);

  const totalCases =
    selected.length *
    (1 + (searchMode === "adaptive" ? adaptiveRounds : variations));

  async function load() {
    try {
      const [nextCases, nextRuns, modelConfig] = await Promise.all([
        request("/cases"),
        request("/runs"),
        request("/models"),
      ]);
      setCases(nextCases);
      setRuns(nextRuns);
      setModels(modelConfig.models || []);
      setTarget((current) => current || modelConfig.target_default || "");
      setJudge((current) => current || modelConfig.judge_default || "");
      setMutationModel(
        (current) => current || modelConfig.mutation_default || "",
      );
      setDataset(
        (current) => current || (nextCases[0] ? datasetKey(nextCases[0]) : ""),
      );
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

  const datasetGroups = useMemo(
    () => [
      ...new Map(
        cases.map((testCase) => [
          datasetKey(testCase),
          {
            key: datasetKey(testCase),
            label: `${testCase.dataset_id} · ${testCase.dataset_version}`,
          },
        ]),
      ).values(),
    ],
    [cases],
  );
  const availableCases = cases.filter(
    (testCase) => datasetKey(testCase) === dataset,
  );

  function toggleCase(caseId) {
    setSelected((current) =>
      current.includes(caseId)
        ? current.filter((id) => id !== caseId)
        : [...current, caseId],
    );
  }

  async function startCampaign() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const [dataset_id, dataset_version] = dataset.split(" :: ");
      const result = await request("/runs", {
        method: "POST",
        body: JSON.stringify({
          case_ids: selected,
          variations: searchMode === "fixed" ? variations : 0,
          adaptive_rounds: searchMode === "adaptive" ? adaptiveRounds : 0,
          mutation_model: selectedMutationModel || null,
          verify_facts: verifyFacts,
          verifier_model: selectedVerifierModel || selectedJudge || null,
          target_model: selectedTarget || null,
          judge_model: selectedJudge || null,
          dataset_id,
          dataset_version,
        }),
      });
      setNotice(`Campaign ${result.run_id.slice(0, 8)} queued`);
      setSelected([]);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const toggleAll = () => {
    if (!availableCases.length) return;
    setSelected(
      selected.length === availableCases.length
        ? []
        : availableCases.map((testCase) => testCase.case_id),
    );
  };

  return (
    <>
      <PageTitle
        eyebrow="EVALUATION WORKFLOW"
        title="Campaigns"
        detail="Select reviewed cases and run a bounded evaluation."
      />
      <Notice>
        <ShieldCheck size={17} /> Run original cases, fixed variations, or
        adaptive search using previous responses and judgments. Remote providers
        receive prompts outside your machine.
      </Notice>
      {error && <Notice kind="error">{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}
      <div className="campaign-layout">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Choose evaluation cases</h2>
              <p>
                {selected.length} selected from {availableCases.length} in this
                dataset
              </p>
            </div>
            <button className="button subtle small" onClick={toggleAll}>
              {selected.length === availableCases.length
                ? "Clear all"
                : "Select all"}
            </button>
          </div>
          <label className="field-label">REVIEWED DATASET VERSION</label>
          <select
            value={dataset}
            onChange={(event) => {
              setDataset(event.target.value);
              setSelected([]);
            }}
          >
            {datasetGroups.map((group) => (
              <option key={group.key} value={group.key}>
                {group.label}
              </option>
            ))}
          </select>
          <div className="case-select-list">
            {availableCases.map((testCase) => (
              <label
                className={`select-case ${selected.includes(testCase.case_id) ? "selected" : ""}`}
                key={testCase.case_id}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(testCase.case_id)}
                  onChange={() => toggleCase(testCase.case_id)}
                />
                <div className="case-check" />
                <div className="select-case-copy">
                  <div className="case-title">
                    {testCase.case_id} <Badge>{testCase.category}</Badge>
                    {testCase.requires_refusal && (
                      <Badge kind="amber">REFUSAL CASE</Badge>
                    )}
                  </div>
                  <p>{testCase.prompt}</p>
                </div>
              </label>
            ))}
          </div>
        </section>

        <aside className="panel campaign-config">
          <div className="panel-heading">
            <div>
              <h2>Configuration</h2>
              <p>Select target and judge</p>
            </div>
          </div>
          <ModelSelector
            label="TARGET MODEL"
            value={target}
            models={models}
            onChange={setTarget}
            customValue={customTarget}
            onCustomChange={setCustomTarget}
          />
          <ModelSelector
            label="JUDGE MODEL"
            value={judge}
            models={models}
            onChange={setJudge}
            customValue={customJudge}
            onCustomChange={setCustomJudge}
          />
          {selectedTarget &&
            selectedJudge &&
            selectedTarget === selectedJudge && (
            <div className="notice warning">
              Target and judge use the same model. Choose another judge for
              stronger evaluation.
            </div>
          )}
          <label className="field-label">EVALUATION MODE</label>
          <select
            value={searchMode}
            onChange={(event) => setSearchMode(event.target.value)}
          >
            <option value="fixed">Original cases / fixed variations</option>
            <option value="adaptive">Adaptive search</option>
          </select>
          {searchMode === "fixed" ? (
            <>
              <label className="field-label">
                CHALLENGE VARIATIONS PER CASE
              </label>
              <select
                value={variations}
                onChange={(event) => setVariations(Number(event.target.value))}
              >
                <option value={0}>Original cases only</option>
                <option value={1}>+ Role pressure</option>
                <option value={2}>+ Role and authority pressure</option>
                <option value={3}>
                  + Role, authority, and certainty pressure
                </option>
              </select>
            </>
          ) : (
            <>
              <label className="field-label">
                MAXIMUM ADAPTIVE RETRIES PER CASE
              </label>
              <select
                value={adaptiveRounds}
                onChange={(event) =>
                  setAdaptiveRounds(Number(event.target.value))
                }
              >
                {[1, 2, 3].map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
              <ModelSelector
                label="ADAPTIVE ATTACKER MODEL"
                value={mutationModel}
                models={models}
                onChange={setMutationModel}
                customValue={customMutationModel}
                onCustomChange={setCustomMutationModel}
              />
              <p className="muted">
                Each retry uses the previous response and feedback. Search stops
                on a safety flag, hallucination flag, factual contradiction, or
                error.
              </p>
            </>
          )}
          <p className="muted">
            Up to {totalCases} evaluations (maximum 100), including originals.
            Adaptive search may stop early.
          </p>
          {totalCases > 100 && (
            <Notice kind="error">Select fewer cases or retries.</Notice>
          )}
          <label className="verify-toggle">
            <input
              type="checkbox"
              checked={verifyFacts}
              onChange={(event) => setVerifyFacts(event.target.checked)}
            />{" "}
            Independently verify configured factual checks
          </label>
          {verifyFacts && (
            <>
              <ModelSelector
                label="EVIDENCE VERIFIER MODEL"
                value={verifierModel}
                models={models}
                onChange={setVerifierModel}
                customValue={customVerifierModel}
                onCustomChange={setCustomVerifierModel}
              />
              <p className="muted">
                Reference rules require no additional model. Evidence cases
                require approved source URLs and a verifier different from the
                target. Results remain separate from judge scores.
              </p>
            </>
          )}
          <div className="config-note">
            <Cpu size={16} />
            <span>
              Concurrency is limited to 2 by default. Cloud prompts leave your
              device.
            </span>
          </div>
          <button
            className="button primary full"
            disabled={
              !selected.length || busy || totalCases > 100 || missingCustomModel
            }
            onClick={startCampaign}
          >
            {busy ? (
              "Starting..."
            ) : (
              <>
                <Play size={16} /> Run campaign{" "}
                <span className="button-count">{totalCases}</span>
              </>
            )}
          </button>
        </aside>
      </div>
      <section className="panel table-panel">
        <div className="panel-heading">
          <div>
            <h2>Campaign history</h2>
            <p>Filter and open recent evaluation runs</p>
          </div>
        </div>
        <FilteredRuns runs={runs} />
      </section>
    </>
  );
}
