import { useEffect, useState } from "react";
import { CircleHelp, Save, ShieldCheck } from "lucide-react";
import { request } from "../api";
import { Badge, Notice, PageTitle } from "../components/UI";

export default function SettingsPage() {
  const [apiKey, setApiKey] = useState(
    sessionStorage.getItem("aegis-api-key") || "",
  );
  const [health, setHealth] = useState(null);
  const [role, setRole] = useState("unknown");
  const [saved, setSaved] = useState(false);

  async function load() {
    try {
      setHealth(await request("/health"));
      const currentUser = await request("/me");
      setRole(currentUser.role);
    } catch {
      setRole("key required or invalid");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function saveKey(event) {
    event.preventDefault();
    sessionStorage.setItem("aegis-api-key", apiKey.trim());
    await load();
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <>
      <PageTitle
        eyebrow="WORKSPACE CONFIGURATION"
        title="Settings"
        detail="Dashboard connection and authentication settings."
      />
      <div className="model-defaults">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>API connection</h2>
              <p>Backend connection status</p>
            </div>
            <Badge kind={health?.status === "ok" ? "green" : "amber"}>
              {health?.status === "ok" ? "ONLINE" : "UNKNOWN"}
            </Badge>
          </div>
          <p className="setting-text">
            API URL:{" "}
            <code>{import.meta.env.VITE_API_URL || "/api (same origin)"}</code>
          </p>
          <p className="setting-text">
            Authentication:{" "}
            <b>
              {health?.auth_enabled
                ? "enabled"
                : "disabled for local development"}
            </b>{" "}
            · Role: <b>{role}</b>
          </p>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Provider credentials</h2>
              <p>Secrets belong on the backend.</p>
            </div>
            <ShieldCheck size={18} />
          </div>
          <p className="setting-text">
            Configure OPENAI_API_KEY, ANTHROPIC_API_KEY, or GOOGLE_API_KEY in
            the backend environment. Add model names with matching
            AEGIS_*_MODELS settings.
          </p>
        </section>
      </div>

      <section className="panel settings-form-panel">
        <div className="panel-heading">
          <div>
            <h2>Dashboard API key</h2>
            <p>Stored in this browser tab session only.</p>
          </div>
        </div>
        <form onSubmit={saveKey}>
          <label className="field-label">
            API key
            <input
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="Empty when local auth is disabled"
            />
          </label>
          <button className="button primary">
            <Save size={15} />
            {saved ? "Saved" : "Save in session"}
          </button>
        </form>
      </section>
      <Notice>
        <CircleHelp size={17} /> Use role-specific keys. API key authentication
        is required before exposing the API beyond loopback. Reviewer names are
        self-reported unless the backend actor is configured.
      </Notice>
    </>
  );
}
