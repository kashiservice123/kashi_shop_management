"use client";

import { ContactShadows, OrbitControls, useAnimations, useGLTF } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { Component, ReactNode, Suspense, useEffect, useRef, useState } from "react";
import type { Group } from "three";

const MODEL = "/models/kashi-market.glb";

function Market({ animate }: { animate: boolean }) {
  const group = useRef<Group>(null);
  const { scene, animations } = useGLTF(MODEL);
  const { actions } = useAnimations(animations, group);
  useEffect(() => {
    if (animate) Object.values(actions).forEach((a) => a?.play());
  }, [actions, animate]);
  return <group ref={group}><primitive object={scene} /></group>;
}

/** Keeps the whole island in view on narrow phones too. */
function Fit() {
  const { camera, size } = useThree();
  useEffect(() => {
    const k = 1.14 * Math.max(1, 1.25 / (size.width / size.height));
    camera.position.set(10 * k, 8.5 * k, 13 * k);
    camera.lookAt(0, 0.6, 0);
  }, [camera, size]);
  return null;
}

class Fallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <img className="poster" src="/models/poster.png" alt="Dukaan, godown aur delivery gaadi" /> : this.props.children;
  }
}

export default function Scene3D() {
  const [motion, setMotion] = useState(false);
  useEffect(() => setMotion(!window.matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  return (
    <div className="scene">
      <Fallback>
        <Canvas dpr={[1, 1.75]} camera={{ fov: 32, position: [10, 8.5, 13] }} fallback={<img className="poster" src="/models/poster.png" alt="Dukaan aur godown" />}>
          <hemisphereLight args={["#ffffff", "#5b8c86", 1.5]} />
          <directionalLight position={[6, 12, 8]} intensity={2.2} />
          <Suspense fallback={null}>
            <Market animate={motion} />
            <ContactShadows position={[0, -0.6, 0]} scale={24} blur={2.4} opacity={0.35} />
          </Suspense>
          <Fit />
          <OrbitControls enableZoom={false} enablePan={false} autoRotate={motion} autoRotateSpeed={1.1} target={[0, 0.6, 0]} minPolarAngle={0.5} maxPolarAngle={1.35} />
        </Canvas>
      </Fallback>
      <p>Ungli se ghumayein · 360°</p>
    </div>
  );
}
