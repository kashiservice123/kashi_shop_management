"use client";

/* The shop counter in 3D. Nothing here moves on its own: scrolling opens the laptop, prints the
   bill, brings the parcels in and turns the whole counter round. Dragging turns it too. */

import { ContactShadows, Environment, Lightformer, RoundedBox, useTexture } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Component, PointerEvent, ReactNode, RefObject, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { CanvasTexture, Group, MathUtils, MeshBasicMaterial, SRGBColorSpace, Sprite } from "three";

type Turn = { angle: number; speed: number; drag: number | null; target: number; p: number };

export const ALUMINIUM = { color: "#c6cad6", metalness: 0.75, roughness: 0.32 };
export const GRAPHITE = { color: "#23263a", metalness: 0.45, roughness: 0.38 };

function useScreen(name: string, theme: string) {
  const map = useTexture(`/shots/${name}-${theme}.jpg`);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
const between = (p: number, a: number, b: number) => ease((p - a) / (b - a));
type Live = { turn: RefObject<Turn> };

/** `progress` (0 to 1) swings the lid open and pages through the screens; without it the lid is open. */
export function Laptop({ theme, progress }: { theme: string; progress?: () => number }) {
  const screens = [useScreen("pos", theme), useScreen("stock", theme), useScreen("home", theme)];
  const lid = useRef<Group>(null);
  const face = useRef<MeshBasicMaterial>(null);
  const keys = useMemo(() => Array.from({ length: 5 }, (_, r) => Array.from({ length: 13 }, (_, c) => [(c - 6) * 0.228, -0.62 + r * 0.228] as const)).flat(), []);
  useFrame(() => {
    const p = progress?.() ?? 0.3;
    if (lid.current) lid.current.rotation.x = MathUtils.lerp(0.55, -0.2, progress ? between(p, 0, 0.2) : 1);
    const map = screens[p < 0.45 ? 0 : p < 0.72 ? 1 : 2]!;
    if (face.current && face.current.map !== map) face.current.map = map;
  });
  return (
    <group position={[-0.15, 0, -0.1]}>
      <RoundedBox args={[3.4, 0.13, 2.3]} radius={0.055} position={[0, 0.065, 0]}>
        <meshStandardMaterial {...ALUMINIUM} />
      </RoundedBox>
      {keys.map(([x, z]) => (
        <mesh key={`${x}:${z}`} position={[x, 0.136, z]}>
          <boxGeometry args={[0.19, 0.018, 0.19]} />
          <meshStandardMaterial {...GRAPHITE} />
        </mesh>
      ))}
      <mesh position={[0, 0.134, 0.72]}>
        <boxGeometry args={[1.15, 0.008, 0.6]} />
        <meshStandardMaterial color="#b4b9c8" metalness={0.6} roughness={0.45} />
      </mesh>
      <group ref={lid} position={[0, 0.13, -1.12]}>
        <RoundedBox args={[3.4, 2.22, 0.08]} radius={0.035} position={[0, 1.11, -0.02]}>
          <meshStandardMaterial {...ALUMINIUM} />
        </RoundedBox>
        <mesh position={[0, 1.11, 0.022]}>
          <planeGeometry args={[3.32, 2.14]} />
          <meshBasicMaterial color="#0d0f1c" />
        </mesh>
        <mesh position={[0, 1.11, 0.024]}>
          <planeGeometry args={[3.2, 2]} />
          <meshBasicMaterial ref={face} map={screens[0]} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

function Phone({ theme, turn }: { theme: string } & Live) {
  const screen = useScreen("phone", theme);
  const ref = useRef<Group>(null);
  useFrame(() => {
    const t = between(turn.current!.p, 0.08, 0.3);
    if (!ref.current) return;
    ref.current.position.y = MathUtils.lerp(0.06, 0.86, t);
    ref.current.rotation.x = MathUtils.lerp(-Math.PI / 2, -0.06, t);
  });
  return (
    <group ref={ref} position={[1.5, 0.86, 1.1]} rotation={[-0.06, -0.38, 0]}>
      <RoundedBox args={[0.82, 1.66, 0.09]} radius={0.042}>
        <meshStandardMaterial {...GRAPHITE} />
      </RoundedBox>
      <mesh position={[0, 0, 0.047]}>
        <planeGeometry args={[0.76, 1.52]} />
        <meshBasicMaterial map={screen} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** A receipt drawn on a canvas, so no image file is needed. */
export function useReceipt() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 440;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 256, 440);
    g.fillStyle = "#1d1f30";
    g.textAlign = "center";
    g.font = "bold 24px sans-serif";
    g.fillText("KASHI STORE", 128, 42);
    g.font = "16px sans-serif";
    g.fillText("Tax invoice", 128, 68);
    const row = (left: string, right: string, y: number, font = "17px monospace") => {
      g.font = font;
      g.textAlign = "left";
      g.fillText(left, 18, y);
      g.textAlign = "right";
      g.fillText(right, 238, y);
    };
    [["Atta 5kg", "260"], ["Ghee 500ml", "340"], ["Tata Salt", "56"], ["Sabun x4", "220"], ["Chawal 2kg", "240"]].forEach(([a, b], i) => row(a!, b!, 122 + i * 34));
    g.fillRect(18, 290, 220, 2);
    row("TOTAL", "Rs 1116", 326, "bold 22px monospace");
    g.textAlign = "center";
    g.font = "16px sans-serif";
    g.fillText("Dhanyavaad! Phir aaiye.", 128, 372);
    for (let x = 48; x < 208; x += 5) g.fillRect(x, 390, 1 + ((x * 7) % 3), 32);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, []);
}

function Printer({ turn }: Live) {
  const map = useReceipt();
  const paper = useRef<Group>(null);
  useFrame(() => {
    if (paper.current) paper.current.scale.y = Math.max(0.02, between(turn.current!.p, 0.24, 0.55));
  });
  return (
    <group position={[-2.05, 0, 0.95]} rotation={[0, 0.34, 0]}>
      <RoundedBox args={[0.86, 0.52, 0.86]} radius={0.1} position={[0, 0.26, 0]}>
        <meshStandardMaterial {...GRAPHITE} />
      </RoundedBox>
      <mesh position={[0, 0.525, -0.08]}>
        <boxGeometry args={[0.62, 0.02, 0.09]} />
        <meshStandardMaterial color="#0b0c16" />
      </mesh>
      <mesh position={[0.26, 0.3, 0.44]}>
        <sphereGeometry args={[0.028, 16, 16]} />
        <meshBasicMaterial color="#34d399" />
      </mesh>
      <group ref={paper} position={[0, 0.53, -0.08]}>
        <mesh position={[0, 0.48, 0]}>
          <planeGeometry args={[0.56, 0.96]} />
          <meshBasicMaterial map={map} toneMapped={false} side={2} />
        </mesh>
      </group>
    </group>
  );
}

function Parcel({ at, size, turn }: { at: [number, number, number]; size: number; turn: number }) {
  return (
    <group position={[at[0], at[1] + size / 2, at[2]]} rotation={[0, turn, 0]}>
      <RoundedBox args={[size, size, size]} radius={size * 0.04}>
        <meshStandardMaterial color="#c99a63" roughness={0.85} />
      </RoundedBox>
      <mesh position={[0, size / 2 + 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[size * 0.18, size]} />
        <meshStandardMaterial color="#a87b47" roughness={0.6} />
      </mesh>
      <mesh position={[0, 0, size / 2 + 0.002]}>
        <planeGeometry args={[size * 0.46, size * 0.3]} />
        <meshStandardMaterial color="#f4f1ea" />
      </mesh>
    </group>
  );
}

/** Holds something back until its moment, then drops and pops it into place. */
function Arrive({ turn, at, from = 1.6, children }: Live & { at: number; from?: number; children: ReactNode }) {
  const ref = useRef<Group>(null);
  useFrame(() => {
    const t = between(turn.current!.p, at, at + 0.14);
    if (!ref.current) return;
    ref.current.visible = t > 0;
    ref.current.position.y = (1 - t) * from;
    ref.current.scale.setScalar(Math.max(0.001, t));
  });
  return <group ref={ref}>{children}</group>;
}

function Note({ text, color, at, turn }: Live & { text: string; color: string; at: [number, number, number] }) {
  const map = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 440;
    c.height = 120;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.beginPath();
    g.roundRect(4, 4, 432, 112, 30);
    g.fill();
    g.fillStyle = color;
    g.beginPath();
    g.arc(62, 60, 26, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#12142b";
    g.font = "800 40px sans-serif";
    g.textBaseline = "middle";
    g.fillText(text, 106, 63, 310);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, [text, color]);
  const ref = useRef<Sprite>(null);
  const start = useRef(at[1]);
  useFrame(() => {
    if (!ref.current) return;
    const p = turn.current!.p;
    ref.current.position.y = start.current + Math.sin(p * 14 + at[0]) * 0.08;
  });
  return (
    <sprite ref={ref} position={at} scale={[1.35, 0.37, 1]}>
      <spriteMaterial map={map} toneMapped={false} depthTest={false} />
    </sprite>
  );
}

function Scanner() {
  return (
    <group position={[-1.95, 0, -0.45]} rotation={[0, 0.7, 0]}>
      <mesh position={[0, 0.04, 0]}><cylinderGeometry args={[0.24, 0.28, 0.08, 32]} /><meshStandardMaterial {...GRAPHITE} /></mesh>
      <mesh position={[0, 0.34, 0]} rotation={[0.25, 0, 0]}><capsuleGeometry args={[0.075, 0.45, 6, 14]} /><meshStandardMaterial {...GRAPHITE} /></mesh>
      <RoundedBox args={[0.28, 0.2, 0.44]} radius={0.07} position={[0, 0.66, 0.14]} rotation={[0.3, 0, 0]}><meshStandardMaterial {...GRAPHITE} /></RoundedBox>
      <mesh position={[0, 0.6, 0.37]} rotation={[0.3, 0, 0]}><planeGeometry args={[0.2, 0.07]} /><meshBasicMaterial color="#ef4444" /></mesh>
    </group>
  );
}

function Coins() {
  return (
    <group position={[0.95, 0, 1.75]}>
      {[[0, 0, 7], [0.3, 0.12, 4], [-0.27, 0.16, 3]].map(([x, z, n]) =>
        Array.from({ length: n! }, (_, i) => (
          <mesh key={`${x}:${i}`} position={[x!, 0.02 + i * 0.038, z!]}><cylinderGeometry args={[0.13, 0.13, 0.032, 30]} /><meshStandardMaterial color="#f7c948" metalness={0.85} roughness={0.22} /></mesh>
        )),
      )}
    </group>
  );
}

function Plant() {
  return (
    <group position={[-2.55, 0, -0.75]}>
      <mesh position={[0, 0.2, 0]}><cylinderGeometry args={[0.24, 0.18, 0.4, 28]} /><meshStandardMaterial color="#e07a5f" roughness={0.7} /></mesh>
      {[[0, 0.68, 0, 0.3], [0.19, 0.53, 0.08, 0.19], [-0.18, 0.55, -0.05, 0.21]].map(([x, y, z, r]) => (
        <mesh key={x} position={[x!, y!, z!]}><icosahedronGeometry args={[r!, 1]} /><meshStandardMaterial color="#3fae72" flatShading /></mesh>
      ))}
    </group>
  );
}

function Counter({ turn, theme }: Live & { theme: string }) {
  const ref = useRef<Group>(null);
  useFrame((_, delta) => {
    const s = turn.current;
    if (!ref.current || !s) return;
    s.p = MathUtils.damp(s.p, s.target, 6, delta);
    if (s.drag === null) {
      s.angle += s.speed * delta;
      s.speed *= Math.max(0, 1 - delta * 2.5);
    }
    // the second half of the scroll takes the counter once right round
    ref.current.rotation.y = s.angle - 0.18 + between(s.p, 0, 0.55) * 0.18 + MathUtils.smoothstep(s.p, 0.58, 1) * Math.PI * 2;
  });
  const brand = theme === "emerald" ? "#0f766e" : "#4f46e5";
  return (
    <group ref={ref}>
      <mesh position={[0, -0.09, 0.1]}>
        <cylinderGeometry args={[3.15, 3.15, 0.16, 96]} />
        <meshStandardMaterial color="#ffffff" roughness={0.55} />
      </mesh>
      <mesh position={[0, -0.19, 0.1]}>
        <cylinderGeometry args={[3.24, 3.24, 0.05, 96]} />
        <meshStandardMaterial color={brand} roughness={0.4} />
      </mesh>
      <Laptop theme={theme} progress={() => turn.current!.p} />
      <Phone theme={theme} turn={turn} />
      <Printer turn={turn} />
      <Plant />
      <Scanner />
      <Arrive turn={turn} at={0.3}><Parcel at={[2.45, 0, -0.35]} size={0.72} turn={-0.3} /></Arrive>
      <Arrive turn={turn} at={0.38}><Parcel at={[2.4, 0.72, -0.35]} size={0.46} turn={0.25} /></Arrive>
      <Arrive turn={turn} at={0.46}><Coins /></Arrive>
      <Arrive turn={turn} at={0.26} from={0.6}><Note turn={turn} text="GST bill taiyar" color="#10b981" at={[-2.05, 2.15, 0.6]} /></Arrive>
      <Arrive turn={turn} at={0.46} from={0.6}><Note turn={turn} text="Rs 1,116 mil gaye" color="#f59e0b" at={[2.1, 2.35, 0.7]} /></Arrive>
      <Arrive turn={turn} at={0.6} from={0.6}><Note turn={turn} text="Stock apne aap ghata" color={brand} at={[0.2, 2.95, -0.6]} /></Arrive>
    </group>
  );
}

/** Pulls the camera back on narrow screens so nothing is cut off. */
function Fit() {
  const { camera, size } = useThree();
  useEffect(() => {
    const k = Math.max(1, 1.42 / (size.width / size.height));
    camera.position.set(0, 3.5 * k, 8.4 * k);
    camera.lookAt(0, 0.8, 0);
  }, [camera, size]);
  return null;
}

export class Fallback extends Component<{ children: ReactNode; other: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.other : this.props.children;
  }
}

export default function Scene3D() {
  const turn = useRef<Turn>({ angle: 0, speed: 0, drag: null, target: 0, p: 0 });
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(true);
  const [look, setLook] = useState<{ theme: string } | null>(null);
  useEffect(() => {
    setLook({ theme: document.documentElement.dataset.theme === "emerald" ? "emerald" : "indigo" });
  }, []);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => {
      const track = el.closest(".hero-track") as HTMLElement | null;
      const view = window.innerHeight;
      // on wide screens the hero stays put while its tall track scrolls; on a phone the scene just passes by
      const p = track && track.offsetHeight > view * 1.5 ? -track.getBoundingClientRect().top / (track.offsetHeight - view) : (view * 0.9 - el.getBoundingClientRect().top) / (view * 0.85);
      turn.current.target = Math.min(1, Math.max(0, p));
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    const watch = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting));
    watch.observe(el);
    return () => {
      watch.disconnect();
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
    };
  }, [look]);
  if (!look) return <div className="scene" />;
  const still = <img className="poster" src={`/shots/pos-${look.theme}.jpg`} alt="KashiShop ki billing screen" />;
  const release = () => (turn.current.drag = null);
  return (
    <div
      ref={box} className="scene" role="img" aria-label="Laptop aur mobile par KashiShop, saath mein bill printer"
      onPointerDown={(e: PointerEvent) => ((turn.current.drag = e.clientX), (turn.current.speed = 0))}
      onPointerMove={(e: PointerEvent) => {
        const s = turn.current;
        if (s.drag === null) return;
        const moved = (e.clientX - s.drag) * 0.008;
        s.angle += moved;
        s.speed = moved * 30;
        s.drag = e.clientX;
      }}
      onPointerUp={release} onPointerLeave={release} onPointerCancel={release}
    >
      <Fallback other={still}>
        <Canvas frameloop={seen ? "always" : "never"} dpr={[1, 2]} camera={{ fov: 32, position: [0, 3.5, 8.4] }} gl={{ antialias: true, alpha: true }} fallback={still}>
          <ambientLight intensity={0.55} />
          <directionalLight position={[4, 7, 5]} intensity={1.6} />
          <Suspense fallback={null}>
            <Counter turn={turn} theme={look.theme} />
            <ContactShadows position={[0, 0.001, 0]} scale={8} blur={2.2} opacity={0.35} far={2} />
            {/* studio soft boxes, built here so nothing is downloaded */}
            <Environment resolution={256}>
              <Lightformer intensity={2.2} position={[0, 5, 1]} rotation={[-Math.PI / 2, 0, 0]} scale={[9, 6, 1]} />
              <Lightformer intensity={1.2} position={[-6, 2, 2]} rotation={[0, Math.PI / 2, 0]} scale={[6, 3, 1]} />
              <Lightformer intensity={1} position={[6, 2, 0]} rotation={[0, -Math.PI / 2, 0]} scale={[6, 3, 1]} />
            </Environment>
          </Suspense>
          <Fit />
        </Canvas>
      </Fallback>
      <p>Scroll karein · pakad kar ghumayein 360°</p>
    </div>
  );
}
