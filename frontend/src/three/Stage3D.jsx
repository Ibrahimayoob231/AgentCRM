import { Component, Suspense, useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { useApp } from "../app-context.jsx";

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
}

class Boundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e) { console.warn("3D scene failed, showing fallback:", e); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

// Every 3D scene mounts through here: WebGL check, error boundary, calm-mode frame loop, flat colours (no tone-mapping)
// so the scene matches the palette in styles.css.
export default function Stage3D({ children, camera, fallback = null, className = "", label }) {
  const { calm } = useApp();
  const ok = useMemo(webglAvailable, []);
  const fb = <div className={"scene-fallback " + className} role="img" aria-label={label}>{fallback}</div>;
  if (!ok) return fb;
  return (
    <div className={"scene " + className} role="img" aria-label={label}>
      <Boundary fallback={fb}>
        <Canvas flat dpr={[1, 1.75]} frameloop={calm ? "demand" : "always"} camera={camera} gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}>
          <Suspense fallback={null}>{children}</Suspense>
        </Canvas>
      </Boundary>
    </div>
  );
}
