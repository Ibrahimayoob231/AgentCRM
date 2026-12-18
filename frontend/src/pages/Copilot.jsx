import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { post, useApi } from "../api.js";
import { useApp } from "../app-context.jsx";
import { Head, Spinner, Trace } from "../ui.jsx";

const AgentCore = lazy(() => import("../three/AgentCore.jsx"));
const IDEAS = ["Pipeline summary", "Who are my top leads?", "Which deals are going cold?", "Low stock", "Open tickets", "Find Technopark"];

export default function Copilot() {
  const { refreshPending, toast } = useApp();
  const { data: cfg } = useApi("/config");
  const [msgs, setMsgs] = useState([{ r: "ai", t: "Ask about your pipeline, contacts or follow-ups. Anything that would change your data goes to Approvals first." }]);
  const [t, setT] = useState(""), [busy, setBusy] = useState(false), [last, setLast] = useState([]), end = useRef();
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, busy]);

  const send = async (text) => {
    if (!text.trim() || busy) return;
    const history = msgs.slice(1).map((m) => ({ role: m.r === "me" ? "user" : "assistant", content: m.t }));
    setMsgs((m) => [...m, { r: "me", t: text }]); setT(""); setBusy(true);
    try {
      const r = await post("/agent/chat", { message: text, history });
      setMsgs((m) => [...m, { r: "ai", t: r.answer, steps: r.steps }]); setLast(r.steps); refreshPending();
    } catch (e) { toast(e.message, "err"); setMsgs((m) => [...m, { r: "ai", t: "That request failed: " + e.message }]); }
    setBusy(false);
  };

  return (
    <>
      <Head title="Copilot" sub="Chat with an agent that can search, score, draft and propose. Every tool it uses is listed under its reply." />
      <div className="copilot">
        <section className="chat-panel" aria-label="Conversation">
          <div className="chat" aria-live="polite">
            {msgs.map((m, i) => <div key={i} className={"msg " + m.r}><p>{m.t}</p><Trace steps={m.steps} /></div>)}
            {busy && <div className="msg ai muted"><Spinner /> Working…</div>}
            <div ref={end} />
          </div>
          {cfg?.agent_mode === "offline" && <p className="fine">Offline mode: I only understand the suggested phrasings below. Add an API key on the server for free-form questions.</p>}
          <div className="chips">{IDEAS.map((i) => <button key={i} className="chip" onClick={() => send(i)} disabled={busy}>{i}</button>)}</div>
          <form className="composer" onSubmit={(e) => { e.preventDefault(); send(t); }}>
            <input value={t} onChange={(e) => setT(e.target.value)} placeholder="Ask the copilot…" aria-label="Message" />
            <button className="btn" disabled={busy || !t.trim()}><Send size={16} /> Send</button>
          </form>
        </section>
        <aside className="core-panel" aria-label="Agent status">
          <Suspense fallback={<div className="scene-fallback core"><Spinner /></div>}><AgentCore busy={busy} steps={last} /></Suspense>
          <p className="core-state"><b>{busy ? "Working…" : "Idle"}</b><span>{last.length ? `${last.length} tool calls in the last run` : "No runs yet"}</span></p>
          <ul className="legend vert" aria-label="Orbit key"><li><i style={{ background: "#19B5A0" }} />Looked something up</li><li><i style={{ background: "#C98F1A" }} />Proposed a change</li></ul>
        </aside>
      </div>
    </>
  );
}
