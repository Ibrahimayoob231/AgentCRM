import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { del, patch, post, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { STAGES, inr, inrShort } from "../format.js";
import { Empty, Field, Head, Load, Modal } from "../ui.jsx";

// Card that leans towards the pointer, like a physical card on a desk. Off in calm mode.
function Card({ deal, calm, landed, onOpen, onDragStart }) {
  const ref = useRef();
  const move = (e) => {
    if (calm) return;
    const r = ref.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    ref.current.style.setProperty("--ry", x * 10 + "deg");
    ref.current.style.setProperty("--rx", -y * 10 + "deg");
  };
  const reset = () => { ref.current.style.setProperty("--ry", "0deg"); ref.current.style.setProperty("--rx", "0deg"); };
  const tone = ["Won", "Lost"].includes(deal.stage) ? "" : deal.days_silent == null || deal.days_silent >= 14 ? "cold" : deal.days_silent >= 7 ? "cooling" : "fresh";
  return (
    <div ref={ref} className={"deal " + tone + (landed ? " landed" : "")} draggable onDragStart={onDragStart} onPointerMove={move} onPointerLeave={reset}
      onClick={onOpen} onKeyDown={(e) => e.key === "Enter" && onOpen()} tabIndex={0} role="button" aria-label={`${deal.name}, ${inr(deal.value)}, ${deal.stage}. Press Enter to edit.`}>
      <b>{deal.name}</b>
      <small>{deal.contact}</small>
      <div className="deal-foot"><strong>{inr(deal.value)}</strong>{tone && <em>{deal.days_silent == null ? "never contacted" : deal.days_silent + "d quiet"}</em>}</div>
    </div>
  );
}

function Sparks({ at }) {
  return <div className="sparks" style={{ left: at.x, top: at.y }} aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ "--a": (i / 14) * 360 + "deg", "--d": 40 + (i % 3) * 22 + "px" }} />)}</div>;
}

function DealModal({ deal, onClose, onSaved }) {
  const { toast } = useApp();
  const { data: contacts } = useApi("/contacts?limit=500", { skip: !!deal?.id });
  const [f, setF] = useState({ name: "", value: "", stage: "Lead", contact_id: "" });
  useEffect(() => { if (deal) setF({ name: deal.name || "", value: deal.value ?? "", stage: deal.stage || "Lead", contact_id: deal.contact_id || "" }); }, [deal]);
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      if (deal.id) await patch(`/deals/${deal.id}`, { name: f.name, value: +f.value || 0, stage: f.stage });
      else await post("/deals", { name: f.name, value: +f.value || 0, stage: f.stage, contact_id: +f.contact_id });
      toast(deal.id ? "Deal updated." : "Deal added."); onSaved();
    } catch (x) { toast(x.message, "err"); }
    setBusy(false);
  };
  const remove = async () => {
    if (!window.confirm(`Delete “${deal.name}”? This cannot be undone.`)) return;
    try { await del(`/deals/${deal.id}`); toast("Deal deleted."); onSaved(); } catch (x) { toast(x.message, "err"); }
  };
  return (
    <Modal open={!!deal} onClose={onClose} title={deal?.id ? "Edit deal" : "New deal"}>
      <form onSubmit={save} className="stack">
        {!deal?.id && (
          <Field label="Contact">{(id) => (
            <select id={id} value={f.contact_id} onChange={(e) => setF({ ...f, contact_id: e.target.value })} required>
              <option value="">Choose a contact…</option>{contacts?.items.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` · ${c.company}` : ""}</option>)}
            </select>)}</Field>
        )}
        <Field label="Deal name">{(id) => <input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={200} />}</Field>
        <div className="two">
          <Field label="Value (₹)">{(id) => <input id={id} type="number" min="0" step="1" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />}</Field>
          <Field label="Stage">{(id) => <select id={id} value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}>{STAGES.map((s) => <option key={s}>{s}</option>)}</select>}</Field>
        </div>
        <div className="row end">
          {deal?.id && <button type="button" className="btn danger ghost" onClick={remove} style={{ marginRight: "auto" }}>Delete deal</button>}
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy}>{deal?.id ? "Save changes" : "Add deal"}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Pipeline() {
  const { calm, toast } = useApp();
  const { data: deals, error, reload, setData } = useApi("/deals");
  const [over, setOver] = useState(null), [landed, setLanded] = useState(null), [spark, setSpark] = useState(null), [edit, setEdit] = useState(null);

  const move = async (id, stage, at) => {
    const prev = deals.find((d) => d.id === id);
    if (!prev || prev.stage === stage) return;
    setData((all) => all.map((d) => (d.id === id ? { ...d, stage } : d)));   // optimistic: the card moves instantly
    setLanded(id); setTimeout(() => setLanded(null), 700);
    if (stage === "Won" && !calm && at) { setSpark(at); setTimeout(() => setSpark(null), 900); }
    try { await patch(`/deals/${id}/stage`, { stage }); }
    catch (e) { setData((all) => all.map((d) => (d.id === id ? prev : d))); toast("Could not move the deal: " + e.message, "err"); }
  };

  return (
    <>
      <Head title="Pipeline" sub="Drag a deal to another stage, or press Enter on a card to edit it. Coloured edges show how long a deal has been quiet.">
        <button className="btn" onClick={() => setEdit({})}><Plus size={16} /> New deal</button>
      </Head>
      <Load d={deals} e={error}>
        {deals?.length === 0 ? <Empty title="No deals yet">Add a deal, or load the sample data from the Dashboard.</Empty> : deals && (
          <div className={"board" + (calm ? " flat" : "")}>
            <div className="kanban">
              {STAGES.map((s) => {
                const col = deals.filter((x) => x.stage === s);
                return (
                  <section key={s} className={"col" + (over === s ? " over" : "")} aria-label={`${s} stage`}
                    onDragOver={(e) => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver(null)}
                    onDrop={(e) => { e.preventDefault(); setOver(null); const r = e.currentTarget.getBoundingClientRect(); move(+e.dataTransfer.getData("id"), s, { x: e.clientX - r.left, y: e.clientY - r.top }); }}>
                    <h2><span>{s}</span><small>{col.length} · {inrShort(col.reduce((a, b) => a + b.value, 0))}</small></h2>
                    {col.map((x) => <Card key={x.id} deal={x} calm={calm} landed={landed === x.id} onOpen={() => setEdit(x)} onDragStart={(e) => e.dataTransfer.setData("id", x.id)} />)}
                    {spark && s === "Won" && <Sparks at={spark} />}
                  </section>
                );
              })}
            </div>
          </div>
        )}
      </Load>
      <DealModal deal={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />
    </>
  );
}
