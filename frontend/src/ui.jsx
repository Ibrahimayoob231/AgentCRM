import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X, Loader2 } from "lucide-react";
import { useApp } from "./app-context.jsx";

export const Spinner = ({ size = 16 }) => <Loader2 size={size} className="spin" aria-hidden="true" />;

export const Head = ({ title, sub, children }) => (
  <header className="head">
    <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
    {children && <div className="row">{children}</div>}
  </header>
);

export const Pill = ({ tone = "", children }) => <span className={"pill " + tone}>{children}</span>;

export const Empty = ({ title, children }) => (
  <div className="empty"><b>{title}</b><p>{children}</p></div>
);

export const Load = ({ d, e, children }) =>
  e && !d ? <div className="err" role="alert">{e}</div> : !d ? <p className="muted"><Spinner /> Loading…</p> : children;

export function Field({ label, children, hint }) {
  const id = useId();
  return (
    <label className="field" htmlFor={id}>
      <span>{label}</span>
      {typeof children === "function" ? children(id) : children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

function useEscape(onClose) {
  useEffect(() => {
    const h = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
}

// Shared by Modal and Drawer: close on Esc, move focus inside, give it back on close.
function useFocus(ref, open) {
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement;
    const t = setTimeout(() => (ref.current?.querySelector("[autofocus], input, select, textarea, button") || ref.current)?.focus(), 30);
    return () => { clearTimeout(t); prev?.focus?.(); };
  }, [open, ref]);
}

export function Modal({ open, onClose, title, children, wide }) {
  const ref = useRef();
  const { calm } = useApp();
  useEscape(open ? onClose : () => {});
  useFocus(ref, open);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={"modal" + (wide ? " wide" : "")}
            initial={calm ? false : { y: 24, rotateX: 8, opacity: 0 }} animate={{ y: 0, rotateX: 0, opacity: 1 }} exit={{ y: 12, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 32 }}>
            <div className="modal-head"><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>, document.body);
}

export function Drawer({ open, onClose, label, children }) {
  const ref = useRef();
  useEscape(open ? onClose : () => {});
  useFocus(ref, open);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="scrim right" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.aside ref={ref} tabIndex={-1} aria-label={label} className="drawer" initial={{ x: 60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 36 }}>
            {children}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>, document.body);
}

// Tool-call chips shown under agent replies: reads are teal, proposed changes are gold.
export const Trace = ({ steps }) =>
  steps?.length ? (
    <div className="trace-list" aria-label="Tools the agent used">
      {steps.map((s, i) => (
        <div key={i} className={"trace" + (s.mutating ? " w" : "")} style={{ animationDelay: i * 70 + "ms" }}>
          <span className="trace-kind">{s.mutating ? (s.result?.status === "already_pending" ? "already queued" : "proposed") : "read"}</span>
          <b>{s.tool}</b>
          <span className="trace-args">{Object.entries(s.args || {}).map(([k, v]) => `${k}: ${String(v).slice(0, 28)}`).join(", ")}</span>
        </div>
      ))}
    </div>
  ) : null;

// 0-100 ring. Pure SVG, no animation library needed.
export function ScoreRing({ score, band, size = 76 }) {
  const r = (size - 10) / 2, c = 2 * Math.PI * r;
  const color = band === "Hot" ? "var(--coral)" : band === "Warm" ? "var(--gold-2)" : "var(--teal-2)";
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Lead score ${score} of 100, ${band}`} className="ring">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--mist-2)" strokeWidth="7" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
        strokeDasharray={`${(c * score) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: "stroke-dasharray .8s cubic-bezier(.2,.8,.2,1)" }} />
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" className="ring-n">{score}</text>
    </svg>
  );
}

// The scorer returns reasons like "Seniority: CEO (+15)". Turn each into a labelled bar against that factor's maximum.
const FACTOR_MAX = [25, 20, 20, 15, 15, 5];
export function ScoreBreakdown({ reasons = [] }) {
  return (
    <ul className="breakdown">
      {reasons.map((t, i) => {
        const m = t.match(/\(\+(\d+)\)\s*$/), pts = m ? +m[1] : 0;
        return (
          <li key={i}>
            <span>{t.replace(/\s*\(\+\d+\)\s*$/, "")}</span>
            <i aria-hidden="true"><b style={{ width: Math.min(100, (100 * pts) / (FACTOR_MAX[i] || 20)) + "%" }} /></i>
            <em>+{pts}</em>
          </li>
        );
      })}
    </ul>
  );
}

// Builds a CSV in the browser. Cells that a spreadsheet would treat as a formula are neutralised.
export function downloadCsv(name, rows) {
  const cell = (v) => {
    let s = String(v ?? "");
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const url = URL.createObjectURL(new Blob(["﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
