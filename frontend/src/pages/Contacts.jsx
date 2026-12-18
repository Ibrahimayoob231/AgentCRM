import { Suspense, lazy, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Download, Orbit, Plus, Table2, Trash2, Upload } from "lucide-react";
import { del, patch, post, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { ago, inr } from "../format.js";
import { useAuth } from "../auth.jsx";
import { Drawer, Empty, Field, Head, Load, Modal, Pill, ScoreBreakdown, ScoreRing, Spinner } from "../ui.jsx";

const Galaxy = lazy(() => import("../three/Galaxy.jsx"));
const SOURCES = ["Inbound", "Referral", "Event", "Outbound"];

function NewContact({ open, onClose, onSaved }) {
  const { toast } = useApp();
  const blank = { name: "", email: "", title: "", company: "", region: "", source: "Inbound", phone: "" };
  const [f, setF] = useState(blank), [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { await post("/contacts", f); toast("Contact added."); setF(blank); onSaved(); } catch (x) { toast(x.message, "err"); }
    setBusy(false);
  };
  return (
    <Modal open={open} onClose={onClose} title="New contact">
      <form onSubmit={submit} className="stack">
        <div className="two">
          <Field label="Name">{(id) => <input id={id} value={f.name} onChange={set("name")} required />}</Field>
          <Field label="Email">{(id) => <input id={id} type="email" value={f.email} onChange={set("email")} required />}</Field>
        </div>
        <div className="two">
          <Field label="Job title">{(id) => <input id={id} value={f.title} onChange={set("title")} />}</Field>
          <Field label="Company" hint="Created if it doesn’t exist yet.">{(id) => <input id={id} value={f.company} onChange={set("company")} />}</Field>
        </div>
        <div className="two">
          <Field label="Phone">{(id) => <input id={id} value={f.phone} onChange={set("phone")} />}</Field>
          <Field label="Customer region">{(id) => <select id={id} value={f.region} onChange={set("region")}>{["", "South", "North", "West", "East"].map((s) => <option key={s} value={s}>{s || "Not set"}</option>)}</select>}</Field>
          <Field label="Source">{(id) => <select id={id} value={f.source} onChange={set("source")}>{SOURCES.map((s) => <option key={s}>{s}</option>)}</select>}</Field>
        </div>
        <div className="row end"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>Add contact</button></div>
      </form>
    </Modal>
  );
}

function ImportModal({ open, onClose, onDone }) {
  const { toast } = useApp();
  const [res, setRes] = useState(null), [busy, setBusy] = useState(false), file = useRef();
  const run = async (e) => {
    e.preventDefault(); const f = file.current.files[0]; if (!f) return;
    setBusy(true);
    try { setRes(await post("/contacts/import", { csv_text: await f.text() })); onDone(); } catch (x) { toast(x.message, "err"); }
    setBusy(false);
  };
  return (
    <Modal open={open} onClose={() => { setRes(null); onClose(); }} title="Import contacts from CSV">
      {!res ? (
        <form onSubmit={run} className="stack">
          <p className="muted">The first row must be a header with <code>name</code> and <code>email</code>. Optional columns: <code>title</code>, <code>company</code>, <code>source</code>, <code>phone</code>. Contacts whose email already exists are skipped.</p>
          <input ref={file} type="file" accept=".csv,text/csv" required aria-label="CSV file" />
          <div className="row end"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? <><Spinner /> Importing…</> : "Import"}</button></div>
        </form>
      ) : (
        <div className="stack">
          <p><b>{res.created}</b> added · <b>{res.duplicates}</b> already existed · <b>{res.invalid.length}</b> rows skipped</p>
          {res.invalid.length > 0 && <ul className="plain">{res.invalid.map((r) => <li key={r.row}>Row {r.row}: {r.reason}</li>)}</ul>}
          <div className="row end"><button className="btn" onClick={() => { setRes(null); onClose(); }}>Done</button></div>
        </div>
      )}
    </Modal>
  );
}

