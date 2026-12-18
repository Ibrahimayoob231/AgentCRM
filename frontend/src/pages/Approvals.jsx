import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useTransform } from "framer-motion";
import { ArrowRight, Check, ListTodo, Mail, RotateCcw, Sparkles, StickyNote, X } from "lucide-react";
import { post, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { ago, inr } from "../format.js";
import { Empty, Head, Pill, Spinner, Trace } from "../ui.jsx";

const ICON = { send_email: Mail, create_task: ListTodo, update_deal_stage: ArrowRight, log_note: StickyNote };
const KIND = { send_email: "Email", create_task: "Follow-up task", update_deal_stage: "Stage change", log_note: "Note" };

function Face({ a, smtp }) {
  const p = a.preview || {}, Icon = ICON[a.tool] || Sparkles;
  return (
    <>
      <div className="face-kind"><Icon size={16} aria-hidden="true" /> {KIND[a.tool] || a.tool}<span>{ago(a.created)}</span></div>
      {a.tool === "send_email" && (<>
        <dl className="mail"><dt>To</dt><dd>{p.to} <small>&lt;{p.email}&gt;</small>{p.company ? <small> · {p.company}</small> : null}</dd><dt>Subject</dt><dd><b>{a.args.subject}</b></dd></dl>
        <pre className="letter">{a.args.body}</pre>
        <p className="fine">{!smtp ? "Email isn’t connected on this server, so approving records it on the timeline without sending." : /\.example$/i.test(p.email || "") ? "Sample address: approving records it but never sends." : "Approving sends this from your connected mailbox."}</p>
      </>)}
      {a.tool === "create_task" && (<><h3 className="face-title">{a.args.title}</h3><p>For <b>{p.to}</b>{p.company ? ` at ${p.company}` : ""}, due in {a.args.due_in_days} {a.args.due_in_days === 1 ? "day" : "days"}.</p></>)}
      {a.tool === "update_deal_stage" && (<><h3 className="face-title">{p.deal}</h3><p>{p.contact} · {inr(p.value)}</p><div className="move"><Pill>{p.from}</Pill><ArrowRight size={18} /><Pill tone="ok">{p.to}</Pill></div></>)}
      {a.tool === "log_note" && (<><h3 className="face-title">Note for {p.to}</h3><p className="quote">{a.args.note}</p></>)}
    </>
  );
}

function DeckCard({ a, index, dir, calm, smtp, h, onDecide }) {
  const x = useMotionValue(0);
  const rot = useTransform(x, [-240, 240], [-9, 9]);
  const yes = useTransform(x, [30, 150], [0, 1]), no = useTransform(x, [-150, -30], [1, 0]);
  const top = index === 0;
  return (
    <motion.article className={"dcard" + (top ? " top" : "")} aria-hidden={!top}
      style={{ height: h, zIndex: 20 - index, x: top ? x : 0, rotate: top && !calm ? rot : 0, transformPerspective: 1100 }}
      initial={calm ? false : { y: 60, scale: 0.9, opacity: 0 }}
      animate={{ y: index * 20, scale: 1 - index * 0.05, rotateX: calm ? 0 : index * -2.5, opacity: index > 3 ? 0 : 1 }}
      variants={{ out: (d) => ({ x: d * 640, rotate: d * 16, opacity: 0, transition: { duration: calm ? 0.01 : 0.34, ease: "easeIn" } }) }} exit="out" custom={dir}
      transition={{ type: "spring", stiffness: 300, damping: 30 }}
      drag={top ? "x" : false} dragSnapToOrigin dragElastic={0.55}
      onDragEnd={(_, i) => { if (i.offset.x > 130 || i.velocity.x > 700) onDecide(a, "approve"); else if (i.offset.x < -130 || i.velocity.x < -700) onDecide(a, "reject"); }}>
      <Face a={a} smtp={smtp} />
      {top && <><motion.span className="stamp yes" style={{ opacity: yes }}>Approve</motion.span><motion.span className="stamp no" style={{ opacity: no }}>Reject</motion.span></>}
    </motion.article>
  );
}

export default function Approvals() {
  const { calm, toast, refreshPending } = useApp();
  const { data: pend, error, reload, setData } = useApi("/actions?status=pending");
  const { data: failed, reload: reloadFailed } = useApi("/actions?status=failed");
  const { data: hist, reload: reloadHist } = useApi("/actions?status=all");
  const { data: runs, reload: reloadRuns } = useApi("/agent/runs");
  const { data: integ } = useApi("/integrations");
  const [front, setFront] = useState(null), [dir, setDir] = useState(1), [busy, setBusy] = useState(false), [last, setLast] = useState(null);

  const items = useMemo(() => {
    const l = [...(pend || [])].reverse(), f = l.find((x) => x.id === front);
    return f ? [f, ...l.filter((x) => x.id !== front)] : l;
  }, [pend, front]);
  const smtp = !!integ?.email.configured;
  const deckH = items[0]?.tool === "send_email" ? 470 : 300;   // emails need room for the letter; other proposals are short

  const refreshAll = () => { reload(); reloadFailed(); reloadHist(); reloadRuns(); refreshPending(); };
  const decide = async (a, verb) => {
    setDir(verb === "approve" ? 1 : -1); setFront(null);
    setData((l) => l.filter((x) => x.id !== a.id));
    try {
      const r = await post(`/actions/${a.id}/${verb}`);
      if (r.status === "failed") toast(`Could not complete: ${r.result?.error}`, "err");
      else if (verb === "reject") toast("Rejected. Nothing was changed.");
      else if (a.tool === "send_email") toast(r.result?.delivered ? `Email sent to ${a.preview?.to}.` : `Recorded on ${a.preview?.to}’s timeline, not delivered (${r.result?.detail}).`);
      else toast("Approved and applied.");
    } catch (e) { toast(e.message, "err"); }
    refreshAll();
  };
  const approveAll = async () => {
    try { const r = await post("/actions/approve-all"); toast(`Approved ${r.approved}${r.failed ? `, ${r.failed} failed` : ""}.`, r.failed ? "err" : "ok"); } catch (e) { toast(e.message, "err"); }
    refreshAll();
  };
  const autopilot = async () => {
    setBusy(true);
    try { const r = await post("/agent/autopilot"); setLast(r); toast(r.answer); } catch (e) { toast(e.message, "err"); }
    setBusy(false); refreshAll();
  };

  useEffect(() => {   // keyboard: → approve, ← reject
    const h = (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || e.metaKey || e.ctrlKey || !items[0]) return;
      if (e.key === "ArrowRight") decide(items[0], "approve"); else if (e.key === "ArrowLeft") decide(items[0], "reject");
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const done = (hist || []).filter((a) => a.status !== "pending").slice(0, 8);
  return (
    <>
      <Head title="Approvals" sub="Agents propose, you decide. Nothing changes in your CRM until you approve it.">
        <button className="btn" onClick={autopilot} disabled={busy}>{busy ? <><Spinner /> Agent working…</> : <><Sparkles size={16} /> Run follow-up autopilot</>}</button>
        {items.length > 1 && <button className="btn ghost" onClick={approveAll}>Approve all {items.length}</button>}
      </Head>
      {error && !pend && <div className="err" role="alert">{error}</div>}
      {last && <div className="report"><b>Agent report</b><p>{last.answer}</p><Trace steps={last.steps.slice(0, 8)} /></div>}

      {pend && items.length === 0 ? <Empty title="You’re all caught up">Run the autopilot, or ask the Copilot to draft something, and its proposals will appear here as cards.</Empty> : pend && (
        <div className="approvals">
          <div>
            <div className="deck" style={{ height: deckH + Math.min(3, items.length - 1) * 20 }}>
              <AnimatePresence custom={dir}>
                {items.slice(0, 4).map((a, i) => <DeckCard key={a.id} a={a} index={i} dir={dir} calm={calm} smtp={smtp} h={deckH} onDecide={decide} />)}
              </AnimatePresence>
            </div>
            <div className="deck-actions">
              <button className="btn ghost danger" onClick={() => decide(items[0], "reject")}><X size={17} /> Reject</button>
              <span className="fine">Drag the card, or use ← and → keys</span>
              <button className="btn" onClick={() => decide(items[0], "approve")}><Check size={17} /> Approve</button>
            </div>
          </div>
          <aside aria-label="Everything waiting" className="queue">
            <h2>Waiting ({items.length})</h2>
            {items.map((a, i) => { const Icon = ICON[a.tool] || Sparkles; return (
              <button key={a.id} className={"q-row" + (i === 0 ? " on" : "")} onClick={() => setFront(a.id)}><Icon size={15} aria-hidden="true" /><span>{a.summary}</span></button>); })}
          </aside>
        </div>
      )}

      {failed?.length > 0 && (
        <section className="needs"><h2>Needs attention</h2>
          {failed.map((a) => (
            <div key={a.id} className="needs-row"><div><b>{a.summary}</b><p className="err-text">{a.result?.error}</p></div>
              <div className="row"><button className="btn ghost" onClick={() => decide(a, "reject")}>Dismiss</button><button className="btn" onClick={() => decide(a, "approve")}><RotateCcw size={15} /> Retry</button></div></div>))}
        </section>
      )}

      <div className="duo">
        <section><h2>Recent decisions</h2>
          {done.length === 0 ? <p className="muted">Nothing decided yet.</p> : done.map((a) => <p key={a.id} className="line"><Pill tone={a.status === "approved" ? "ok" : a.status === "failed" ? "Hot" : "Cold"}>{a.status}</Pill><span>{a.summary}</span><small className="muted">{ago(a.decided || a.created)}</small></p>)}
        </section>
        <section><h2>Agent runs</h2>
          {(runs || []).slice(0, 8).map((r) => <p key={r.id} className="line"><Pill>{r.agent}</Pill><span>{r.prompt.slice(0, 54)}</span><small className="muted">{r.steps.length} tools · {r.mode}</small></p>)}
          {runs?.length === 0 && <p className="muted">No runs yet.</p>}
        </section>
      </div>
    </>
  );
}
