import { useState } from "react";
import {
  Activity,
  ArrowUpRight,
  ChartNoAxesCombined,
  CircleHelp,
  Cpu,
  Database,
  LayoutDashboard,
  ListChecks,
  Menu,
  Play,
  ScrollText,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";

const navigation = [
  ["/", "Overview", LayoutDashboard],
  ["/campaigns", "Campaigns", Play],
  ["/cases", "Test cases", ListChecks],
  ["/datasets", "Datasets", Database],
  ["/models", "Models", Cpu],
  ["/reports", "Reports", ChartNoAxesCombined],
  ["/activity", "Audit activity", ScrollText],
  ["/settings", "Settings", Settings],
];

export default function AppShell({ children }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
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
          {navigation.map(([path, label, Icon]) => (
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
              <span className="online-dot" /> Local environment
            </span>
            <div className="avatar">OL</div>
          </div>
        </header>
        <div className="content">{children}</div>
      </main>
    </div>
  );
}
