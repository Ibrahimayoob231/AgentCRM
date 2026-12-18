// Small SVG/HTML charts that follow the theme: thin marks, one axis, hover details, and a table view for every chart.
import { useEffect, useId, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Table2 } from "lucide-react";
import { inr, inrShort } from "./format.js";
import { useApp } from "./app-context.jsx";

export const SERIES = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `var(--s${i})`);

export function Panel({ title, sub, table, children, className = "", delay = 0 }) {
  const [asTable, setAsTable] = useState(false);
  const { calm } = useApp();
  return (
    <motion.section className={"panel " + className} initial={calm ? false : { opacity: 0, y: 30, rotateX: -10 }} animate={{ opacity: 1, y: 0, rotateX: 0 }}
      transition={{ delay, type: "spring", stiffness: 200, damping: 24 }} style={{ transformPerspective: 1200 }}>
      <header><div><h2>{title}</h2>{sub && <small>{sub}</small>}</div>
        {table && <button className={"icon-btn" + (asTable ? " on" : "")} onClick={() => setAsTable(!asTable)} aria-pressed={asTable} title="Show as table" aria-label={`Show ${title} as a table`}><Table2 size={16} /></button>}
      </header>
      {asTable ? (
        <div className="table-scroll"><table><thead><tr>{table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>
      ) : children}
    </motion.section>
  );
}

export const Nothing = () => <p className="muted nothing">No data for this selection.</p>;

function useWidth() {
  const ref = useRef(), [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}

const nice = (max) => {
  if (max <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(max))), m = max / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 4 ? 4 : m <= 5 ? 5 : 10) * p;
};

// series: [{key, name, color, area?, dashed?}]; a missing value leaves a gap in that line.
export function LineChart({ data, series, height = 260, format = inr, axis = inrShort }) {
  const [ref, w] = useWidth();
  const [at, setAt] = useState(null);
  const id = useId();
  const L = 56, R = 14, T = 10, B = 26;
  const max = nice(Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key] ?? 0))));
  const x = (i) => L + (data.length < 2 ? (w - L - R) / 2 : (i * (w - L - R)) / (data.length - 1));
  const y = (v) => T + (height - T - B) * (1 - v / max);
  const path = (key) => data.map((d, i) => (d[key] == null ? "" : `${i === 0 || data[i - 1][key] == null ? "M" : "L"}${x(i)},${y(Math.max(0, d[key]))}`)).join("");
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor((w - L) / 62))));
  const move = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(data.length - 1, Math.round(((e.clientX - r.left - L) / (w - L - R)) * (data.length - 1)))));
  };
  if (!data.length) return <Nothing />;
  return (
    <div ref={ref} className="chart">
      {series.length > 1 && <ul className="legend">{series.map((s) => <li key={s.key}><i className="line-key" style={{ borderColor: s.color, borderStyle: s.dashed ? "dashed" : "solid" }} />{s.name}</li>)}</ul>}
      <svg width={w} height={height} onPointerMove={move} onPointerLeave={() => setAt(null)} role="img" aria-label={series.map((s) => s.name).join(" and ") + " over time"}>
        {[0, 0.25, 0.5, 0.75, 1].map((k) => <g key={k}><line x1={L} x2={w - R} y1={y(max * k)} y2={y(max * k)} className="grid" /><text x={L - 8} y={y(max * k) + 4} textAnchor="end" className="tick">{axis(max * k)}</text></g>)}
        {data.map((d, i) => i % every === 0 && <text key={i} x={x(i)} y={height - 7} textAnchor="middle" className="tick">{d.label}</text>)}
        {series.map((s) => (
          <g key={s.key}>
            {s.area && data.length > 1 && (<>
              <defs><linearGradient id={id + s.key} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: s.color, stopOpacity: 0.28 }} /><stop offset="1" style={{ stopColor: s.color, stopOpacity: 0 }} /></linearGradient></defs>
              <motion.path initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }} d={`${path(s.key)}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={`url(#${id + s.key})`} />
            </>)}
            <motion.path key={path(s.key)} d={path(s.key)} fill="none" stroke={s.color} strokeWidth="2.2" strokeLinejoin="round" strokeDasharray={s.dashed ? "6 5" : undefined}
              initial={s.dashed ? { opacity: 0 } : { pathLength: 0 }} animate={s.dashed ? { opacity: 1 } : { pathLength: 1 }} transition={{ duration: 0.9 }} />
            {data.length === 1 && data[0][s.key] != null && <circle cx={x(0)} cy={y(data[0][s.key])} r="4" fill={s.color} />}
          </g>
        ))}
        {at != null && <g><line x1={x(at)} x2={x(at)} y1={T} y2={height - B} className="cross" />{series.map((s) => data[at][s.key] != null && <circle key={s.key} cx={x(at)} cy={y(Math.max(0, data[at][s.key]))} r="4.5" fill={s.color} className="ring-dot" />)}</g>}
      </svg>
      {at != null && data[at] && (
        <div className="tip" style={{ left: Math.min(w - 170, Math.max(0, x(at) + 12)), top: 34 }}>
          <b>{data[at].label}</b>
          {series.map((s) => data[at][s.key] != null && <span key={s.key}><i style={{ background: s.color }} />{s.name} <strong>{format(data[at][s.key])}</strong></span>)}
        </div>
      )}
    </div>
  );
}

