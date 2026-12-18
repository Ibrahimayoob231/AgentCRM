import { useState } from "react";
import { CheckCircle2, CircleDashed, Database, Download, Mail, Sparkles } from "lucide-react";
import { post, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { useAuth } from "../auth.jsx";
import { Head, Load, Spinner } from "../ui.jsx";

function Row({ icon: Icon, name, on, detail, hint, children }) {
  return (
    <section className="conn">
      <div className="conn-icon"><Icon size={22} aria-hidden="true" /></div>
      <div className="conn-body">
        <h2>{name} <span className={"status " + (on ? "on" : "off")}>{on ? <CheckCircle2 size={14} /> : <CircleDashed size={14} />} {on ? "Connected" : "Not connected"}</span></h2>
        <p>{detail}</p>
        {!on && <p className="how">{hint}</p>}
        {children}
      </div>
    </section>
  );
}

export default function Connections() {
  const { data, error } = useApi("/integrations");
  const { user } = useAuth();
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const test = async () => {
    setBusy(true);
    try { const r = await post("/integrations/test-email"); toast(`Test email sent to ${r.sent_to}.`); } catch (e) { toast(e.message, "err"); }
    setBusy(false);
  };
  return (
    <>
      <Head title="Connections" sub="What this server is wired to. Secrets live in the server’s environment and are never shown here." />
      <Load d={data} e={error}>
        {data && (
          <div className="conns">
            <Row icon={Database} name="Database" on detail={`${data.database.engine}. ${data.database.hint}`} />
            <Row icon={Sparkles} name="Claude agent" on={data.llm.connected}
              detail={data.llm.connected ? `Model ${data.llm.model}. The Copilot and autopilot can plan with free-form requests.` : "Running the rule-based offline planner. It only understands the suggested prompts."}
              hint="Add ANTHROPIC_API_KEY to backend/.env and restart the server." />
            <Row icon={Mail} name="Email (SMTP)" on={data.email.configured}
              detail={data.email.configured ? `Approved emails are delivered from ${data.email.sender} via ${data.email.host}, with replies going to ${user.email}.` : "Approved emails are recorded on the contact’s timeline but not delivered."}
              hint="Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM in backend/.env and restart the server.">
              {data.email.configured && user.role !== "sales" && <button className="btn ghost" onClick={test} disabled={busy}>{busy ? <><Spinner /> Sending…</> : `Send a test email to ${user.email}`}</button>}
            </Row>
            <section className="conn">
              <div className="conn-icon"><Download size={22} aria-hidden="true" /></div>
              <div className="conn-body"><h2>Your data</h2><p>Your contacts, deals and timeline are stored in the database above and are visible only to your company. Sales reps see only their own customers.</p>
                <a className="btn ghost" href="/api/contacts/export.csv" download>Export contacts as CSV</a></div>
            </section>
          </div>
        )}
      </Load>
    </>
  );
}
