import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Html, OrbitControls, useCursor } from "@react-three/drei";
import * as THREE from "three";
import Stage3D from "./Stage3D.jsx";
import { inrShort } from "../format.js";

const BAND = { Hot: "#E8543A", Warm: "#E9B949", Cold: "#5FA8A0" };
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const fib = (i, n) => { const y = 1 - ((i + 0.5) / n) * 2, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * GOLDEN; return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); };

// Companies become hubs spread over a sphere; each company's contacts orbit their hub. Node size = lead score.
function build(contacts) {
  const groups = new Map();
  contacts.forEach((c) => { const k = c.company_id ?? 0; (groups.get(k) || groups.set(k, []).get(k)).push(c); });
  const keys = [...groups.keys()], R = 3.4 + Math.sqrt(keys.length) * 1.2;
  const nodes = [], hubs = [];
  keys.forEach((k, i) => {
    const members = groups.get(k), hub = fib(i, keys.length).multiplyScalar(R), spread = 0.95 + 0.22 * Math.sqrt(members.length);
    hubs.push({ key: k, name: members[0].company || "No company", pos: hub, n: members.length });
    members.forEach((c, j) => nodes.push({ c, hub, pos: hub.clone().add(fib(j, members.length).multiplyScalar(spread)), r: 0.11 + 0.24 * (c.score / 100) }));
  });
  return { nodes, hubs };
}

function Cloud({ contacts, match, onSelect, calm }) {
  const { nodes, hubs } = useMemo(() => build(contacts), [contacts]);
  const mesh = useRef(), [hover, setHover] = useState(null);
  useCursor(hover != null);
  const dummy = useMemo(() => new THREE.Object3D(), []), col = useMemo(() => new THREE.Color(), []);

  useLayoutEffect(() => {
    nodes.forEach((n, i) => {
      const on = !match || match.has(n.c.id), s = n.r * (i === hover ? 1.4 : on ? 1 : 0.55);
      dummy.position.copy(n.pos); dummy.scale.setScalar(s); dummy.updateMatrix();
      mesh.current.setMatrixAt(i, dummy.matrix);
      col.set(on ? BAND[n.c.band] || BAND.Cold : "#C9D6D3");
      mesh.current.setColorAt(i, col);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    mesh.current.instanceColor.needsUpdate = true;
    mesh.current.computeBoundingSphere();
  }, [nodes, match, hover, dummy, col]);

  const lines = useMemo(() => {
    const p = [];
    nodes.forEach((n) => p.push(n.hub.x, n.hub.y, n.hub.z, n.pos.x, n.pos.y, n.pos.z));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    return g;
  }, [nodes]);
  const h = hover != null ? nodes[hover] : null;

  return (
    <>
      <lineSegments geometry={lines}><lineBasicMaterial color="#8FB5AE" transparent opacity={0.55} /></lineSegments>
      {hubs.map((hb) => (
        <group key={hb.key} position={hb.pos}>
          <mesh><octahedronGeometry args={[0.2, 0]} /><meshStandardMaterial color="#10272B" roughness={0.5} /></mesh>
          {hubs.length <= 40 && <Html position={[0, 0.45, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}><div className="gal-label">{hb.name}</div></Html>}
        </group>
      ))}
      <instancedMesh ref={mesh} args={[null, null, nodes.length]} key={nodes.length}
        onPointerMove={(e) => { e.stopPropagation(); setHover(e.instanceId ?? null); }} onPointerOut={() => setHover(null)}
        onClick={(e) => { e.stopPropagation(); if (e.instanceId != null) onSelect?.(nodes[e.instanceId].c.id); }}>
        <sphereGeometry args={[1, 18, 14]} /><meshStandardMaterial roughness={0.5} metalness={0.04} />
      </instancedMesh>
      {h && (
        <Html position={h.pos} center zIndexRange={[20, 0]} style={{ pointerEvents: "none", transform: "translateY(-34px)" }}>
          <div className="h-tip"><b>{h.c.name}</b><span>{h.c.title || "No title"}{h.c.company ? ` · ${h.c.company}` : ""}</span><span>{h.c.band} · score {h.c.score}{h.c.open_value ? ` · ${inrShort(h.c.open_value)} open` : ""}</span></div>
        </Html>
      )}
      <OrbitControls makeDefault enablePan={false} enableDamping minDistance={8} maxDistance={55} autoRotate={!calm && hover == null} autoRotateSpeed={0.55} />
    </>
  );
}

export default function Galaxy({ contacts, match, onSelect, calm }) {
  return (
    <Stage3D camera={{ position: [0, 4, 27], fov: 30 }} className="galaxy" label="3D map of contacts grouped by company. Larger nodes have higher lead scores."
      fallback={<p className="muted">Your browser can’t show the 3D map. Use the table view.</p>}>
      <ambientLight intensity={1.1} /><hemisphereLight args={["#ffffff", "#b7d2cc", 0.7]} /><directionalLight position={[5, 8, 6]} intensity={1.4} />
      <Cloud contacts={contacts} match={match} onSelect={onSelect} calm={calm} />
    </Stage3D>
  );
}
