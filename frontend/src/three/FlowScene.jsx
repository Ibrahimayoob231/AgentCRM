import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import Stage3D from "./Stage3D.jsx";
import { STAGES } from "../format.js";

const N = 120;
const GATES = STAGES.slice(0, 5).concat("Won").map((s, i) => ({ name: s, t: (i + 1) / (STAGES.length + 1) }));
const TEAL = new THREE.Color("#19B5A0"), GOLD = new THREE.Color("#E9B949"), CORAL = new THREE.Color("#E8543A");

function seededRandom(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }

function Flow({ calm, dark }) {
  const mesh = useRef(), rings = useRef([]), pulse = useRef(GATES.map(() => 0)), prev = useRef(new Float32Array(N));
  const curve = useMemo(() => new THREE.CatmullRomCurve3([[-10, -1.4, -1], [-6, 0.5, 1.4], [-2, -0.5, -0.6], [2.4, 0.9, 1.1], [6.5, 0.1, -0.9], [10.5, 1.3, 0.5]].map((p) => new THREE.Vector3(...p))), []);
  const seeds = useMemo(() => {
    const r = seededRandom(11);
    return Array.from({ length: N }, (_, i) => ({ t0: r(), speed: 0.02 + r() * 0.03, ox: (r() - 0.5) * 0.85, oy: (r() - 0.5) * 0.85, size: 0.07 + r() * 0.13, lost: i % 9 === 0 }));
  }, []);
  const gates = useMemo(() => GATES.map((g) => ({ ...g, pos: curve.getPointAt(g.t), quat: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), curve.getTangentAt(g.t).normalize()) })), [curve]);
  const dummy = useMemo(() => new THREE.Object3D(), []), color = useMemo(() => new THREE.Color(), []);

  useFrame(({ clock }, dt) => {
    const el = calm ? 3.2 : clock.elapsedTime;
    seeds.forEach((s, i) => {
      const t = (s.t0 + el * s.speed) % 1;
      const p = curve.getPointAt(t);
      let y = p.y + s.oy, k = 1;
      color.copy(TEAL);
      if (t > GATES[5].t - 0.02) color.copy(GOLD);                       // closed-won: past the last gate
      if (s.lost && t > 0.42) {                                           // some deals drop out along the way
        k = Math.max(0, 1 - (t - 0.42) / 0.22); y -= (1 - k) * 2.4; color.lerp(CORAL, Math.min(1, (t - 0.42) / 0.1));
      }
      dummy.position.set(p.x + s.ox * 0.4, y, p.z + s.ox * 0.9);
      dummy.scale.setScalar(s.size * k);
      dummy.updateMatrix();
      mesh.current.setMatrixAt(i, dummy.matrix);
      mesh.current.setColorAt(i, color);
      const before = prev.current[i];
      GATES.forEach((g, gi) => { if (!calm && before < g.t && t >= g.t && !(s.lost && g.t > 0.5)) pulse.current[gi] = 1; });
      prev.current[i] = t;
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    rings.current.forEach((r, gi) => {
      if (!r) return;
      pulse.current[gi] *= Math.pow(0.04, dt);
      r.scale.setScalar(1 + pulse.current[gi] * 0.16);
      r.material.color.set(dark ? "#8FA6C0" : "#10272B").lerp(GOLD, pulse.current[gi]);
    });
  });

  return (
    <>
      <instancedMesh ref={mesh} args={[null, null, N]}>
        <sphereGeometry args={[1, 24, 18]} /><meshStandardMaterial roughness={0.45} metalness={0.04} />
      </instancedMesh>
      {gates.map((g, i) => (
        <group key={g.name} position={g.pos} quaternion={g.quat}>
          <mesh ref={(m) => (rings.current[i] = m)}><torusGeometry args={[1.25, 0.045, 12, 72]} /><meshStandardMaterial color="#10272B" roughness={0.5} /></mesh>
          <Html position={[0, -1.75, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}><div className="gate-name">{g.name}</div></Html>
        </group>
      ))}
    </>
  );
}

function Rig({ calm }) {
  const { camera, pointer, size } = useThree();
  useFrame(() => {
    const z = size.width < 700 ? 15 : 13;
    camera.position.x += ((calm ? 0 : pointer.x * 1.4) - camera.position.x) * 0.04;
    camera.position.y += ((1.4 + (calm ? 0 : pointer.y * 0.6)) - camera.position.y) * 0.04;
    camera.position.z += (z - camera.position.z) * 0.1;
    camera.lookAt(0, size.width < 900 ? 0.4 : 1.9, 0);
  });
  return null;
}

export default function FlowScene({ calm, dark }) {
  return (
    <Stage3D camera={{ position: [0, 1.4, 13], fov: 40 }} className="flow" label="Animation of deals flowing through the pipeline stages"
      fallback={null}>
      <ambientLight intensity={1.1} /><hemisphereLight args={["#ffffff", "#b7d2cc", 0.7]} /><directionalLight position={[4, 8, 6]} intensity={1.5} />
      <Rig calm={calm} /><Flow calm={calm} dark={dark} />
    </Stage3D>
  );
}