function Detail({ id, onClose, onChanged }) {
  const { toast } = useApp();
  const { user } = useAuth();
  const { data: members } = useApi("/team/members");
  const { data: c, reload } = useApi(`/contacts/${id}`);
  const [note, setNote] = useState(""), [task, setTask] = useState(""), [deal, setDeal] = useState({ name: "", value: "" });
  const act = async (fn, msg) => { try { await fn(); toast(msg); reload(); onChanged(); } catch (x) { toast(x.message, "err"); } };
  if (!c) return <p className="muted"><Spinner /> Loading…</p>;
  const k = c.contact;
  return (
    <>
      <div className="drawer-head">
        <div><h2>{k.name}</h2><p className="muted">{k.title || "No title"}{k.company ? ` · ${k.company}` : ""}<br />{k.email}{k.phone ? ` · ${k.phone}` : ""}</p></div>
        <button className="btn ghost" onClick={onClose}>Close</button>
      </div>
      <section className="score-box"><ScoreRing score={c.score.score} band={c.score.band} /><div><h3>Lead score <Pill tone={c.score.band}>{c.score.band}</Pill></h3><ScoreBreakdown reasons={c.score.reasons} /></div></section>

      {user.role !== "sales" && members && (
        <label className="field owner"><span>Owner</span>
          <select value={k.owner_id ?? ""} onChange={(e) => e.target.value && act(() => patch(`/contacts/${k.id}`, { owner_id: +e.target.value }), "Owner changed.")}>
            {!members.some((m) => m.id === k.owner_id) && <option value={k.owner_id ?? ""}>Not an active user</option>}
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      )}

      {c.orders.length > 0 && <><h3>Orders</h3>{c.orders.map((o) => <p key={o.id} className="line"><span>{o.number}</span><b>{inr(o.total)}</b><Pill>{o.status}</Pill></p>)}</>}
      {c.tickets.length > 0 && <><h3>Support tickets</h3>{c.tickets.map((t) => <p key={t.id} className="line"><span>{t.number} {t.subject}</span><Pill>{t.status}</Pill></p>)}</>}

      <h3>Deals</h3>
      {c.deals.map((d) => <p key={d.id} className="line"><span>{d.name}</span><b>{inr(d.value)}</b><Pill>{d.stage}</Pill></p>)}
      <form className="inline" onSubmit={(e) => { e.preventDefault(); act(() => post("/deals", { contact_id: k.id, name: deal.name, value: +deal.value || 0 }).then(() => setDeal({ name: "", value: "" })), "Deal added."); }}>
        <input placeholder="New deal name" aria-label="New deal name" value={deal.name} onChange={(e) => setDeal({ ...deal, name: e.target.value })} required />
        <input placeholder="₹ value" aria-label="Deal value" type="number" min="0" value={deal.value} onChange={(e) => setDeal({ ...deal, value: e.target.value })} style={{ maxWidth: 110 }} />
        <button className="btn ghost">Add</button>
      </form>

      <h3>Tasks</h3>
      {c.tasks.map((t) => (
        <label key={t.id} className="task"><input type="checkbox" checked={t.done} onChange={() => act(() => patch(`/tasks/${t.id}`, { done: !t.done }), t.done ? "Task reopened." : "Task done.")} />
          <span><b style={t.done ? { textDecoration: "line-through", opacity: 0.55 } : null}>{t.title}</b><small>{t.due ? "due " + new Date(t.due).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : ""}{t.by_agent ? " · by agent" : ""}</small></span></label>
      ))}
      <form className="inline" onSubmit={(e) => { e.preventDefault(); act(() => post("/tasks", { contact_id: k.id, title: task, due_in_days: 2 }).then(() => setTask("")), "Task added."); }}>
        <input placeholder="Add a follow-up task" aria-label="New task" value={task} onChange={(e) => setTask(e.target.value)} required /><button className="btn ghost">Add</button>
      </form>

      <h3>Timeline</h3>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); act(() => post(`/contacts/${k.id}/activities`, { type: "note", note }).then(() => setNote("")), "Note added."); }}>
        <input placeholder="Log a note" aria-label="New note" value={note} onChange={(e) => setNote(e.target.value)} required /><button className="btn ghost">Log</button>
      </form>
      {c.activities.map((a) => <p key={a.id} className="line"><Pill>{a.type}</Pill><span>{a.note}</span><small className="muted">{ago(a.created)}</small></p>)}

      {c.emails.length > 0 && <><h3>Emails</h3>{c.emails.map((m, i) => <p key={i} className="line"><span>{m.subject}</span><Pill tone={m.status === "sent" ? "ok" : m.status === "failed" ? "Hot" : "Cold"}>{m.status === "logged" ? "recorded, not sent" : m.status}</Pill></p>)}</>}

      <button className="btn danger ghost del" onClick={async () => { if (window.confirm(`Delete ${k.name} and all their deals, tasks and history?`)) act(async () => { await del(`/contacts/${k.id}`); onClose(); }, "Contact deleted."); }}><Trash2 size={15} /> Delete contact</button>
    </>
  );
}

