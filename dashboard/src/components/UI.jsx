import { Beaker } from "lucide-react";
import { NavLink } from "react-router-dom";

export function PageTitle({ eyebrow, title, detail, actions }) {
  return (
    <div className="page-title">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{detail}</p>
      </div>
      {actions && <div className="title-actions">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, caption, icon: Icon, tone = "blue" }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}>
        <Icon size={18} />
      </div>
      <div className="stat-label">{label}</div>
      <strong>{value}</strong>
      <small>{caption}</small>
    </div>
  );
}

export function EmptyState({ title, description }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Beaker size={23} />
      </div>
      <b>{title}</b>
      <p>{description}</p>
    </div>
  );
}

export function Badge({ children, kind = "neutral" }) {
  return <span className={`badge ${kind}`}>{children}</span>;
}

export function Notice({ children, kind = "" }) {
  return <div className={`notice ${kind}`}>{children}</div>;
}

export function ButtonLink({ to, children, icon }) {
  return (
    <NavLink className="button primary" to={to}>
      {icon}
      {children}
    </NavLink>
  );
}
