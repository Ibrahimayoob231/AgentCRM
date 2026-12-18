import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useApp } from "./app-context.jsx";

// A card that leans toward the pointer in 3D, with a moving glare. Still in calm mode.
export function Tilt({ className = "", children, max = 9, delay = 0, ...rest }) {
  const { calm } = useApp();
  const ref = useRef();
  const move = (e) => {
    if (calm || e.pointerType === "touch") return;
    const r = ref.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    ref.current.style.transform = `perspective(700px) rotateX(${(0.5 - y) * max}deg) rotateY(${(x - 0.5) * max}deg) translateZ(6px)`;
    ref.current.style.setProperty("--gx", x * 100 + "%");
    ref.current.style.setProperty("--gy", y * 100 + "%");
  };
  return (
    <motion.div initial={calm ? false : { opacity: 0, y: 28, rotateX: -18 }} animate={{ opacity: 1, y: 0, rotateX: 0 }}
      transition={{ delay, type: "spring", stiffness: 220, damping: 22 }} style={{ transformPerspective: 900 }}>
      <div ref={ref} className={"tilt " + className} onPointerMove={move} onPointerLeave={() => (ref.current.style.transform = "")} {...rest}>{children}</div>
    </motion.div>
  );
}

// Counts from the previous value to the new one.
export function CountUp({ value, format = (v) => Math.round(v).toLocaleString("en-IN") }) {
  const { calm } = useApp();
  const [shown, setShown] = useState(calm ? value : 0);
  const from = useRef(shown);
  useEffect(() => {
    if (calm) { setShown(value); from.current = value; return; }
    let raf; const start = performance.now(), a = from.current;
    const step = (now) => {
      const k = Math.min(1, (now - start) / 900), v = a + (value - a) * (1 - Math.pow(1 - k, 3));
      from.current = v; setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, calm]);
  return <>{format(shown)}</>;
}

export function Kpi({ label, value, format, delta, note, tone = "", delay = 0 }) {
  return (
    <Tilt className={"kpi " + tone} delay={delay}>
      <span>{label}</span>
      <b>{value == null ? "–" : <CountUp value={value} format={format} />}</b>
      {delta != null ? <em className={delta >= 0 ? "up" : "down"}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta)}% <small>vs previous period</small></em> : note ? <em className="note">{note}</em> : null}
    </Tilt>
  );
}
