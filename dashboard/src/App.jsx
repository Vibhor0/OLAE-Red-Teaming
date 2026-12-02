import { Route, Routes } from "react-router-dom";
import AppShell from "./components/AppShell";
import ActivityPage from "./pages/ActivityPage";
import Campaigns from "./pages/Campaigns";
import CasesPage from "./pages/CasesPage";
import DatasetsPage from "./pages/DatasetsPage";
import ModelsPage from "./pages/ModelsPage";
import Overview from "./pages/Overview";
import ReportsPage from "./pages/ReportsPage";
import RunDetail from "./pages/RunDetail";
import SettingsPage from "./pages/SettingsPage";

export default function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Overview />} />
        <Route path="/campaigns" element={<Campaigns />} />
        <Route path="/cases" element={<CasesPage />} />
        <Route path="/datasets" element={<DatasetsPage />} />
        <Route path="/models" element={<ModelsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/runs/:id" element={<RunDetail />} />
        <Route path="*" element={<Overview />} />
      </Routes>
    </AppShell>
  );
}
