import { useEffect, useState } from "react";
import { Palette } from "lucide-react";
import { patch, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { useAuth } from "../auth.jsx";
import { Appearance } from "../Shell.jsx";
import { Field, Head } from "../ui.jsx";
import { PasswordForm } from "./Login.jsx";

export default function Settings() {
  const { toast } = useApp();
  const { user, setUser } = useAuth();
  const { data: org, reload } = useApi("/org");
  const [f, setF] = useState({ name: "", monthly_target: "" }), [look, setLook] = useState(false);
  useEffect(() => { if (org) setF({ name: org.name, monthly_target: org.monthly_target }); }, [org]);
  const save = async (e) => {
    e.preventDefault();
    try { const r = await patch("/org", { name: f.name, monthly_target: +f.monthly_target || 0 }); setUser((u) => ({ ...u, company: r.name })); toast("Company settings saved."); reload(); } catch (x) { toast(x.message, "err"); }
  };
  return (
    <>
      <Head title="Settings" sub={`Signed in as ${user.email} (${user.role}).`} />
      <div className="settings">
        {user.role === "admin" && (
          <section className="panel"><h2>Company</h2>
            <form onSubmit={save} className="stack">
              <Field label="Company name">{(id) => <input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={160} />}</Field>
              <Field label="Monthly sales target (₹)" hint="Shown as a gauge on the report page.">{(id) => <input id={id} type="number" min="0" value={f.monthly_target} onChange={(e) => setF({ ...f, monthly_target: e.target.value })} />}</Field>
              <div className="row end"><button className="btn">Save</button></div>
            </form>
          </section>
        )}
        <section className="panel"><h2>Change password</h2><PasswordForm onDone={() => toast("Password changed. Other devices were signed out.")} /></section>
        <section className="panel"><h2>Appearance</h2><p className="muted">Colour theme, animated background and calm mode. Saved in this browser.</p><button className="btn ghost" onClick={() => setLook(true)}><Palette size={15} /> Choose look</button></section>
      </div>
      <Appearance open={look} onClose={() => setLook(false)} />
    </>
  );
}
