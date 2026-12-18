import { useState } from "react";
import { Plus, Printer, Trash2, X } from "lucide-react";
import { del, patch, post, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { useAuth } from "../auth.jsx";
import { dateShort, inr } from "../format.js";
import { Drawer, Empty, Head, Load, Modal, Pill, Spinner } from "../ui.jsx";

export const ORDER_TONE = { Draft: "Cold", Confirmed: "Warm", Shipped: "Warm", Delivered: "ok", Cancelled: "Hot" };
const ACTION = { Confirmed: "Confirm order", Shipped: "Mark shipped", Delivered: "Mark delivered", Cancelled: "Cancel order" };
const lineTotal = (l, price) => l.qty * price * (1 - l.discount / 100);

function NewOrder({ onClose, onSaved }) {
  const { toast } = useApp();
  const { user } = useAuth();
  const rep = user.role === "sales";
  const { data: contacts } = useApi("/contacts?limit=500");
  const { data: products } = useApi("/products");
  const [contact, setContact] = useState(""), [busy, setBusy] = useState(false);
  const [lines, setLines] = useState([{ product_id: "", qty: 1, unit_price: "", discount: 0 }]);
  const byId = Object.fromEntries((products || []).map((p) => [p.id, p]));
  const set = (i, k, v) => setLines(lines.map((l, n) => (n === i ? { ...l, [k]: v, ...(k === "product_id" ? { unit_price: byId[v]?.price ?? "" } : {}) } : l)));
  const total = lines.reduce((a, l) => a + (l.product_id ? lineTotal({ qty: +l.qty || 0, discount: +l.discount || 0 }, +l.unit_price || 0) : 0), 0);
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const items = lines.map((l) => ({ product_id: +l.product_id, qty: +l.qty, discount: +l.discount || 0, ...(rep || l.unit_price === "" ? {} : { unit_price: +l.unit_price }) }));
      const r = await post("/orders", { contact_id: +contact, items });
      toast(`${r.number} saved as a draft.`); onSaved(r.id);
    } catch (x) { toast(x.message, "err"); }
    setBusy(false);
  };
  return (
    <Modal open wide onClose={onClose} title="New order">
      <form onSubmit={save} className="stack">
        <select aria-label="Customer" value={contact} onChange={(e) => setContact(e.target.value)} required>
          <option value="">Choose a customer contact…</option>{contacts?.items.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` · ${c.company}` : ""}</option>)}
        </select>
        <div className="line-head"><span>Product</span><span>Qty</span><span>Price ₹</span><span>Disc %</span><span /></div>
        {lines.map((l, i) => (
          <div className="line-edit" key={i}>
            <select aria-label={`Product ${i + 1}`} value={l.product_id} onChange={(e) => set(i, "product_id", e.target.value)} required>
              <option value="">Product…</option>{(products || []).filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}{p.track_stock ? ` (${p.stock} left)` : ""}</option>)}
            </select>
            <input type="number" min="1" max="100000" aria-label="Quantity" value={l.qty} onChange={(e) => set(i, "qty", e.target.value)} required />
            <input type="number" min="0" step="0.01" aria-label="Unit price" value={l.unit_price} onChange={(e) => set(i, "unit_price", e.target.value)} disabled={rep} />
            <input type="number" min="0" max={rep ? 25 : 100} aria-label="Discount percent" value={l.discount} onChange={(e) => set(i, "discount", e.target.value)} />
            <button type="button" className="icon-btn" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, n) => n !== i))}><X size={16} /></button>
          </div>
        ))}
        <button type="button" className="btn ghost" onClick={() => setLines([...lines, { product_id: "", qty: 1, unit_price: "", discount: 0 }])}><Plus size={15} /> Add line</button>
        <div className="order-total">Total <b>{inr(total)}</b></div>
        <div className="row end"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>Save draft</button></div>
      </form>
    </Modal>
  );
}