// Horizontal bars. Pass onPick to make them filter the whole report, like clicking a visual in Power BI.
export function Bars({ rows, format = inrShort, onPick, selected, color = "var(--s1)", detail }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <Nothing />;
  return (
    <ul className="bars">
      {rows.map((r, i) => {
        const Row = onPick ? "button" : "div";
        const dim = selected != null && selected !== "" && selected !== r.key;
        return (
          <li key={r.key ?? r.label}>
            <Row className={"bar-row" + (dim ? " dim" : "")} onClick={onPick ? () => onPick(selected === r.key ? "" : r.key) : undefined} title={detail ? detail(r) : `${r.label}: ${format(r.value)}`} aria-pressed={onPick ? selected === r.key : undefined}>
              <span>{r.label}</span>
              <i aria-hidden="true"><motion.b style={{ background: r.color || color }} initial={{ width: 0 }} animate={{ width: (100 * Math.max(0, r.value)) / max + "%" }} transition={{ delay: i * 0.05, duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }} /></i>
              <em>{format(r.value)}</em>
            </Row>
          </li>
        );
      })}
    </ul>
  );
}

export function Donut({ rows, colorOf, onPick, selected, format = inrShort }) {
  const [hover, setHover] = useState(null);
  const total = rows.reduce((a, r) => a + r.value, 0);
  if (!total) return <Nothing />;
  const R = 70, C = 2 * Math.PI * R;
  let off = 0;
  const focus = hover ?? rows.find((r) => r.key === selected) ?? null;
  return (
    <div className="donut">
      <svg viewBox="0 0 180 180" role="img" aria-label="Share of revenue">
        <g transform="rotate(-90 90 90)">
          {rows.map((r) => {
            const len = (C * r.value) / total, seg = (
              <motion.circle key={r.key} cx="90" cy="90" r={R} fill="none" stroke={colorOf(r.key)} strokeWidth={focus?.key === r.key ? 30 : 22}
                strokeDasharray={`${Math.max(0, len - 2)} ${C}`} strokeDashoffset={-off} initial={{ opacity: 0 }} animate={{ opacity: selected && selected !== r.key ? 0.3 : 1 }}
                onPointerEnter={() => setHover(r)} onPointerLeave={() => setHover(null)} onClick={() => onPick?.(selected === r.key ? "" : r.key)} style={{ cursor: onPick ? "pointer" : "default", transition: "stroke-width .2s" }} />
            );
            off += len; return seg;
          })}
        </g>
        <text x="90" y="86" textAnchor="middle" className="donut-n">{format(focus ? focus.value : total)}</text>
        <text x="90" y="106" textAnchor="middle" className="tick">{focus ? `${Math.round((100 * focus.value) / total)}% · ${focus.label}` : "total"}</text>
      </svg>
      <ul className="legend vert">{rows.map((r) => <li key={r.key}><button onClick={() => onPick?.(selected === r.key ? "" : r.key)} onPointerEnter={() => setHover(r)} onPointerLeave={() => setHover(null)}><i style={{ background: colorOf(r.key) }} />{r.label}<b>{Math.round((100 * r.value) / total)}%</b></button></li>)}</ul>
    </div>
  );
}

export function Funnel({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="funnel">
      {rows.map((r, i) => (
        <motion.div key={r.stage} initial={{ opacity: 0, rotateX: -60 }} animate={{ opacity: 1, rotateX: 0 }} transition={{ delay: i * 0.12 }} style={{ transformPerspective: 600 }}>
          <span>{r.stage}<small>{r.count} {r.count === 1 ? "deal" : "deals"}</small></span>
          <i aria-hidden="true"><b style={{ width: Math.max(4, (100 * r.value) / max) + "%" }} /></i>
          <em>{inrShort(r.value)}</em>
        </motion.div>
      ))}
    </div>
  );
}

export function Gauge({ pct, label }) {
  const v = Math.max(0, Math.min(100, pct || 0)), R = 76, C = Math.PI * R;
  return (
    <svg viewBox="0 0 180 112" className="gauge" role="img" aria-label={`${pct}% ${label}`}>
      <path d="M14 98 A76 76 0 0 1 166 98" className="gauge-track" />
      <motion.path d="M14 98 A76 76 0 0 1 166 98" fill="none" stroke="var(--teal-2)" strokeWidth="16" strokeLinecap="round" strokeDasharray={C} initial={{ strokeDashoffset: C }} animate={{ strokeDashoffset: C * (1 - v / 100) }} transition={{ duration: 1.2, ease: "easeOut" }} />
      <text x="90" y="84" textAnchor="middle" className="donut-n">{pct}%</text>
      <text x="90" y="106" textAnchor="middle" className="tick">{label}</text>
    </svg>
  );
}
