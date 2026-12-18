import { useMemo, useState } from "react";
import { Boxes, Download, PackagePlus, Plus, Trash2 } from "lucide-react";
import { del, patch, post, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { useAuth } from "../auth.jsx";
import { Tilt } from "../fx.jsx";
import { inr } from "../format.js";
import { Empty, Field, Head, Load, Modal, Pill } from "../ui.jsx";

const BLANK = { sku: "", name: "", category: "", description: "", price: "", cost: "", stock: "0", reorder_level: "10", track_stock: true, active: true };

function ProductModal({ product, categories, onClose, onSaved }) {
  const { toast } = useApp();
  const editing = !!product?.id;
  const [f, setF] = useState(() => (editing ? { ...product } : BLANK));
  const [delta, setDelta] = useState(""), [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const run = async (fn, msg) => { setBusy(true); try { await fn(); toast(msg); onSaved(); } catch (x) { toast(x.message, "err"); } setBusy(false); };
  const save = (e) => {
    e.preventDefault();
    const body = { sku: f.sku, name: f.name, category: f.category || "General", description: f.description, price: +f.price || 0, cost: +f.cost || 0, reorder_level: +f.reorder_level || 0, track_stock: f.track_stock, active: f.active };
    run(() => (editing ? patch(`/products/${product.id}`, body) : post("/products", { ...body, stock: +f.stock || 0 })), editing ? "Product updated." : "Product added.");
  };
  const input = (k, label, props) => <Field label={label}>{(id) => <input id={id} value={f[k]} onChange={set(k)} {...props} />}</Field>;
  return (
    <Modal open onClose={onClose} title={editing ? "Edit product" : "New product"}>
      <form onSubmit={save} className="stack">
        <div className="two">{input("sku", "SKU", { required: true, maxLength: 40 })}{input("name", "Name", { required: true, maxLength: 160 })}</div>
        <div className="two">
          <Field label="Category">{(id) => <><input id={id} list="cats" value={f.category} onChange={set("category")} maxLength={60} /><datalist id="cats">{categories.map((c) => <option key={c} value={c} />)}</datalist></>}</Field>
          {editing ? input("reorder_level", "Reorder level", { type: "number", min: 0 }) : input("stock", "Opening stock", { type: "number", min: 0 })}
        </div>
        <div className="two">{input("price", "Selling price (₹)", { type: "number", min: 0, step: "0.01", required: true })}{input("cost", "Unit cost (₹)", { type: "number", min: 0, step: "0.01", required: true })}</div>
        {!editing && input("reorder_level", "Reorder level", { type: "number", min: 0 })}
        <Field label="Description">{(id) => <textarea id={id} rows={2} value={f.description} onChange={set("description")} maxLength={4000} />}</Field>
        <label className="check"><input type="checkbox" checked={f.track_stock} onChange={set("track_stock")} /> Track stock (turn off for software and services)</label>
        <label className="check"><input type="checkbox" checked={f.active} onChange={set("active")} /> Active (can be added to new orders)</label>
        {editing && product.track_stock && (
          <div className="stock-adjust">
            <span><b>{product.stock}</b> in stock</span>
            <input type="number" placeholder="+20 or -3" aria-label="Stock change" value={delta} onChange={(e) => setDelta(e.target.value)} />
            <button type="button" className="btn ghost" disabled={busy || !+delta} onClick={() => run(() => post(`/products/${product.id}/stock`, { delta: +delta }), "Stock updated.")}><PackagePlus size={15} /> Adjust</button>
          </div>
        )}
        <div className="row end">
          {editing && <button type="button" className="btn danger ghost" style={{ marginRight: "auto" }} onClick={() => window.confirm(`Delete ${product.name}?`) && run(() => del(`/products/${product.id}`), "Product deleted.")}><Trash2 size={15} /> Delete</button>}
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy}>{editing ? "Save changes" : "Add product"}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Products() {
  const { user } = useAuth();
  const manage = user.role !== "sales";
  const { data, error, reload } = useApi("/products");
  const [q, setQ] = useState(""), [cat, setCat] = useState(""), [edit, setEdit] = useState(null);
  const categories = useMemo(() => [...new Set((data || []).map((p) => p.category))], [data]);
  const shown = (data || []).filter((p) => (!cat || p.category === cat) && `${p.name} ${p.sku}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <Head title="Products" sub="Your catalog, prices and stock. Confirming an order takes stock automatically.">
        <input className="search" placeholder="Search name or SKU" aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="narrow" aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}</select>
        {manage && <a className="btn ghost" href="/api/products/export.csv" download><Download size={15} /> Export</a>}
        {manage && <button className="btn" onClick={() => setEdit({})}><Plus size={16} /> New product</button>}
      </Head>
      <Load d={data} e={error}>
        {data?.length === 0 ? <Empty title="No products yet">{manage ? "Add your first product, or load sample data from the Dashboard." : "Ask your admin to add the catalog."}</Empty> : (
          <div className="cards">
            {shown.map((p, i) => (
              <Tilt key={p.id} className={"product" + (p.active ? "" : " off")} delay={Math.min(i, 12) * 0.035}
                {...(manage ? { role: "button", tabIndex: 0, onClick: () => setEdit(p), onKeyDown: (e) => e.key === "Enter" && setEdit(p) } : {})}>
                <div className="product-art" aria-hidden="true"><Boxes size={26} /></div>
                <small>{p.sku} · {p.category}</small>
                <h3>{p.name}</h3>
                <div className="product-price"><b>{inr(p.price)}</b>{p.margin_pct != null && <span>{p.margin_pct}% margin</span>}</div>
                <div className="product-foot">
                  {!p.active ? <Pill tone="Cold">Inactive</Pill> : !p.track_stock ? <Pill>No stock needed</Pill> : p.stock === 0 ? <Pill tone="Hot">Out of stock</Pill> : p.low ? <Pill tone="Warm">Low: {p.stock} left</Pill> : <Pill tone="ok">{p.stock} in stock</Pill>}
                  <span>{p.sold} sold</span>
                </div>
              </Tilt>
            ))}
          </div>
        )}
        {data?.length > 0 && shown.length === 0 && <p className="muted">No products match.</p>}
      </Load>
      {edit && <ProductModal key={edit.id || "new"} product={edit} categories={categories} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}