function OrderDetail({ id, onClose, onChanged }) {
  const { toast } = useApp();
  const { user } = useAuth();
  const { data: o, error, reload } = useApi(`/orders/${id}`);
  const [busy, setBusy] = useState(false);
  const act = async (fn, msg, close) => { setBusy(true); try { await fn(); toast(msg); onChanged(); close ? onClose() : await reload(); } catch (x) { toast(x.message, "err"); } setBusy(false); };
  if (!o) return error ? <div className="err">{error}</div> : <p className="muted"><Spinner /> Loading…</p>;
  return (
    <div className="invoice">
      <div className="drawer-head"><div><h2>{o.number}</h2><p className="muted">{user.company}</p></div><button className="btn ghost no-print" onClick={onClose}>Close</button></div>
      <p><Pill tone={ORDER_TONE[o.status]}>{o.status}</Pill> {new Date(o.order_date).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</p>
      <h3>Customer</h3><p>{o.contact}{o.company ? <><br />{o.company}</> : null}</p>
      <h3>Items</h3>
      <table><thead><tr><th>Product</th><th>Qty</th><th>Price</th><th>Disc</th><th>Total</th></tr></thead>
        <tbody>{o.items.map((i, n) => <tr key={n}><td>{i.name}<small>{i.sku}</small></td><td>{i.qty}</td><td>{inr(i.unit_price)}</td><td>{i.discount}%</td><td>{inr(i.total)}</td></tr>)}</tbody></table>
      <div className="order-total">Total <b>{inr(o.total)}</b></div>
      <div className="row no-print">
        {o.next.map((s) => <button key={s} disabled={busy} className={"btn" + (s === "Cancelled" ? " ghost danger" : "")} onClick={() => (s !== "Cancelled" || window.confirm(`Cancel ${o.number}?`)) && act(() => patch(`/orders/${o.id}/status`, { status: s }), `${o.number} is now ${s.toLowerCase()}.`)}>{ACTION[s]}</button>)}
        <button className="btn ghost" onClick={() => window.print()}><Printer size={15} /> Print</button>
        {o.status === "Draft" && <button className="btn ghost danger" disabled={busy} onClick={() => window.confirm(`Delete draft ${o.number}?`) && act(() => del(`/orders/${o.id}`), "Draft deleted.", true)}><Trash2 size={15} /> Delete draft</button>}
      </div>
    </div>
  );
}

export default function Orders() {
  const [status, setStatus] = useState(""), [adding, setAdding] = useState(false), [open, setOpen] = useState(null);
  const { data, error, reload } = useApi(`/orders?limit=200${status ? "&status=" + status : ""}`);
  return (
    <>
      <Head title="Orders" sub="Draft, confirm, ship and deliver. Revenue in reports counts confirmed, shipped and delivered orders.">
        <select className="narrow" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{Object.keys(ORDER_TONE).map((s) => <option key={s}>{s}</option>)}</select>
        <button className="btn" onClick={() => setAdding(true)}><Plus size={16} /> New order</button>
      </Head>
      <Load d={data} e={error}>
        {data?.total === 0 ? <Empty title="No orders here">Create an order for a contact to see it here.</Empty> : data && (
          <>
            {data.total > data.items.length && <p className="muted">Showing the latest {data.items.length} of {data.total} orders.</p>}
            <div className="table-wrap"><table>
              <thead><tr><th>Order</th><th>Customer</th><th>Date</th><th>Sales rep</th><th>Total</th><th>Status</th></tr></thead>
              <tbody>{data.items.map((o) => (
                <tr key={o.id} className="click" tabIndex={0} onClick={() => setOpen(o.id)} onKeyDown={(e) => e.key === "Enter" && setOpen(o.id)}>
                  <td><b>{o.number}</b></td><td>{o.contact}<small>{o.company}</small></td><td>{dateShort(o.order_date)}</td><td>{o.rep}</td><td><b>{inr(o.total)}</b></td><td><Pill tone={ORDER_TONE[o.status]}>{o.status}</Pill></td>
                </tr>))}
              </tbody>
            </table></div>
          </>
        )}
      </Load>
      {adding && <NewOrder onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); reload(); setOpen(id); }} />}
      <Drawer open={!!open} onClose={() => setOpen(null)} label="Order detail">{open && <OrderDetail key={open} id={open} onClose={() => setOpen(null)} onChanged={reload} />}</Drawer>
    </>
  );
}
