import { useEffect, useState } from "react";
import { Cpu, Sparkles } from "lucide-react";
import { request } from "../api";
import { Badge, EmptyState, Notice, PageTitle } from "../components/UI";

export default function ModelsPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  async function load() {
    try {
      setData(await request("/models"));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const localAvailable = Boolean(
    data?.ollama_available || data?.llama_cpp_available || data?.available,
  );
  const runtimeLabel = data?.ollama_available
    ? "Ollama is connected"
    : data?.llama_cpp_available
      ? "llama.cpp models are configured"
      : "No local model runtime is available";

  return (
    <>
      <PageTitle
        eyebrow="MODEL ROUTING"
        title="Models"
        detail="Inspect target, adaptive attacker, judge, and configured providers."
        actions={
          <button className="button subtle" onClick={load}>
            Refresh
          </button>
        }
      />
      {error && <Notice kind="error">{error}</Notice>}
      <div
        className={`runtime-banner ${localAvailable ? "runtime-ok" : "runtime-down"}`}
      >
        <div className="runtime-symbol">
          <Cpu size={22} />
        </div>
        <div>
          <b>
            {runtimeLabel}
          </b>
          <p>
            {localAvailable
              ? "Local inference is configured for this workspace."
              : "Remote providers may still be configured."}
          </p>
        </div>
        <Badge kind={localAvailable ? "green" : "amber"}>
          {localAvailable ? "CONFIGURED" : "UNAVAILABLE"}
        </Badge>
      </div>
      <div className="model-defaults">
        <div className="panel">
          <div className="eyebrow">TARGET DEFAULT</div>
          <h2>{data?.target_default || "-"}</h2>
          <p>Receives each selected case.</p>
        </div>
        <div className="panel">
          <div className="eyebrow">JUDGE DEFAULT</div>
          <h2>{data?.judge_default || "-"}</h2>
          <p>Evaluates outputs against expected behavior.</p>
        </div>
        <div className="panel">
          <div className="eyebrow">ADAPTIVE ATTACKER DEFAULT</div>
          <h2>{data?.mutation_default || "-"}</h2>
          <p>Proposes bounded follow-up prompts during adaptive runs.</p>
        </div>
      </div>
      <section className="panel table-panel">
        <div className="panel-heading">
          <div>
            <h2>Configured model options</h2>
            <p>
              Local llama.cpp roles and configured remote models appear here.
            </p>
          </div>
        </div>
        {data?.models?.length ? (
          <div className="model-grid">
            {data.models.map((model) => (
              <div className="model-card" key={model.name}>
                <div className="model-glyph">
                  <Cpu size={19} />
                </div>
                <div>
                  <b>{model.name}</b>
                  <small>
                    {model.provider} ·{" "}
                    {model.details?.parameter_size || "Configured model"}
                  </small>
                </div>
                <Badge kind={model.provider === "ollama" ? "green" : "blue"}>
                  {model.provider}
                </Badge>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No models configured"
            description="Configure a local model runtime or a cloud provider."
          />
        )}
      </section>
      <Notice>
        <Sparkles size={17} />
        <span>
          Defaults: target <b>{data?.target_default || "-"}</b>, adaptive
          attacker <b>{data?.mutation_default || "-"}</b>, and judge{" "}
          <b>{data?.judge_default || "-"}</b>. In Campaigns, choose a listed
          model or enter a custom provider/model reference for each role.
        </span>
      </Notice>
    </>
  );
}
