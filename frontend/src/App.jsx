import { Suspense, lazy } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./auth.jsx";
import Background from "./Background.jsx";
import Shell from "./Shell.jsx";
import Login, { ChangePassword } from "./pages/Login.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Pipeline from "./pages/Pipeline.jsx";
import Contacts from "./pages/Contacts.jsx";
import Copilot from "./pages/Copilot.jsx";
import Approvals from "./pages/Approvals.jsx";
import Connections from "./pages/Connections.jsx";
import Products from "./pages/Products.jsx";
import Orders from "./pages/Orders.jsx";
import Tickets from "./pages/Tickets.jsx";
import Team from "./pages/Team.jsx";
import Settings from "./pages/Settings.jsx";
import { Spinner } from "./ui.jsx";

const Reports = lazy(() => import("./pages/Reports.jsx"));
const Analyst = lazy(() => import("./pages/Analyst.jsx"));

export default function App() {
  const { user } = useAuth();
  const location = useLocation();
  if (user === undefined) return <div className="splash"><Spinner size={22} /> Loading AgentCRM…</div>;
  if (!user) return <><Background /><Routes><Route path="/login" element={<Login />} /><Route path="*" element={<Navigate to="/login" replace />} /></Routes></>;
  if (user.must_change_password) return <><Background /><ChangePassword /></>;
  const leads = user.role !== "sales", admin = user.role === "admin";
  return (
    <>
      <Background />
      <Shell>
        <Suspense fallback={<p className="muted"><Spinner /> Loading…</p>}>
          {/* location is passed in so the outgoing page keeps showing itself during the page transition */}
          <Routes location={location}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/pipeline" element={<Pipeline />} />
            <Route path="/contacts" element={<Contacts />} />
            <Route path="/contacts/:id" element={<Contacts />} />
            <Route path="/orders" element={<Orders />} />
            <Route path="/products" element={<Products />} />
            <Route path="/tickets" element={<Tickets />} />
            <Route path="/copilot" element={<Copilot />} />
            <Route path="/approvals" element={<Approvals />} />
            <Route path="/connections" element={<Connections />} />
            <Route path="/settings" element={<Settings />} />
            {leads && <Route path="/reports" element={<Reports />} />}
            {leads && <Route path="/analyst" element={<Analyst />} />}
            {admin && <Route path="/team" element={<Team />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Shell>
    </>
  );
}
