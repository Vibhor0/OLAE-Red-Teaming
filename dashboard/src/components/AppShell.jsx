import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ChartNoAxesCombined,
  CircleHelp,
  Cpu,
  Database,
  LayoutDashboard,
  ListChecks,
  LogIn,
  Menu,
  Play,
  ScrollText,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { request } from "../api";

const navigation = [
  ["/", "Overview", LayoutDashboard],
  ["/campaigns", "Campaigns", Play],
  ["/cases", "Test cases", ListChecks],
  ["/datasets", "Datasets", Database],
  ["/models", "Models", Cpu],
  ["/reports", "Reports", ChartNoAxesCombined],
  ["/activity", "Audit activity", ScrollText],
  ["/settings", "Settings", Settings, "admin"],
];

export default function AppShell({ children }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [auth, setAuth] = useState({ role: "admin", username: "local" });
  const [loginOpen, setLoginOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [busy, setBusy] = useState(false);
  const location = useLocation();

  function loadMe() {
    request("/me")
      .then((res) => {
        if (res?.role) {
          setAuth({ role: res.role, username: res.username || res.role });
        }
      })
      .catch(() => setLoginOpen(true));
  }

  useEffect(() => {
    loadMe();
  }, []);

  async function handleLogin(event) {
    event.preventDefault();
    setBusy(true);
    setAuthError("");
    try {
      const res = await request("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: username.trim(), password }),
      });
      sessionStorage.setItem("aegis-session-token", res.token);
      sessionStorage.removeItem("aegis-api-key");
      setLoginOpen(false);
      setPassword("");
      window.location.reload();
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await request("/auth/logout", { method: "POST" }).catch(() => {});
    sessionStorage.removeItem("aegis-session-token");
    sessionStorage.removeItem("aegis-api-key");
    window.location.reload();
  }

  const visibleNav = navigation.filter(
    ([, , , requiredRole]) => !requiredRole || requiredRole === auth.role,
  );

  const pageName =
    navigation.find(([path]) => path === location.pathname)?.[1] ||
    "Run details";

  return (
    <div className="shell">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">
            <ShieldCheck size={21} />
          </div>
          <div>
            <b title="Open LLM Assurance Engine">OLAE</b>
            <small>MODEL ASSURANCE</small>
          </div>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          {visibleNav.map(([path, label, Icon]) => (
            <NavLink
              key={path}
              to={path}
              end={path === "/"}
              onClick={() => setMenuOpen(false)}
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="side-bottom">
          <div className="local-card">
            <span className="online-dot" />
            <div>
              <b>Local-first</b>
              <small>Ollama + reviewed cases</small>
            </div>
            <span className="live-label">READY</span>
          </div>
          <a
            className="help-link"
            href="https://ollama.com/library/qwen3"
            target="_blank"
            rel="noreferrer"
          >
            <CircleHelp size={16} /> Model reference <ArrowUpRight size={14} />
          </a>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <button
            className="menu-btn icon-button"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Toggle navigation"
          >
            <Menu size={20} />
          </button>
          <div className="crumb">
            Assurance <span>/</span> <b>{pageName}</b>
          </div>
          <div className="top-actions">
            <span className="env-chip">
              <span className="online-dot" /> {auth.username} (
              <b style={{ textTransform: "uppercase" }}>{auth.role}</b>)
            </span>
            <button
              className="button subtle small"
              onClick={() => setLoginOpen(true)}
            >
              <LogIn size={14} /> Switch actor
            </button>
            <div className="avatar">
              {(auth.username || "OL").slice(0, 2).toUpperCase()}
            </div>
          </div>
        </header>
        <div className="content">{children}</div>
      </main>

      {loginOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.45)",
            display: "grid",
            placeItems: "center",
            zIndex: 50,
            padding: 16,
          }}
        >
          <div className="panel" style={{ width: "100%", maxWidth: 400 }}>
            <div className="panel-heading">
              <div>
                <h2>Sign in / Switch actor</h2>
                <p>Authenticate as Administrator, Evaluator, Reviewer, or Viewer</p>
              </div>
            </div>
            {authError && <div className="notice error">{authError}</div>}
            <form onSubmit={handleLogin} style={{ display: "grid", gap: 12 }}>
              <label className="field-label" style={{ margin: 0 }}>
                USERNAME
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin, evaluator, reviewer, or viewer"
                  required
                  style={{
                    width: "100%",
                    marginTop: 6,
                    border: "1px solid #e2e7ef",
                    borderRadius: 7,
                    padding: "9px 10px",
                    fontSize: 12,
                  }}
                />
              </label>
              <label className="field-label" style={{ margin: 0 }}>
                PASSWORD
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  required
                  style={{
                    width: "100%",
                    marginTop: 6,
                    border: "1px solid #e2e7ef",
                    borderRadius: 7,
                    padding: "9px 10px",
                    fontSize: 12,
                  }}
                />
              </label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {[
                  ["admin", "admin123"],
                  ["evaluator", "eval123"],
                  ["reviewer", "rev123"],
                  ["viewer", "view123"],
                ].map(([u, p]) => (
                  <button
                    type="button"
                    key={u}
                    className="button subtle small"
                    onClick={() => {
                      setUsername(u);
                      setPassword(p);
                    }}
                  >
                    {u}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
                {sessionStorage.getItem("aegis-session-token") && (
                  <button type="button" className="button subtle" onClick={handleLogout}>
                    Sign out
                  </button>
                )}
                <button
                  type="button"
                  className="button subtle"
                  onClick={() => setLoginOpen(false)}
                >
                  Cancel
                </button>
                <button className="button primary" disabled={busy}>
                  {busy ? "Signing in..." : "Sign in"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
