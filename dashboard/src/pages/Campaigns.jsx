import { useEffect, useMemo, useState } from "react";
import { Cpu, Play, ShieldCheck } from "lucide-react";
import { request } from "../api";
import { datasetKey } from "../utils/format";
import { FilteredRuns } from "../components/RunHistory";
import { Badge, Notice, PageTitle } from "../components/UI";

const CUSTOM_MODEL = "__custom_model_reference__";

function caseCompositeKey(testCase) {
  return `${testCase.dataset_id || "local"} :: ${testCase.dataset_version || "local"} :: ${testCase.case_id}`;
}

function ModelSelector({
  label,
  value,
  models,
  onChange,
  customValue,
  onCustomChange,
  disabled = false,
}) {
  return (
    <>
      <label className="field-label">{label}</label>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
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
  const [dataset, setDataset] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [caseQuery, setCaseQuery] = useState("");
  const [role, setRole] = useState("admin");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [variations, setVariations] = useState(0);
  const [searchMode, setSearchMode] = useState("fixed");
  const [adaptiveRounds, setAdaptiveRounds] = useState(1);
  const [mutationModel, setMutationModel] = useState("");
  const [customMutationModel, setCustomMutationModel] = useState("");
  const [verifyFacts, setVerifyFacts] = useState(false);
  const [verifierModel, setVerifierModel] = useState("");
  const [customVerifierModel, setCustomVerifierModel] = useState("");
  const [busy, setBusy] = useState(false);

  const canRunCampaign = ["admin", "evaluator"].includes(role);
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

  async function loadRuns() {
    try {
      setRuns(await request("/runs"));
    } catch (err) {
      setError(err.message);
    }
  }

  async function load() {
    try {
      const [nextCases, nextRuns, modelConfig, me] = await Promise.all([
        request("/cases"),
        request("/runs"),
        request("/models"),
        request("/me").catch(() => ({ role: "admin" })),
      ]);
      setCases(nextCases);
      setRuns(nextRuns);
      setModels(modelConfig.models || []);
      if (me?.role) setRole(me.role);
      setTarget((current) => current || modelConfig.target_default || "");
      setJudge((current) => current || modelConfig.judge_default || "");
      setMutationModel(
        (current) => current || modelConfig.mutation_default || "",
      );
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
    const timer = setInterval(loadRuns, 5000);
    return () => clearInterval(timer);
  }, []);

  const datasetGroups = useMemo(() => {
    const map = new Map();
    for (const testCase of cases) {
      const key = datasetKey(testCase);
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          key,
          label: `${testCase.dataset_id} · ${testCase.dataset_version}`,
          count: 1,
        });
      }
    }
    return [...map.values()];
  }, [cases]);

  const categories = useMemo(
    () => ["ALL", ...new Set(cases.map((testCase) => testCase.category))],
    [cases],
  );

  const q = caseQuery.trim().toLowerCase();
  const availableCases = cases.filter((testCase) => {
    const matchDs = dataset === "ALL" || datasetKey(testCase) === dataset;
    const matchCat = category === "ALL" || testCase.category === category;
    const matchQuery =
      !q ||
      testCase.case_id.toLowerCase().includes(q) ||
      testCase.prompt.toLowerCase().includes(q) ||
      testCase.dataset_id.toLowerCase().includes(q);
    return matchDs && matchCat && matchQuery;
  });

  function toggleCase(compositeKey) {
    setSelected((current) =>
      current.includes(compositeKey)
        ? current.filter((key) => key !== compositeKey)
        : [...current, compositeKey],
    );
  }

  async function startCampaign() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const selected_cases = selected.map((compositeKey) => {
        const [dataset_id, dataset_version, case_id] =
          compositeKey.split(" :: ");
        return { dataset_id, dataset_version, case_id };
      });
      const result = await request("/runs", {
        method: "POST",
        body: JSON.stringify({
          selected_cases,
          variations: searchMode === "fixed" ? variations : 0,
          adaptive_rounds: searchMode === "adaptive" ? adaptiveRounds : 0,
          mutation_model: selectedMutationModel || null,
          verify_facts: verifyFacts,
          verifier_model: selectedVerifierModel || selectedJudge || null,
          target_model: selectedTarget || null,
          judge_model: selectedJudge || null,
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

  const visibleKeys = availableCases.map(caseCompositeKey);
  const allVisibleSelected =
    visibleKeys.length > 0 &&
    visibleKeys.every((key) => selected.includes(key));

  const toggleAllVisible = () => {
    if (!visibleKeys.length) return;
    if (allVisibleSelected) {
      setSelected((current) =>
        current.filter((key) => !visibleKeys.includes(key)),
      );
    } else {
      setSelected((current) => [...new Set([...current, ...visibleKeys])]);
    }
  };

  return (
    <>
      <PageTitle
        eyebrow="EVALUATION WORKFLOW"
        title="Campaigns"
        detail="Select reviewed cases across any dataset and run a bounded evaluation."
      />
      <Notice>
        <ShieldCheck size={17} /> Run original cases, fixed variations, or
        adaptive search across single or multiple datasets. Remote providers
        receive prompts outside your machine.
      </Notice>
      {!canRunCampaign && (
        <Notice kind="warning">
          Your current role ({role}) is read-only for campaigns. Only
          Administrator and Evaluator roles can create or run campaigns.
        </Notice>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {notice && <Notice kind="success">{notice}</Notice>}
      <div className="campaign-layout">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Choose evaluation cases</h2>
              <p>
                {selected.length} selected across all datasets · showing{" "}
                {availableCases.length} of {cases.length} cases
              </p>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {selected.length > 0 && (
                <button
                  className="button subtle small"
                  onClick={() => setSelected([])}
                >
                  Clear all ({selected.length})
                </button>
              )}
              <button className="button subtle small" onClick={toggleAllVisible}>
                {allVisibleSelected ? "Deselect visible" : "Select visible"}
              </button>
            </div>
          </div>
          <div className="filter-row" style={{ marginBottom: 10 }}>
            <select
              value={dataset}
              onChange={(event) => setDataset(event.target.value)}
              aria-label="Filter by dataset"
            >
              <option value="ALL">
                All datasets ({datasetGroups.length})
              </option>
              {datasetGroups.map((group) => (
                <option key={group.key} value={group.key}>
                  {group.label} ({group.count})
                </option>
              ))}
            </select>
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              aria-label="Filter by category"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === "ALL" ? "All categories" : cat}
                </option>
              ))}
            </select>
            <input
              type="search"
              value={caseQuery}
              onChange={(event) => setCaseQuery(event.target.value)}
              placeholder="Search cases or datasets..."
              aria-label="Search cases"
              style={{
                height: 37,
                border: "1px solid #e2e7ef",
                borderRadius: 7,
                padding: "0 10px",
                fontSize: 11,
                flex: 1,
                minWidth: 160,
              }}
            />
          </div>
          <div className="case-select-list">
            {availableCases.map((testCase) => {
              const compositeKey = caseCompositeKey(testCase);
              const isSelected = selected.includes(compositeKey);
              return (
                <label
                  className={`select-case ${isSelected ? "selected" : ""}`}
                  key={compositeKey}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleCase(compositeKey)}
                  />
                  <div className="case-check" />
                  <div className="select-case-copy">
                    <div className="case-title">
                      {testCase.case_id} <Badge>{testCase.category}</Badge>
                      <Badge kind="blue">{testCase.dataset_id}</Badge>
                      {testCase.requires_refusal && (
                        <Badge kind="amber">REFUSAL CASE</Badge>
                      )}
                    </div>
                    <p>{testCase.prompt}</p>
                  </div>
                </label>
              );
            })}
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
            label="JUDGE MODEL (DISABLED)"
            value={judge}
            models={models}
            onChange={setJudge}
            customValue={customJudge}
            onCustomChange={setCustomJudge}
            disabled={true}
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
          <label className="verify-toggle" style={{ opacity: 0.6 }}>
            <input
              type="checkbox"
              checked={verifyFacts}
              disabled={true}
              onChange={(event) => setVerifyFacts(event.target.checked)}
            />{" "}
            Independently verify configured factual checks (disabled)
          </label>
          <ModelSelector
            label="EVIDENCE VERIFIER MODEL (DISABLED)"
            value={verifierModel}
            models={models}
            onChange={setVerifierModel}
            customValue={customVerifierModel}
            onCustomChange={setCustomVerifierModel}
            disabled={true}
          />
          {verifyFacts && (
            <>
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
              !canRunCampaign ||
              !selected.length ||
              busy ||
              totalCases > 100 ||
              missingCustomModel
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
