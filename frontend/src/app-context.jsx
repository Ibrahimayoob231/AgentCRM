import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "./api.js";
import { useAuth } from "./auth.jsx";

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

const prefersReduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export const THEMES = [["lagoon", "Lagoon"], ["orchid", "Orchid"], ["midnight", "Midnight"], ["ember", "Ember"]];
export const BACKGROUNDS = [["aurora", "Aurora"], ["network", "Network"], ["waves", "3D waves"], ["stars", "Starfield"], ["shapes", "3D shapes"], ["plain", "Plain"]];

// A preference remembered in this browser. Storage can be blocked, so every access is guarded.
function useStored(key, fallback, allowed) {
  const [value, set] = useState(() => {
    try { const s = localStorage.getItem(key); return allowed.includes(s) ? s : fallback; } catch { return fallback; }
  });
  return [value, (v) => { set(v); try { localStorage.setItem(key, v); } catch { /* storage may be blocked */ } }];
}

export function AppProvider({ children }) {
  const { user } = useAuth();
  // "Calm" turns off ambient 3D motion and tilt. On by default for people who ask their OS for reduced motion.
  const [calm, setCalmState] = useState(() => {
    try { const s = localStorage.getItem("agentcrm.calm"); return s === null ? prefersReduced() : s === "1"; } catch { return prefersReduced(); }
  });
  const setCalm = (v) => { setCalmState(v); try { localStorage.setItem("agentcrm.calm", v ? "1" : "0"); } catch { /* storage may be blocked */ } };

  const [theme, setTheme] = useStored("agentcrm.theme", "lagoon", THEMES.map((t) => t[0]));
  const [bg, setBg] = useStored("agentcrm.bg", "aurora", BACKGROUNDS.map((b) => b[0]));
  const dark = theme === "midnight" || theme === "ember";
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0B1220" : "#E4EEEB");
  }, [theme, dark]);

  const [pending, setPending] = useState(0);
  const refreshPending = useCallback(() => api("/actions/count").then((d) => setPending(d.pending)).catch(() => {}), []);
  useEffect(() => { if (user && !user.must_change_password) refreshPending(); else setPending(0); }, [user, refreshPending]);

  const [toasts, setToasts] = useState([]);
  const nid = useRef(0);
  const toast = useCallback((text, tone = "ok") => {
    const id = ++nid.current;
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "err" ? 7000 : 4200);
  }, []);

  const value = useMemo(() => ({ calm, setCalm, theme, setTheme, bg, setBg, dark, pending, refreshPending, toast }), [calm, theme, bg, dark, pending, refreshPending, toast]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={"toast " + t.tone}>{t.text}</div>)}
      </div>
    </Ctx.Provider>
  );
}
