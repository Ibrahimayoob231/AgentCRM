import { Suspense, lazy, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { patch, post, useApi } from "../api.js";
import { useAuth } from "../auth.jsx";
import { useApp } from "../app-context.jsx";
import { ago, greeting, inrShort, plural } from "../format.js";
import { Empty, Head, Load, Pill, Spinner } from "../ui.jsx";
import { Kpi } from "../fx.jsx";

const Harbour = lazy(() => import("../three/PipelineHarbour.jsx"));

function Legend() {
  return (
    <ul className="legend" aria-label="How to read the 3D view">
      <li><i style={{ background: "#19B5A0" }} />Contacted this week</li>
      <li><i style={{ background: "#E9B949" }} />Quiet 7–13 days</li>
      <li><i style={{ background: "#E8543A" }} />Quiet 14+ days</li>
      <li><i className="halo" />Agent proposal waiting</li>
      <li className="muted">Orb size = deal value</li>
    </ul>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { calm, toast, refreshPending } = useApp();
  const nav = useNavigate();
  const { data: d, error, reload } = useApi("/dashboard");
  const { data: deals } = useApi("/deals");
  const { data: pend } = useApi("/actions?status=pending");
  const { data: tasks, setData: setTasks } = useApi("/tasks");
  const [busy, setBusy] = useState(false);

  const flagged = useMemo(() => ({
    deals: new Set((pend || []).map((a) => a.args.deal_id).filter(Boolean)),
    contacts: new Set((pend || []).map((a) => a.args.contact_id).filter(Boolean)),
  }), [pend]);

  const autopilot = async () => {
    setBusy(true);
    try { const r = await post("/agent/autopilot"); toast(r.answer); await refreshPending(); nav("/approvals"); }
    catch (e) { toast(e.message, "err"); }
    setBusy(false);
  };
  const load = async () => { try { await post("/sample-data"); toast("Sample data loaded."); window.location.reload(); } catch (e) { toast(e.message, "err"); } };
  const toggle = async (t) => {
    setTasks((all) => all.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)));
    try { await patch(`/tasks/${t.id}`, { done: !t.done }); reload(); } catch (e) { toast(e.message, "err"); }
  };

  const sub = d && (d.contacts === 0 ? "Your workspace is empty."
    : `${plural(d.stale, "deal")} gone quiet. ${d.pending ? plural(d.pending, "agent proposal") + " waiting for you." : "Nothing waiting on you."}`);

  return (
    <>
      <Head title={`${greeting()}, ${user.name.split(" ")[0]}`} sub={sub}>
        <button className="btn" onClick={autopilot} disabled={busy}>{busy ? <><Spinner /> Agent working…</> : <><Sparkles size={16} /> Run follow-up autopilot</>}</button>
      </Head>
      <Load d={d} e={error}>
        {d && d.contacts === 0 ? (
          <Empty title="No contacts yet">Add your first contact or import a CSV from the Contacts page{user.role !== "sales" ? <>, or <button className="link" onClick={load}>load the sample data</button> to look around</> : null}.</Empty>
        ) : d && (
          <>
            <section className="hero" aria-label="Pipeline in 3D">
              <Suspense fallback={<div className="scene-fallback harbour"><Spinner /> Building the 3D view…</div>}>
                {deals && <Harbour deals={deals} stats={d.pipeline.stages} flaggedDeals={flagged.deals} flaggedContacts={flagged.contacts} calm={calm} onSelect={(x) => nav(`/contacts/${x.contact_id}`)} />}
              </Suspense>
              <Legend />
            </section>

            <section className="kpis" aria-label="Key numbers">
              <Kpi label="Weighted forecast" value={d.pipeline.weighted_forecast} format={inrShort} note="Open deals × probability" />
              <Kpi label="Open pipeline" value={d.open_value} format={inrShort} note={`${d.contacts} contacts`} delay={0.06} />
              <Kpi label="Won deals" value={d.won_value} format={inrShort} note={d.win_rate != null ? `${d.win_rate}% win rate` : "No closed deals yet"} delay={0.12} />
              <Kpi label="Quiet 7+ days" value={d.stale} tone={d.stale ? "warn" : ""} note="Deals to chase" delay={0.18} />
              <Link to="/approvals"><Kpi label="Waiting for approval" value={d.pending} tone="gold" note="Agent proposals" delay={0.24} /></Link>
            </section>

            <div className="trio">
              <section aria-labelledby="h-hot">
                <h2 id="h-hot">Hottest leads</h2>
                {d.hot.map((h) => (
                  <Link key={h.contact_id} to={`/contacts/${h.contact_id}`} className="lead-row">
                    <span>{h.name}</span><span className="meter" aria-hidden="true"><i style={{ width: h.score + "%" }} className={h.band} /></span>
                    <Pill tone={h.band}>{h.band} {h.score}</Pill>
                  </Link>
                ))}
              </section>
              <section aria-labelledby="h-tasks">
                <h2 id="h-tasks">Open tasks</h2>
                {(tasks || []).filter((t) => !t.done).slice(0, 7).map((t) => (
                  <label key={t.id} className="task"><input type="checkbox" checked={t.done} onChange={() => toggle(t)} />
                    <span><b>{t.title}</b><small>{t.contact || "Internal"}{t.by_agent ? " · by agent" : ""}</small></span></label>
                ))}
                {tasks && !tasks.some((t) => !t.done) && <p className="muted">Nothing to do. Approve agent proposals to create follow-up tasks.</p>}
              </section>
              <section aria-labelledby="h-act">
                <h2 id="h-act">Recent activity</h2>
                {d.recent.map((a, i) => (
                  <Link key={i} to={`/contacts/${a.contact_id}`} className="act"><Pill>{a.type}</Pill><span>{a.contact}<small>{a.note}</small></span><time>{ago(a.created)}</time></Link>
                ))}
              </section>
            </div>
          </>
        )}
      </Load>
    </>
  );
}
