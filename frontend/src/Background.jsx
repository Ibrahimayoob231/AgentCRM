import { useEffect, useRef } from "react";
import { useApp } from "./app-context.jsx";

// Animated backgrounds drawn on one 2D canvas (cheap, and it leaves WebGL contexts free for the 3D charts).
// Colours come from the active theme. Calm mode draws a single still frame.
const TAU = Math.PI * 2;
const rand = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

const SCENES = {
  aurora(ctx, w, h, t, c) {
    for (let i = 0; i < 5; i++) {
      const x = w * (0.5 + 0.42 * Math.sin(t * 0.09 + i * 1.7)), y = h * (0.45 + 0.4 * Math.cos(t * 0.07 + i * 2.3));
      const r = Math.max(w, h) * (0.3 + 0.06 * Math.sin(t * 0.2 + i));
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, c[i % 3]); g.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.3; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
  },
  network(ctx, w, h, t, c) {
    const r = rand(5), n = Math.min(90, Math.round((w * h) / 17000));
    const pts = Array.from({ length: n }, () => {
      const x = r() * w, y = r() * h, sp = 6 + r() * 14, a = r() * TAU;
      const wrap = (v, m) => ((v % m) + m) % m;
      return [wrap(x + Math.cos(a) * sp * t, w), wrap(y + Math.sin(a) * sp * t, h)];
    });
    ctx.lineWidth = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
        if (d < 140) { ctx.globalAlpha = 0.32 * (1 - d / 140); ctx.strokeStyle = c[0]; ctx.beginPath(); ctx.moveTo(...pts[i]); ctx.lineTo(...pts[j]); ctx.stroke(); }
      }
      ctx.globalAlpha = 0.55; ctx.fillStyle = c[i % 3]; ctx.beginPath(); ctx.arc(pts[i][0], pts[i][1], 2.4, 0, TAU); ctx.fill();
    }
  },
  waves(ctx, w, h, t, c) {
    const cols = 44, rows = 22, horizon = h * 0.34;
    for (let j = 0; j < rows; j++) {
      const z = 1 + (rows - j) * 0.28, scale = 1 / z;
      for (let i = 0; i <= cols; i++) {
        const gx = (i / cols - 0.5) * w * 4.2;
        const wave = Math.sin(i * 0.38 + t * 1.1) * 26 + Math.cos(j * 0.55 + t * 0.8) * 30;
        const x = w / 2 + gx * scale, y = horizon + (h * 0.95 - wave * 2) * scale;
        if (x < -10 || x > w + 10) continue;
        ctx.globalAlpha = Math.min(0.7, scale * 1.1);
        ctx.fillStyle = c[wave > 18 ? 1 : 0];
        ctx.beginPath(); ctx.arc(x, y, 1 + scale * 3.2, 0, TAU); ctx.fill();
      }
    }
  },
  stars(ctx, w, h, t, c) {
    const r = rand(9);
    for (let i = 0; i < 320; i++) {
      const x = (r() - 0.5) * 2, y = (r() - 0.5) * 2, z = 1 - ((r() + t * 0.035) % 1);
      const px = w / 2 + (x / (z + 0.06)) * w * 0.32, py = h / 2 + (y / (z + 0.06)) * h * 0.32;
      if (px < 0 || px > w || py < 0 || py > h) continue;
      ctx.globalAlpha = Math.min(0.85, (1 - z) * 1.2);
      ctx.strokeStyle = c[i % 3]; ctx.lineWidth = Math.max(0.6, (1 - z) * 2.6); ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + (px - w / 2) * 0.02 * (1 - z), py + (py - h / 2) * 0.02 * (1 - z)); ctx.stroke();
    }
  },
  shapes(ctx, w, h, t, c) {
    const P = (1 + Math.sqrt(5)) / 2;
    const solids = {
      cube: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
      octa: [[1.5, 0, 0], [-1.5, 0, 0], [0, 1.5, 0], [0, -1.5, 0], [0, 0, 1.5], [0, 0, -1.5]],
      ico: [[0, 1, P], [0, -1, P], [0, 1, -P], [0, -1, -P], [1, P, 0], [-1, P, 0], [1, -P, 0], [-1, -P, 0], [P, 0, 1], [-P, 0, 1], [P, 0, -1], [-P, 0, -1]].map((v) => v.map((n) => n * 0.8)),
    };
    const names = Object.keys(solids), r = rand(21);
    for (let k = 0; k < 13; k++) {
      const verts = solids[names[k % 3]], size = 18 + r() * 46;
      const cx = r() * w + Math.sin(t * 0.15 + k) * 30, cy = ((r() * h - t * (5 + r() * 9)) % (h + 160) + h + 160) % (h + 160) - 80;
      const ax = t * (0.15 + r() * 0.3) + k, ay = t * (0.2 + r() * 0.3) + k * 2;
      const pts = verts.map(([x, y, z]) => {
        const y1 = y * Math.cos(ax) - z * Math.sin(ax), z1 = y * Math.sin(ax) + z * Math.cos(ax);
        const x2 = x * Math.cos(ay) + z1 * Math.sin(ay), z2 = -x * Math.sin(ay) + z1 * Math.cos(ay);
        const f = 4.5 / (4.5 + z2);
        return [cx + x2 * size * f, cy + y1 * size * f];
      });
      // two vertices are joined when they are (about) as close as any pair gets: that's an edge of the solid
      const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const edge = Math.min(...verts.slice(1).map((v) => dist(verts[0], v)));
      ctx.globalAlpha = 0.38; ctx.strokeStyle = c[k % 3]; ctx.lineWidth = 1.4; ctx.beginPath();
      verts.forEach((a, i) => verts.forEach((b, j) => { if (j > i && dist(a, b) < edge * 1.05) { ctx.moveTo(...pts[i]); ctx.lineTo(...pts[j]); } }));
      ctx.stroke();
    }
  },
  plain() {},
};

export default function Background() {
  const { bg, theme, calm } = useApp();
  const ref = useRef();
  useEffect(() => {
    const canvas = ref.current, ctx = canvas.getContext("2d");
    if (!ctx) return;
    const css = getComputedStyle(document.documentElement);
    const colors = ["--bg-a", "--bg-b", "--bg-c"].map((v) => css.getPropertyValue(v).trim());
    let w = 0, h = 0, raf = 0, last = 0, t = 8;
    const draw = () => { ctx.clearRect(0, 0, w, h); ctx.globalAlpha = 1; (SCENES[bg] || SCENES.plain)(ctx, w, h, t, colors); };
    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    };
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return; // 30 fps is plenty for ambience
      t += Math.min(0.1, (now - last) / 1000 || 0.033); last = now;
      draw();
    };
    resize();
    window.addEventListener("resize", resize);
    if (!calm && bg !== "plain") raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", resize); };
  }, [bg, theme, calm]);
  return <canvas ref={ref} className="bg-canvas" aria-hidden="true" />;
}
