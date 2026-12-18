import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import Stage3D from "./Stage3D.jsx";
import { useApp } from "../app-context.jsx";

// A gold core that spins up while the agent works. After a run, each tool it called orbits as a small satellite:
// teal = looked something up, gold = proposed a change.
function Core({ busy, steps, line }) {
  const body = useRef(), core = useRef(), orbit = useRef();
  useFrame(({ clock }, dt) => {
    const speed = busy ? 2.6 : 0.35;
    body.current.rotation.y += dt * speed; body.current.rotation.x += dt * speed * 0.4;
    orbit.current.rotation.z += dt * (busy ? 1.8 : 0.3);
    core.current.scale.setScalar(busy ? 1 + Math.sin(clock.elapsedTime * 8) * 0.07 : 1);
  });
  const sats = useMemo(() => steps.slice(0, 14).map((s, i, a) => ({ a: (i / a.length) * Math.PI * 2, w: s.mutating })), [steps]);
  return (
    <>
      <group ref={body}>
        <mesh ref={core}><icosahedronGeometry args={[1, 1]} /><meshStandardMaterial color="#E9B949" flatShading roughness={0.55} /></mesh>
        <mesh scale={1.38}><icosahedronGeometry args={[1, 1]} /><meshBasicMaterial wireframe color={line} transparent opacity={0.28} /></mesh>
      </group>
      <group rotation={[Math.PI / 2.5, 0.3, 0]}>
        <mesh><torusGeometry args={[2.15, 0.02, 8, 100]} /><meshBasicMaterial color={line} transparent opacity={0.4} /></mesh>
        <group ref={orbit}>
          {sats.map((s, i) => (
            <mesh key={i} position={[Math.cos(s.a) * 2.15, Math.sin(s.a) * 2.15, 0]}>
              <sphereGeometry args={[0.15, 16, 12]} /><meshStandardMaterial color={s.w ? "#C98F1A" : "#19B5A0"} roughness={0.5} />
            </mesh>
          ))}
        </group>
      </group>
    </>
  );
}

export default function AgentCore({ busy, steps = [] }) {
  const { dark } = useApp();
  return (
    <Stage3D camera={{ position: [0, 0, 6.6], fov: 38 }} className="core" label={busy ? "The agent is working" : "The agent is idle"} fallback={null}>
      <ambientLight intensity={1.2} /><directionalLight position={[3, 4, 5]} intensity={1.5} />
      <Core busy={busy} steps={steps} line={dark ? "#B9CCE0" : "#10272B"} />
    </Stage3D>
  );
}
