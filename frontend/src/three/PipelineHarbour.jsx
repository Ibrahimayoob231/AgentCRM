import { useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Html, useCursor } from "@react-three/drei";
import * as THREE from "three";
import Stage3D from "./Stage3D.jsx";
import { STAGES, TONE_HEX, inr, inrShort, plural, silenceTone } from "../format.js";

const BASIN = { Lead: "#D3E5E1", Qualified: "#C6DFDA", Proposal: "#B9D8D2", Negotiation: "#ABD1CA", Won: "#F1E1AF", Lost: "#D9DDDE" };
const GAP = 3.35, BASIN_R = 1.55;
const basinPos = (i) => [(i - 2.5) * GAP, 0, Math.sin(i * 0.85) * 0.9 - 0.2];

function orbColor(d) {
  if (d.stage === "Won") return "#E9B949";
  if (d.stage === "Lost") return "#AEB9BB";
  return TONE_HEX[silenceTone(d.days_silent)];
}

// Vogel spiral: biggest deals sit in the middle, the rest wind outwards. Spacing shrinks as a basin fills up.
function layout(deals) {
  const max = Math.max(1, ...deals.map((d) => d.value));
  const out = [];
  STAGES.forEach((stage, si) => {
    const list = deals.filter((d) => d.stage === stage).sort((a, b) => b.value - a.value);
    const shown = list.slice(0, 36), n = Math.max(1, shown.length);
    const c = Math.min(0.46, 1.1 / Math.sqrt(n)), shrink = 0.55 + 0.45 * Math.min(1, c / 0.46);
    const [bx, , bz] = basinPos(si);
    shown.forEach((d, k) => {
      const r = c * Math.sqrt(k + 0.35), a = k * 2.399963;
      out.push({ d, radius: (0.14 + 0.2 * Math.sqrt(d.value / max)) * shrink, x: bx + Math.cos(a) * r, z: bz + Math.sin(a) * r });
    });
  });
  return out;
}

function Orb({ o, flagged, hovered, onHover, onSelect }) {
  const mesh = useRef(), halo = useRef();
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const lift = hovered ? 0.16 : 0;
    mesh.current.position.y += (0.2 + o.radius + Math.sin(t * 1.3 + o.d.id) * 0.035 + lift - mesh.current.position.y) * Math.min(1, dt * 10);
    const s = hovered ? 1.14 : 1;
    mesh.current.scale.x += (s - mesh.current.scale.x) * Math.min(1, dt * 12);
    mesh.current.scale.y = mesh.current.scale.z = mesh.current.scale.x;
    if (halo.current) { halo.current.rotation.z = t * 0.9; halo.current.position.y = mesh.current.position.y; }
  });
  return (
    <group position={[o.x, 0, o.z]}>
      <mesh ref={mesh} position={[0, 0.2 + o.radius, 0]}
        onPointerOver={(e) => { e.stopPropagation(); onHover(o.d.id); }} onPointerOut={() => onHover(null)}
        onClick={(e) => { e.stopPropagation(); onSelect?.(o.d); }}>
        <sphereGeometry args={[o.radius, 32, 24]} />
        <meshStandardMaterial color={orbColor(o.d)} roughness={0.5} metalness={0.04} />
      </mesh>
      {flagged && (
        <mesh ref={halo} position={[0, 0.2 + o.radius, 0]} rotation={[Math.PI / 2.6, 0, 0]}>
          <torusGeometry args={[o.radius * 1.55, 0.028, 10, 48]} />
          <meshStandardMaterial color="#E9B949" emissive="#E9B949" emissiveIntensity={0.55} />
        </mesh>
      )}
      {hovered && (
        <Html position={[0, o.radius * 2 + 0.6, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div className="h-tip">
            <b>{o.d.name}</b>
            <span>{o.d.contact} · {inr(o.d.value)}</span>
            <span>{o.d.stage}{["Won", "Lost"].includes(o.d.stage) ? "" : o.d.days_silent == null ? " · never contacted" : ` · quiet for ${plural(o.d.days_silent, "day")}`}</span>
            {flagged && <em>Agent proposal waiting</em>}
          </div>
        </Html>
      )}
    </group>
  );
}

function Channel({ calm }) {
  const curve = useMemo(() => new THREE.CatmullRomCurve3([[-9.6, 0, 0.6], ...STAGES.map((_, i) => basinPos(i)), [9.6, 0, -0.9]].map((p) => new THREE.Vector3(...p))), []);
  const beads = useRef(), N = 30, tmp = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock }) => {
    if (!beads.current) return;
    for (let i = 0; i < N; i++) {
      const t = (i / N + clock.elapsedTime * 0.018) % 1;
      const p = curve.getPointAt(t);
      tmp.position.set(p.x, 0.17, p.z);
      tmp.scale.setScalar(0.5 + 0.5 * Math.sin(t * Math.PI));
      tmp.updateMatrix();
      beads.current.setMatrixAt(i, tmp.matrix);
    }
    beads.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <mesh position={[0, 0.06, 0]}><tubeGeometry args={[curve, 160, 0.09, 10]} /><meshStandardMaterial color="#C4DBD6" roughness={0.7} /></mesh>
      {!calm && (
        <instancedMesh ref={beads} args={[null, null, N]}>
          <sphereGeometry args={[0.07, 12, 10]} /><meshStandardMaterial color="#19B5A0" emissive="#19B5A0" emissiveIntensity={0.35} />
        </instancedMesh>
      )}
    </>
  );
}

