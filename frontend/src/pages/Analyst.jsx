import { useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { AlertOctagon, AlertTriangle, BrainCircuit, CheckCircle2, Info, Printer, Send, Sparkles, TrendingDown } from "lucide-react";
import { post, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { Bars, LineChart, Panel } from "../charts.jsx";
import { ago, inr, inrShort } from "../format.js";
import { Head, Spinner, Trace } from "../ui.jsx";

const SEVERITY = { critical: [AlertOctagon, "Critical"], serious: [TrendingDown, "Serious"], warning: [AlertTriangle, "Warning"], good: [CheckCircle2, "Good"], info: [Info, "Note"] };
const IDEAS = ["Which products need restocking?", "Which customers are at risk?", "Forecast next month", "Sales by region", "How is the team performing?"];
const AGENT_STEPS = ["Reading sales and margin", "Checking stock levels", "Looking for quiet customers", "Reviewing the pipeline", "Writing up findings"];

export default function Analyst() {
  const { toast, refreshPending, calm } = useApp();
  const { data: history, reload } = useApi("/analyst/history");
  const { data: cfg } = useApi("/config");
  const [q, setQ] = useState(""), [busy, setBusy] = useState(false), [current, setCurrent] = useState(null);
  const run = current || history?.[0];

  const ask = async (message) => {
    if (!message.trim() || busy) return;
    setBusy(true);
    try {
      const r = await post("/analyst/ask", { message });
      setCurrent({ ...r, id: r.run_id, prompt: message }); setQ(""); reload(); refreshPending();
    } catch (e) { toast(e.message, "err"); }
    setBusy(false);
  };

  return (
    <div className="report-page">
      <Head title="AI analyst" sub="An agent that investigates your sales, stock, customers and support, then tells you what needs attention. Follow-up work it proposes waits in Approvals.">
        <button className="btn" onClick={() => ask("Give me the full business briefing")} disabled={busy}>{busy ? <><Spinner /> Investigating…</> : <><Sparkles size={16} /> Run full briefing</>}</button>
        {run && <button className="btn ghost" onClick={() => window.print()}><Printer size={15} /> Print or save PDF</button>}
      </Head>
      <div className="panel ask">
        <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about your business…" aria-label="Question for the analyst" />
          <button className="btn" disabled={busy || !q.trim()}><Send size={16} /> Ask</button>
        </form>
        <div className="chips">{IDEAS.map((i) => <button key={i} className="chip" disabled={busy} onClick={() => ask(i)}>{i}</button>)}</div>
        {cfg?.agent_mode === "offline" && <small>Rule-based mode: the analyst recognises business topics like the ones above. Set ANTHROPIC_API_KEY for free-form questions answered by Claude.</small>}
      </div>

      <AnimatePresence>
        {busy && (
          <motion.ul className="thinking panel" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} aria-live="polite">
            {AGENT_STEPS.map((s, i) => <motion.li key={s} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: calm ? 0 : i * 0.25 }}><BrainCircuit size={15} /> {s}</motion.li>)}
          </motion.ul>
        )}
      </AnimatePresence>

      {!run && !busy && history && <p className="muted">No reports yet. Run the full briefing to get your first one.</p>}
      {run && (
        <div key={run.id} className="analysis">
          <Panel title={run.prompt} sub={run.created ? ago(run.created) : "just now"}>
            <p className="answer">{run.answer}</p>
            <Trace steps={run.steps} />
            {run.steps.some((s) => s.mutating) && <p><Link to="/approvals">Review proposed tasks in Approvals →</Link></p>}
          </Panel>
          <div className="findings">
            {(run.report?.findings || []).map((f, i) => {
              const [Icon, label] = SEVERITY[f.severity] || SEVERITY.info;
              return (
                <motion.article key={f.title + i} className={"finding " + f.severity} initial={calm ? false : { opacity: 0, rotateY: -35, x: -20 }} animate={{ opacity: 1, rotateY: 0, x: 0 }} transition={{ delay: i * 0.07 }} style={{ transformPerspective: 900 }}>
                  <Icon size={20} aria-hidden="true" /><div><span>{label}</span><h3>{f.title}</h3><p>{f.detail}</p></div>
                </motion.article>
              );
            })}
          </div>
          <div className="report-grid">
            {(run.report?.charts || []).map((c, i) => {
              const fmt = c.unit === "money" ? inr : (v) => `${v} units`;
              return (
                <Panel key={c.title} title={c.title} delay={i * 0.07} table={{ head: ["Name", "Value"], rows: c.data.map((d) => [d.label, fmt(d.value)]) }}>
                  {c.kind === "line" ? <LineChart data={c.data} series={[{ key: "value", name: "Revenue", color: "var(--s1)", area: true }]} height={220} />
                    : <Bars rows={c.data.map((d, n) => ({ key: d.label + n, ...d }))} format={c.unit === "money" ? inrShort : (v) => v} />}
                </Panel>
              );
            })}
          </div>
        </div>
      )}

      {history?.length > 1 && (
        <section className="panel"><h2>Earlier reports</h2>
          {history.map((h) => <button key={h.id} className={"q-row" + (run?.id === h.id ? " on" : "")} onClick={() => setCurrent(h)}><BrainCircuit size={15} /><span>{h.prompt} <small>{ago(h.created)}</small></span></button>)}
        </section>
      )}
    </div>
  );
}
