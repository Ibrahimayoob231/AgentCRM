import { Suspense, lazy, useMemo, useState } from "react";
import { Download, Printer, RotateCcw } from "lucide-react";
import { useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { Bars, Donut, Funnel, Gauge, LineChart, Panel, SERIES } from "../charts.jsx";
import { Kpi } from "../fx.jsx";
import { inr, inrShort } from "../format.js";
import { Head, Load, Pill, Spinner, downloadCsv } from "../ui.jsx";

const Cube3D = lazy(() => import("../three/Cube3D.jsx"));
const TABS = ["Executive", "Sales", "Products and stock", "Team and support"];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const back = (days) => { const d = new Date(); d.setDate(d.getDate() - days + 1); return iso(d); };
const RANGES = [["30", "Last 30 days"], ["90", "Last 90 days"], ["365", "Last 12 months"], ["custom", "Custom range"]];

const toBars = (rows) => rows.map((r) => ({ key: r.id, label: r.label, value: r.revenue, margin: r.margin, units: r.units, orders: r.orders }));
const detail = (r) => `${r.label}\nRevenue ${inr(r.value)}\nMargin ${inr(r.margin)}\nOrders ${r.orders} · Units ${r.units}`;
const table = (name, rows) => ({ head: [name, "Revenue", "Margin", "Orders", "Units"], rows: rows.map((r) => [r.label, inr(r.revenue), inr(r.margin), r.orders, r.units]) });

export default function Reports() {
  const { calm, dark } = useApp();
  const [tab, setTab] = useState(TABS[0]);
  const [range, setRange] = useState("365"), [custom, setCustom] = useState({ start: back(90), end: iso(new Date()) });
  const [f, setF] = useState({ category: "", region: "", owner: "" });
  const query = useMemo(() => {
    const q = new URLSearchParams();
    if (range === "custom") { if (custom.start) q.set("start", custom.start); if (custom.end) q.set("end", custom.end); }
    else if (range !== "365") q.set("start", back(+range));
    Object.entries(f).forEach(([k, v]) => v !== "" && q.set(k, v));
    return "/reports?" + q;
  }, [range, custom, f]);
  const { data: d, error } = useApi(query);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const filtered = Object.values(f).some((v) => v !== "");
  // colour follows the category, not its rank, so filtering never repaints the others
  const colors = useMemo(() => Object.fromEntries((d?.options.categories || []).map((c, i) => [c, SERIES[i % 8]])), [d?.options.categories?.join()]);
  const cubeColors = useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    return Object.fromEntries(Object.entries(colors).map(([c, v]) => [c, css.getPropertyValue(v.slice(4, -1)).trim() || "#257de0"]));
  }, [colors, dark]);

  const trend = useMemo(() => (d?.trend || []), [d]);
  const outlook = useMemo(() => {
    if (!d) return [];
    const h = d.history.map((x) => ({ label: x.label, actual: x.value }));
    if (d.forecast.length && h.length) h[h.length - 1].forecast = h[h.length - 1].actual;
    return [...h, ...d.forecast.map((x) => ({ label: x.label, forecast: x.value }))];
  }, [d]);

  const exportCsv = () => downloadCsv("sales-report.csv", [
    ["Section", "Name", "Revenue", "Margin", "Orders", "Units"],
    ...d.trend.map((r) => ["Trend", r.label, r.revenue, r.margin, "", ""]),
    ...[["Category", d.by_category], ["Region", d.by_region], ["Sales rep", d.by_rep], ["Product", d.top_products], ["Customer", d.top_customers]]
      .flatMap(([n, rows]) => rows.map((r) => [n, r.label, r.revenue, r.margin, r.orders, r.units])),
  ]);

  const k = d?.kpis;
  return (
    <div className="report-page">
      <Head title="Reports" sub="Click any bar or slice to filter the whole page. Every chart can also be read as a table.">
        <button className="btn ghost" onClick={exportCsv} disabled={!d}><Download size={15} /> CSV</button>
        <button className="btn ghost" onClick={() => window.print()}><Printer size={15} /> Print or save PDF</button>
      </Head>

      <div className="filters panel" role="group" aria-label="Report filters">
        <select aria-label="Date range" value={range} onChange={(e) => setRange(e.target.value)}>{RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        {range === "custom" && (<>
          <input type="date" aria-label="From date" value={custom.start} max={custom.end} onChange={(e) => setCustom({ ...custom, start: e.target.value })} />
          <input type="date" aria-label="To date" value={custom.end} min={custom.start} max={iso(new Date())} onChange={(e) => setCustom({ ...custom, end: e.target.value })} />
        </>)}
        <select aria-label="Category" value={f.category} onChange={(e) => set("category")(e.target.value)}><option value="">All categories</option>{d?.options.categories.map((c) => <option key={c}>{c}</option>)}</select>
        <select aria-label="Region" value={f.region} onChange={(e) => set("region")(e.target.value)}><option value="">All regions</option>{d?.options.regions.map((c) => <option key={c}>{c}</option>)}</select>
        <select aria-label="Sales rep" value={f.owner} onChange={(e) => set("owner")(e.target.value === "" ? "" : +e.target.value)}><option value="">All sales reps</option>{d?.options.reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        {filtered && <button className="btn ghost" onClick={() => setF({ category: "", region: "", owner: "" })}><RotateCcw size={14} /> Clear filters</button>}
      </div>

      <div className="seg tabs" role="tablist">{TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</div>
      {error && <div className="err" role="alert">{error}</div>}
      <Load d={d} e={error}>
        {d && (
          <div key={tab} className="report-grid">
            {tab === "Executive" && (<>
              <div className="kpis wide">
                <Kpi label="Revenue" value={k.revenue} format={inrShort} delta={k.delta.revenue} />
                <Kpi label="Gross margin" value={k.margin} format={inrShort} delta={k.delta.margin} delay={0.06} />
                <Kpi label="Orders" value={k.orders} delta={k.delta.orders} delay={0.12} />
                <Kpi label="Average order" value={k.aov} format={inrShort} delta={k.delta.aov} delay={0.18} />
                <Kpi label="Margin rate" value={k.margin_pct} format={(v) => v.toFixed(1) + "%"} note={`${k.customers} buying customers`} delay={0.24} />
              </div>
              <Panel className="span2" title="Revenue and gross margin" sub={`Per ${d.period.grain}`} delay={0.1}
                table={{ head: ["Period", "Revenue", "Margin"], rows: trend.map((r) => [r.label, inr(r.revenue), inr(r.margin)]) }}>
                <LineChart data={trend} series={[{ key: "revenue", name: "Revenue", color: "var(--s1)", area: true }, { key: "margin", name: "Gross margin", color: "var(--s2)" }]} />
              </Panel>
              <Panel title="This month's target" sub="All sales, ignores filters" delay={0.16}>
                {d.target.pct == null ? <p className="muted">No monthly target set. An admin can add one in Settings.</p> : <><Gauge pct={d.target.pct} label="of target" /><p className="center">{inr(d.target.achieved)} of {inr(d.target.monthly)}</p></>}
              </Panel>
              <Panel title="Revenue by category" delay={0.2} table={table("Category", d.by_category)}>
                <Donut rows={toBars(d.by_category)} colorOf={(c) => colors[c]} selected={f.category} onPick={set("category")} />
              </Panel>
              <Panel className="span2" title="Monthly revenue and 3-month forecast" sub="Straight-line trend over complete months: a guide, not a promise" delay={0.24}
                table={{ head: ["Month", "Actual", "Forecast"], rows: outlook.map((r) => [r.label, r.actual == null ? "" : inr(r.actual), r.forecast == null ? "" : inr(r.forecast)]) }}>
                <LineChart data={outlook} series={[{ key: "actual", name: "Actual", color: "var(--s1)", area: true }, { key: "forecast", name: "Forecast", color: "var(--s7)", dashed: true }]} />
              </Panel>
            </>)}

            {tab === "Sales" && (<>
              <div className="kpis wide">
                <Kpi label="Open pipeline" value={k.open_pipeline} format={inrShort} note="Current, not date filtered" />
                <Kpi label="Weighted forecast" value={k.weighted_forecast} format={inrShort} note="Value × stage probability" delay={0.06} />
                <Kpi label="Win rate" value={k.win_rate} format={(v) => Math.round(v) + "%"} note="Deals closed in this period" delay={0.12} />
                <Kpi label="Buying customers" value={k.customers} delta={k.delta.customers} delay={0.18} />
              </div>
              <Panel title="Pipeline funnel" sub="Open deals by stage" table={{ head: ["Stage", "Deals", "Value"], rows: d.funnel.map((r) => [r.stage, r.count, inr(r.value)]) }}><Funnel rows={d.funnel} /></Panel>
              <Panel title="Revenue by region" delay={0.08} table={table("Region", d.by_region)}><Bars rows={toBars(d.by_region)} selected={f.region} onPick={set("region")} detail={detail} /></Panel>
              <Panel title="Revenue by lead source" delay={0.14} table={table("Source", d.by_source)}><Bars rows={toBars(d.by_source)} detail={detail} color="var(--s3)" /></Panel>
              <Panel className="span2" title="Top customers" delay={0.2} table={table("Customer", d.top_customers)}><Bars rows={toBars(d.top_customers)} detail={detail} /></Panel>
              <Panel title="Revenue by industry" delay={0.24} table={table("Industry", d.by_industry)}><Bars rows={toBars(d.by_industry)} detail={detail} color="var(--s7)" /></Panel>
            </>)}

            {tab === "Products and stock" && (<>
              <Panel className="span2 tall" title="3D sales cube" sub="Category by month. Drag to rotate, point at a bar for its value."
                table={{ head: ["Category", ...d.cube.months], rows: d.cube.categories.map((c, i) => [c, ...d.cube.values[i].map(inrShort)]) }}>
                <div className="cube-wrap"><Suspense fallback={<div className="scene-fallback"><Spinner /></div>}>{d.cube.categories.length ? <Cube3D key={d.cube.categories.join()} cube={d.cube} colors={cubeColors} calm={calm} dark={dark} /> : <p className="muted">No sales yet.</p>}</Suspense></div>
                <ul className="legend">{d.cube.categories.map((c) => <li key={c}><i style={{ background: colors[c] }} />{c}</li>)}</ul>
              </Panel>
              <Panel title="Top products" delay={0.1} table={table("Product", d.top_products)}><Bars rows={toBars(d.top_products)} detail={detail} /></Panel>
              <Panel className="span3" title="Stock watch" sub="Days left is based on the last 90 days of sales" delay={0.16}>
                <div className="table-scroll"><table><thead><tr><th>Product</th><th>Category</th><th>In stock</th><th>Reorder at</th><th>Days left</th><th>Stock value (cost)</th><th>Status</th></tr></thead>
                  <tbody>{d.inventory.slice(0, 12).map((p) => <tr key={p.id}><td><b>{p.name}</b><small>{p.sku}</small></td><td>{p.category}</td><td>{p.stock}</td><td>{p.reorder_level}</td><td>{p.days_left ?? "–"}</td><td>{inr(p.value)}</td>
                    <td>{p.stock === 0 ? <Pill tone="Hot">Out of stock</Pill> : p.low ? <Pill tone="Warm">Reorder</Pill> : <Pill tone="ok">OK</Pill>}</td></tr>)}</tbody></table></div>
              </Panel>
            </>)}

            {tab === "Team and support" && (<>
              <div className="kpis wide">
                <Kpi label="Open tickets" value={d.support.open} note="Current" />
                <Kpi label="High or urgent" value={d.support.urgent} tone={d.support.urgent ? "warn" : ""} note="Needs attention" delay={0.06} />
                <Kpi label="Resolved" value={d.support.resolved} note="In this period" delay={0.12} />
                <Kpi label="Hours to resolve" value={d.support.avg_resolution_hours} format={(v) => v.toFixed(1)} note="Average" delay={0.18} />
              </div>
              <Panel className="span2" title="Revenue by sales rep" table={table("Sales rep", d.by_rep)}><Bars rows={toBars(d.by_rep)} selected={f.owner} onPick={set("owner")} detail={detail} /></Panel>
              <Panel title="Open tickets by priority" delay={0.1} table={{ head: ["Priority", "Open"], rows: d.support.by_priority.map((r) => [r.label, r.value]) }}>
                <Bars rows={d.support.by_priority.map((r) => ({ key: r.label, ...r }))} format={(v) => v} color="var(--s2)" />
              </Panel>
            </>)}
          </div>
        )}
      </Load>
    </div>
  );
}
