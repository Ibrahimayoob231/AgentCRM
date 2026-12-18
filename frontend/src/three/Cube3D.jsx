import { useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, OrbitControls, useCursor } from "@react-three/drei";
import Stage3D from "./Stage3D.jsx";
import { inr } from "../format.js";

// 3D bars: months run left to right, product categories front to back, height is revenue. Drag to rotate.
function Bar({ x, z, h, color, delay, calm, onHover }) {
  const ref = useRef(), age = useRef(0);
  useFrame((_, dt) => {
    age.current += dt;
    const k = calm ? 1 : Math.max(0, Math.min(1, (age.current - delay) / 0.7));
    const height = Math.max(0.02, h * (1 - Math.pow(1 - k, 3)));
    ref.current.scale.y = height; ref.current.position.y = height / 2;
  });
  return (
    <mesh ref={ref} position={[x, 0, z]} onPointerOver={(e) => { e.stopPropagation(); onHover(true); }} onPointerOut={() => onHover(false)}>
      <boxGeometry args={[0.62, 1, 0.62]} /><meshStandardMaterial color={color} roughness={0.45} metalness={0.1} />
    </mesh>
  );
}

function World({ cube, colors, ink, calm }) {
  const [hover, setHover] = useState(null);
  useCursor(!!hover);
  const max = Math.max(1, ...cube.values.flat());
  const bars = useMemo(() => cube.categories.flatMap((c, i) => cube.months.map((m, j) => ({
    key: c + m, c, m, v: cube.values[i][j], x: (j - (cube.months.length - 1) / 2) * 1.05, z: (i - (cube.categories.length - 1) / 2) * 1.05,
    color: colors[c], delay: (i + j) * 0.05,
  }))), [cube, colors]);
  const depth = cube.categories.length * 1.05;
  return (
    <>
      <ambientLight intensity={1.2} /><directionalLight position={[6, 10, 7]} intensity={1.6} />
      {bars.map((b) => <Bar key={b.key} x={b.x} z={b.z} h={(4 * b.v) / max} color={b.color} delay={b.delay} calm={calm} onHover={(on) => setHover(on ? b : null)} />)}
      <gridHelper args={[9, 9, ink, ink]} position={[0, -0.01, 0]} material-transparent material-opacity={0.18} />
      {cube.months.map((m, j) => <Html key={m} position={[(j - (cube.months.length - 1) / 2) * 1.05, 0, depth / 2 + 0.5]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}><div className="gal-label">{m}</div></Html>)}
      {hover && <Html position={[hover.x, (4 * hover.v) / max + 0.5, hover.z]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}><div className="h-tip"><b>{hover.c}</b><span>{hover.m} · {inr(hover.v)}</span></div></Html>}
      <OrbitControls makeDefault enablePan={false} enableZoom={false} autoRotate={!calm && !hover} autoRotateSpeed={0.7} minPolarAngle={0.4} maxPolarAngle={1.35} target={[0, 1, 0]} />
    </>
  );
}

export default function Cube3D({ cube, colors, calm, dark }) {
  return (
    <Stage3D camera={{ position: [7, 6.5, 8], fov: 36 }} className="cube" label="3D bars of revenue by category and month. Use the table button for the numbers." fallback={<p className="muted">3D isn’t available here. Use the table button.</p>}>
      <World cube={cube} colors={colors} calm={calm} ink={dark ? "#9FB3C8" : "#10272B"} />
    </Stage3D>
  );
}