export default function Contacts() {
  const { id } = useParams(), nav = useNavigate();
  const { calm } = useApp();
  const [q, setQ] = useState(""), [view, setView] = useState("table"), [adding, setAdding] = useState(false), [importing, setImporting] = useState(false);
  const { data, error, reload } = useApi("/contacts?limit=500&sort=name");
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.items || []).filter((r) => !s || [r.name, r.company, r.email, r.title].some((v) => (v || "").toLowerCase().includes(s)));
  }, [data, q]);
  const match = useMemo(() => (q.trim() ? new Set(rows.map((r) => r.id)) : null), [rows, q]);

  return (
    <>
      <Head title="Contacts" sub="Every contact carries an explainable lead score. Switch to the galaxy to see who clusters around which company.">
        <div className="seg" role="group" aria-label="View">
          <button className={view === "table" ? "on" : ""} aria-pressed={view === "table"} onClick={() => setView("table")}><Table2 size={15} /> Table</button>
          <button className={view === "galaxy" ? "on" : ""} aria-pressed={view === "galaxy"} onClick={() => setView("galaxy")}><Orbit size={15} /> Galaxy</button>
        </div>
        <input className="search" placeholder="Search name, company or email" aria-label="Search contacts" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn ghost" onClick={() => setImporting(true)}><Upload size={15} /> Import</button>
        <a className="btn ghost" href="/api/contacts/export.csv" download><Download size={15} /> Export</a>
        <button className="btn" onClick={() => setAdding(true)}><Plus size={16} /> New contact</button>
      </Head>
      <Load d={data} e={error}>
        {data && data.total === 0 ? <Empty title="No contacts yet">Add one, import a CSV, or load the sample data from the Dashboard.</Empty> : data && (
          <>
            {data.total > 500 && <p className="muted">Showing the first 500 of {data.total} contacts.</p>}
            {view === "galaxy" ? (
              <div className="galaxy-wrap">
                <Suspense fallback={<div className="scene-fallback galaxy"><Spinner /> Building the galaxy…</div>}>
                  <Galaxy contacts={data.items} match={match} calm={calm} onSelect={(cid) => nav(`/contacts/${cid}`)} />
                </Suspense>
                <ul className="legend" aria-label="How to read the galaxy"><li><i style={{ background: "#E8543A" }} />Hot</li><li><i style={{ background: "#E9B949" }} />Warm</li><li><i style={{ background: "#5FA8A0" }} />Cold</li><li className="muted">Node size = score · Diamonds = companies · Drag to rotate, scroll to zoom</li></ul>
              </div>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Name</th><th>Company</th><th>Title</th><th>Source</th><th>Score</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="click" tabIndex={0} onClick={() => nav(`/contacts/${r.id}`)} onKeyDown={(e) => e.key === "Enter" && nav(`/contacts/${r.id}`)}>
                        <td><b>{r.name}</b><small>{r.email}</small></td><td>{r.company}</td><td>{r.title}</td><td>{r.source}</td>
                        <td><span className="meter" aria-hidden="true"><i style={{ width: r.score + "%" }} className={r.band} /></span> <b>{r.score}</b></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length === 0 && <p className="muted pad">No contacts match “{q}”.</p>}
              </div>
            )}
          </>
        )}
      </Load>
      <Drawer open={!!id} onClose={() => nav("/contacts")} label="Contact detail">{id && <Detail key={id} id={id} onClose={() => nav("/contacts")} onChanged={reload} />}</Drawer>
      <NewContact open={adding} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />
      <ImportModal open={importing} onClose={() => setImporting(false)} onDone={reload} />
    </>
  );
}
