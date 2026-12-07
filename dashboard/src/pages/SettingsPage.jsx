import { useEffect, useState } from "react";
import { CircleHelp, Save, ShieldCheck, UserPlus } from "lucide-react";
import { request } from "../api";
import { Badge, Notice, PageTitle } from "../components/UI";

export default function SettingsPage() {
  const [apiKey, setApiKey] = useState(
    sessionStorage.getItem("aegis-api-key") || "",
  );
  const [health, setHealth] = useState(null);
  const [role, setRole] = useState("unknown");
  const [users, setUsers] = useState([]);
  const [newUser, setNewUser] = useState({
    username: "",
    password: "",
    role: "evaluator",
  });
  const [userMsg, setUserMsg] = useState("");
  const [saved, setSaved] = useState(false);

  async function load() {
    try {
      setHealth(await request("/health"));
      const currentUser = await request("/me");
      setRole(currentUser.role);
      if (currentUser.role === "admin") {
        setUsers(await request("/users").catch(() => []));
      }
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

  async function handleCreateUser(event) {
    event.preventDefault();
    setUserMsg("");
    try {
      await request("/users", {
        method: "POST",
        body: JSON.stringify(newUser),
      });
      setUserMsg(`Created user "${newUser.username}" (${newUser.role}).`);
      setNewUser({ username: "", password: "", role: "evaluator" });
      await load();
    } catch (err) {
      setUserMsg(err.message);
    }
  }

  async function toggleUser(username, isActive) {
    await request(`/users/${encodeURIComponent(username)}/status`, {
      method: "POST",
      body: JSON.stringify({ is_active: !isActive }),
    });
    await load();
  }

  if (role !== "unknown" && role !== "admin") {
    return (
      <>
        <PageTitle
          eyebrow="WORKSPACE CONFIGURATION"
          title="Settings"
          detail="System settings and actor management."
        />
        <Notice kind="error">
          Administrator access is required to manage system settings or user accounts.
        </Notice>
      </>
    );
  }

  return (
    <>
      <PageTitle
        eyebrow="WORKSPACE CONFIGURATION"
        title="Settings"
        detail="System settings, API authentication, and 4-actor user management."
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
            Role: <b>{role}</b>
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
            Configure OPENAI_API_KEY, ANTHROPIC_API_KEY, GOOGLE_API_KEY, or GROQ_API_KEY
            in the backend .env file.
          </p>
        </section>
      </div>

      <section className="panel settings-form-panel">
        <div className="panel-heading">
          <div>
            <h2>Actor & Role Management</h2>
            <p>Create Administrator, Evaluator, Reviewer, or Viewer accounts in SQLite.</p>
          </div>
        </div>
        {userMsg && (
          <Notice kind={userMsg.startsWith("Created") ? "success" : "error"}>
            {userMsg}
          </Notice>
        )}
        <form onSubmit={handleCreateUser} style={{ maxWidth: 640, marginBottom: 16 }}>
          <div className="form-grid">
            <label>
              Username
              <input
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                placeholder="e.g. alice_eval"
                required
              />
            </label>
            <label>
              Password (min 6 chars)
              <input
                type="password"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                required
              />
            </label>
            <label className="span-2">
              Role
              <select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                style={{
                  height: 37,
                  border: "1px solid #e2e7ef",
                  borderRadius: 7,
                  padding: "0 10px",
                  background: "#fff",
                  fontSize: 11,
                }}
              >
                <option value="admin">Administrator (Full access)</option>
                <option value="evaluator">Evaluator (Create & cancel campaigns)</option>
                <option value="reviewer">Reviewer (Add human review comments)</option>
                <option value="viewer">Viewer (Read-only dashboard & audit logs)</option>
              </select>
            </label>
          </div>
          <button className="button primary" style={{ justifySelf: "start" }}>
            <UserPlus size={15} /> Create actor
          </button>
        </form>
        {users.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.username}>
                    <td><b>{u.username}</b></td>
                    <td><Badge kind="blue">{u.role}</Badge></td>
                    <td>
                      <Badge kind={u.is_active ? "green" : "amber"}>
                        {u.is_active ? "ACTIVE" : "DISABLED"}
                      </Badge>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="button subtle small"
                        onClick={() => toggleUser(u.username, u.is_active)}
                      >
                        {u.is_active ? "Disable" : "Enable"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel settings-form-panel">
        <div className="panel-heading">
          <div>
            <h2>Dashboard API key (optional)</h2>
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
              placeholder="Empty when using username/password login"
            />
          </label>
          <button className="button primary">
            <Save size={15} />
            {saved ? "Saved" : "Save in session"}
          </button>
        </form>
      </section>
      <Notice>
        <CircleHelp size={17} /> Set AEGIS_REQUIRE_AUTH=1 in .env when deploying so
        all requests require either a signed-in user session or an API role key.
      </Notice>
    </>
  );
}
