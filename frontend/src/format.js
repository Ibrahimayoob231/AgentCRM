export const STAGES = ["Lead", "Qualified", "Proposal", "Negotiation", "Won", "Lost"];

export const inr = (v) => "₹" + Math.round(v || 0).toLocaleString("en-IN");

const trim = (n) => (n >= 10 ? n.toFixed(0) : n.toFixed(1)).replace(/\.0$/, "");
// Indian-style short money: ₹4.2 L, ₹1.3 Cr
export function inrShort(v) {
  v = Math.round(v || 0);
  if (v >= 1e7) return "₹" + trim(v / 1e7) + " Cr";
  if (v >= 1e5) return "₹" + trim(v / 1e5) + " L";
  if (v >= 1e3) return "₹" + trim(v / 1e3) + "K";
  return "₹" + v;
}

export function ago(iso) {
  if (!iso) return "never";
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 45) return d + " days ago";
  return Math.round(d / 30) + " months ago";
}
export const dateShort = (iso) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "");
export const initials = (n = "") => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");
export const greeting = () => { const h = new Date().getHours(); return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
export const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

// Colour a deal by how long its contact has been silent. Same thresholds the agents use (7+ days = quiet).
export const silenceTone = (days) => (days == null || days >= 14 ? "cold" : days >= 7 ? "cooling" : "fresh");
export const TONE_HEX = { fresh: "#19B5A0", cooling: "#E9B949", cold: "#E8543A" };