const SHORT = { Lead: "Lead", Qualified: "Qual.", Proposal: "Prop.", Negotiation: "Nego.", Won: "Won", Lost: "Lost" };
function Basins({ stats }) {
  const compact = useThree((st) => st.size.width < 640);
  return STAGES.map((s, i) => {
    const [x, , z] = basinPos(i);
    return (
      <group key={s} position={[x, 0, z]}>
        <mesh position={[0, 0.1, 0]}><cylinderGeometry args={[BASIN_R, BASIN_R + 0.12, 0.2, 64]} /><meshStandardMaterial color={BASIN[s]} roughness={0.8} /></mesh>
        <mesh position={[0, 0.2, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[BASIN_R - 0.02, 0.035, 10, 80]} /><meshStandardMaterial color={s === "Won" ? "#E9B949" : "#F8FBF9"} roughness={0.6} /></mesh>
        <Html position={[0, 0, BASIN_R + 0.55]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
          <div className="h-label"><b>{compact ? SHORT[s] : s}</b>{!compact && <span>{plural(stats[s]?.deals ?? 0, "deal")} · {inrShort(stats[s]?.value ?? 0)}</span>}</div>
        </Html>
      </group>
    );
  });
}

function Rig({ calm }) {
  const { camera, size, pointer } = useThree();
  useFrame(() => {
    // Distance so the ~21-unit-wide scene just fits the hero at any aspect ratio.
    const d = Math.min(30, Math.max(9.5, 23.5 / (2 * Math.tan((camera.fov * Math.PI) / 360) * (size.width / size.height))));
    const k = calm ? 1 : 0.05;
    camera.position.x += ((calm ? 0 : pointer.x * 1.3) - camera.position.x) * k;
    camera.position.y += ((d * 0.5 + (calm ? 0 : pointer.y * 0.7)) - camera.position.y) * k;
    camera.position.z += (d * 0.86 - camera.position.z) * (calm ? 1 : 0.08);
    camera.lookAt(0, 0.2, 0.3);
  });
  return null;
}

function World({ deals, stats, flaggedDeals, flaggedContacts, onSelect, calm }) {
  const [hover, setHover] = useState(null);
  useCursor(hover != null);
  const orbs = useMemo(() => layout(deals), [deals]);
  return (
    <>
      <ambientLight intensity={1.05} />
      <hemisphereLight args={["#ffffff", "#b7d2cc", 0.7]} />
      <directionalLight position={[6, 11, 7]} intensity={1.6} />
      <Rig calm={calm} />
      <Channel calm={calm} />
      <Basins stats={stats} />
      {orbs.map((o) => (
        <Orb key={o.d.id} o={o} hovered={hover === o.d.id} onHover={setHover} onSelect={onSelect}
          flagged={flaggedDeals.has(o.d.id) || flaggedContacts.has(o.d.contact_id)} />
      ))}
      <ContactShadows position={[0, 0.005, 0]} opacity={0.32} scale={26} blur={2.6} far={2.2} resolution={512} frames={calm ? 1 : 40} color="#0d3a38" />
    </>
  );
}

export default function PipelineHarbour({ deals, stats, flaggedDeals = new Set(), flaggedContacts = new Set(), onSelect, calm }) {
  return (
    <Stage3D camera={{ position: [0, 6, 10], fov: 34 }} label="3D view of your pipeline. Each orb is a deal inside its stage."
      fallback={<p className="muted">Your browser can’t show the 3D pipeline. The numbers below are the same data.</p>} className="harbour">
      <World deals={deals} stats={stats} flaggedDeals={flaggedDeals} flaggedContacts={flaggedContacts} onSelect={onSelect} calm={calm} />
    </Stage3D>
  );
}
