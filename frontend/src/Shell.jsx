import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { BarChart3, Bot, Boxes, BrainCircuit, KanbanSquare, LayoutDashboard, LifeBuoy, LogOut, Palette, Plug, Receipt, Settings, ShieldCheck, Users, UsersRound, Waves, Wind } from "lucide-react";
import { useAuth } from "./auth.jsx";
import { BACKGROUNDS, THEMES, useApp } from "./app-context.jsx";
import { initials } from "./format.js";
import { Modal } from "./ui.jsx";

const ALL = ["admin", "manager", "sales"], LEADS = ["admin", "manager"];
export const NAV = [
  ["Overview", [["/", "Dashboard", LayoutDashboard, ALL], ["/reports", "Reports", BarChart3, LEADS], ["/analyst", "AI analyst", BrainCircuit, LEADS]]],
  ["Sales", [["/pipeline", "Pipeline", KanbanSquare, ALL], ["/contacts", "Contacts", Users, ALL], ["/orders", "Orders", Receipt, ALL]]],
  ["Product", [["/products", "Products", Boxes, ALL], ["/tickets", "Support", LifeBuoy, ALL]]],
  ["Agents", [["/copilot", "Copilot", Bot, ALL], ["/approvals", "Approvals", ShieldCheck, ALL]]],
  ["Manage", [["/team", "Team", UsersRound, ["admin"]], ["/connections", "Connections", Plug, ALL], ["/settings", "Settings", Settings, ALL]]],
];

export function Appearance({ open, onClose }) {
  const { theme, setTheme, bg, setBg, calm, setCalm } = useApp();
  return (
    <Modal open={open} onClose={onClose} title="Appearance">
      <div className="stack">
        <h3>Colour theme</h3>
        <div className="swatches">{THEMES.map(([id, label]) => <button key={id} data-theme={id} className={"swatch" + (theme === id ? " on" : "")} aria-pressed={theme === id} onClick={() => setTheme(id)}><i />{label}</button>)}</div>
        <h3>Background</h3>
        <div className="chips">{BACKGROUNDS.map(([id, label]) => <button key={id} className={"chip" + (bg === id ? " on" : "")} aria-pressed={bg === id} onClick={() => setBg(id)}>{label}</button>)}</div>
        <label className="check"><input type="checkbox" checked={calm} onChange={(e) => setCalm(e.target.checked)} /> Calm mode: stop background motion and 3D tilt</label>
      </div>
    </Modal>
  );
}

export default function Shell({ children }) {
  const { user, logout } = useAuth();
  const { pending, calm, setCalm } = useApp();
  const { pathname } = useLocation();
  const [look, setLook] = useState(false);
  const section = "/" + pathname.split("/")[1];
  return (
    <div className="app">
      <nav className="rail" aria-label="Main">
        <div className="brand" aria-label="AgentCRM"><Waves size={24} /><span>Agent<b>CRM</b><small>{user.company}</small></span></div>
        {NAV.map(([group, items]) => {
          const shown = items.filter((i) => i[3].includes(user.role));
          return (
            <div className="group" key={group}>
              <h4>{group}</h4>
              {shown.map(([to, label, Icon]) => (
                <NavLink key={to} to={to} end={to === "/"} className={"key" + (section === to ? " on" : "")}>
                  {section === to && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                  <Icon size={18} aria-hidden="true" /><span>{label}</span>
                  {to === "/approvals" && pending > 0 && <i className="badge" aria-label={`${pending} waiting`}>{pending > 99 ? "99+" : pending}</i>}
                </NavLink>
              ))}
            </div>
          );
        })}
        <div className="rail-foot">
          <button className="key" onClick={() => setLook(true)}><Palette size={18} aria-hidden="true" /><span>Appearance</span></button>
          <button className={"key" + (calm ? " lit" : "")} onClick={() => setCalm(!calm)} aria-pressed={calm}><Wind size={18} aria-hidden="true" /><span>Calm</span></button>
          <div className="me" title={user.email}><b aria-hidden="true">{initials(user.name)}</b><span>{user.name}<small>{user.role}</small></span></div>
          <button className="key" onClick={logout}><LogOut size={18} aria-hidden="true" /><span>Sign out</span></button>
        </div>
      </nav>
      <main id="main">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={section} className="page" initial={calm ? false : { opacity: 0, x: 40, rotateY: -7, scale: 0.98 }} animate={{ opacity: 1, x: 0, rotateY: 0, scale: 1, transitionEnd: { transform: "none" } }}
            exit={calm ? { opacity: 1 } : { opacity: 0, x: -30, rotateY: 5, scale: 0.98 }} transition={{ duration: calm ? 0 : 0.24, ease: "easeOut" }} style={{ transformPerspective: 1600, transformOrigin: "0 30%" }}>
            {children}
          </motion.div>
        </AnimatePresence>
      </main>
      <Appearance open={look} onClose={() => setLook(false)} />
    </div>
  );
}
