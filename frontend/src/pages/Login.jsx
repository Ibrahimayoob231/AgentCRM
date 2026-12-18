import { Suspense, lazy, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { useApp } from "../app-context.jsx";
import { Field, Spinner } from "../ui.jsx";
import { Appearance } from "../Shell.jsx";
import { Palette } from "lucide-react";

const FlowScene = lazy(() => import("../three/FlowScene.jsx"));

export default function Login() {
  const { login, register, user } = useAuth();
  const { calm, dark } = useApp();
  const [look, setLook] = useState(false);
  const nav = useNavigate();
  const [cfg, setCfg] = useState(null);
  const [mode, setMode] = useState("in");
  const [f, setF] = useState({ company_name: "", name: "", email: "", password: "", sample_data: true });
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { api("/config").then(setCfg).catch(() => setCfg({ signup_enabled: true, agent_mode: "offline" })); }, []);
  useEffect(() => { if (user) nav("/", { replace: true }); }, [user, nav]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { mode === "in" ? await login(f.email, f.password) : await register(f); }
    catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const signup = cfg?.signup_enabled !== false;

  return (
    <div className="login">
      <div className="login-bg" aria-hidden="false"><Suspense fallback={null}><FlowScene calm={calm} dark={dark} /></Suspense></div>
      <section className="login-hero" aria-label="Product overview">
        <div className="login-copy">
          <div className="brand big">Agent<b>CRM</b></div>
          <h1>Sell smarter.<br />Agents help.</h1>
          <p>The CRM for product companies: customers, orders, stock and support in one place, live reports for leadership, and AI agents whose every change waits for your approval.</p>
        </div>
      </section>
      <section className="login-panel">
        <form onSubmit={submit} className="login-card" aria-labelledby="auth-title">
          <h2 id="auth-title">{mode === "in" ? "Sign in" : "Register your company"}</h2>
          {signup && (
            <div className="seg" role="tablist" aria-label="Sign in or create account">
              <button type="button" role="tab" aria-selected={mode === "in"} className={mode === "in" ? "on" : ""} onClick={() => { setMode("in"); setErr(""); }}>Sign in</button>
              <button type="button" role="tab" aria-selected={mode === "up"} className={mode === "up" ? "on" : ""} onClick={() => { setMode("up"); setErr(""); }}>Register company</button>
            </div>
          )}
          {mode === "up" && <Field label="Company name">{(id) => <input id={id} value={f.company_name} onChange={set("company_name")} required maxLength={160} autoComplete="organization" />}</Field>}
          {mode === "up" && <Field label="Your name (you become the admin)">{(id) => <input id={id} value={f.name} onChange={set("name")} required autoComplete="name" />}</Field>}
          <Field label="Work email">{(id) => <input id={id} type="email" value={f.email} onChange={set("email")} required autoComplete="email" />}</Field>
          <Field label="Password" hint={mode === "up" ? "At least 8 characters." : undefined}>
            {(id) => <input id={id} type="password" value={f.password} onChange={set("password")} required minLength={mode === "up" ? 8 : 1} autoComplete={mode === "up" ? "new-password" : "current-password"} />}
          </Field>
          {mode === "up" && (
            <label className="check"><input type="checkbox" checked={f.sample_data} onChange={set("sample_data")} /> Start with sample data (products, customers, a year of orders) so there is something to explore</label>
          )}
          {err && <div className="err" role="alert">{err}</div>}
          <button className="btn big" disabled={busy}>{busy ? <><Spinner /> Working…</> : mode === "in" ? "Sign in" : "Create company account"}</button>
          {mode === "in" && <p className="fine">Team member? Your admin creates your account.</p>}
          <button type="button" className="link" onClick={() => setLook(true)}><Palette size={14} /> Change look</button>
          <p className="fine">{cfg ? (cfg.agent_mode === "llm" ? "Claude agent connected on this server." : "Agents run in offline mode on this server. Add an API key to switch on Claude.") : " "}</p>
        </form>
      </section>
      <Appearance open={look} onClose={() => setLook(false)} />
    </div>
  );
}

export function PasswordForm({ onDone }) {
  const { changePassword } = useAuth();
  const [f, setF] = useState({ current: "", next: "", again: "" }), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr("");
    if (f.next !== f.again) return setErr("The new passwords don’t match.");
    setBusy(true);
    try { await changePassword(f.current, f.next); setF({ current: "", next: "", again: "" }); onDone?.(); } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const input = (k, label, auto) => <Field label={label}>{(id) => <input id={id} type="password" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} required minLength={k === "current" ? 1 : 8} autoComplete={auto} />}</Field>;
  return (
    <form onSubmit={submit} className="stack">
      {input("current", "Current password", "current-password")}{input("next", "New password", "new-password")}{input("again", "Repeat new password", "new-password")}
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn" disabled={busy}>Change password</button>
    </form>
  );
}

export function ChangePassword() {
  const { user, logout } = useAuth();
  return (
    <div className="gate">
      <div className="login-card"><h2>Welcome, {user.name.split(" ")[0]}</h2><p>Replace your temporary password before you start.</p><PasswordForm /><button className="link" onClick={logout}>Sign out</button></div>
    </div>
  );
}
