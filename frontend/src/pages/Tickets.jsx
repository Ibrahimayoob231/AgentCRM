import { useState } from "react";
import { motion } from "framer-motion";
import { Plus } from "lucide-react";
import { patch, post, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { ago } from "../format.js";
import { Empty, Field, Head, Load, Modal, Pill } from "../ui.jsx";

const STATUSES = ["Open", "In progress", "Resolved"];
const PRIORITIES = ["Low", "Medium", "High", "Urgent"];
const TONE = { Low: "Cold", Medium: "ok", High: "Warm", Urgent: "Hot" };

function NewTicket({ onClose, onSaved }) {
  const { toast } = useApp();
  const { data: contacts } = useApi("/contacts?limit=500");
  const { data: products } = useApi("/products");
  const [f, setF] = useState({ contact_id: "", product_id: "", subject: "", description: "", priority: "Medium" });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const r = await post("/tickets", { ...f, contact_id: +f.contact_id, product_id: f.product_id ? +f.product_id : null }); toast(`${r.number} opened.`); onSaved(); } catch (x) { toast(x.message, "err"); }
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} title="New support ticket">
      <form onSubmit={save} className="stack">
        <Field label="Customer">{(id) => <select id={id} value={f.contact_id} onChange={set("contact_id")} required><option value="">Choose…</option>{contacts?.items.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` · ${c.company}` : ""}</option>)}</select>}</Field>
        <div className="two">
          <Field label="Product">{(id) => <select id={id} value={f.product_id} onChange={set("product_id")}><option value="">Not about a product</option>{products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</Field>
          <Field label="Priority">{(id) => <select id={id} value={f.priority} onChange={set("priority")}>{PRIORITIES.map((p) => <option key={p}>{p}</option>)}</select>}</Field>
        </div>
        <Field label="Subject">{(id) => <input id={id} value={f.subject} onChange={set("subject")} required maxLength={200} />}</Field>
        <Field label="Details">{(id) => <textarea id={id} rows={3} value={f.description} onChange={set("description")} maxLength={4000} />}</Field>
        <div className="row end"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>Open ticket</button></div>
      </form>
    </Modal>
  );
}

export default function Tickets() {
  const { toast, calm } = useApp();
  const { data, error, reload } = useApi("/tickets");
  const [adding, setAdding] = useState(false);
  const update = async (t, body) => { try { await patch(`/tickets/${t.id}`, body); await reload(); } catch (e) { toast(e.message, "err"); } };
  return (
    <>
      <Head title="Support" sub="Customer problems with your products, from open to resolved.">
        <button className="btn" onClick={() => setAdding(true)}><Plus size={16} /> New ticket</button>
      </Head>
      <Load d={data} e={error}>
        {data?.length === 0 ? <Empty title="No tickets">When a customer reports a problem, log it here.</Empty> : data && (
          <div className="lanes">
            {STATUSES.map((s) => {
              const list = data.filter((t) => t.status === s);
              return (
                <section key={s} className="panel lane" aria-label={s}>
                  <h2>{s} <small>{list.length}</small></h2>
                  {list.slice(0, 40).map((t) => (
                    <motion.article layout={!calm} key={t.id} className={"ticket " + t.priority} initial={calm ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
                      <div className="row between"><small>{t.number} · {ago(t.created)}</small><Pill tone={TONE[t.priority]}>{t.priority}</Pill></div>
                      <b>{t.subject}</b>
                      <small>{t.contact}{t.product ? ` · ${t.product}` : ""}</small>
                      {t.description && <p>{t.description}</p>}
                      <select aria-label={`Status of ${t.number}`} value={t.status} onChange={(e) => update(t, { status: e.target.value })}>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select>
                    </motion.article>
                  ))}
                </section>
              );
            })}
          </div>
        )}
      </Load>
      {adding && <NewTicket onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </>
  );
}
