"use client";

/* One order told in 3D. Everything is a pure function of the scroll position `s` (0 to 7),
   so scrolling back plays it backwards. */

import { ContactShadows, Environment, Lightformer, RoundedBox } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { RefObject, useMemo, useRef } from "react";
import { CanvasTexture, Group, MathUtils, Mesh, PerspectiveCamera, SRGBColorSpace, Vector3 } from "three";
import { GRAPHITE, Laptop, useReceipt } from "@/components/Scene3D";

export type View = { target: number; s: number; turn: number; drag: number | null };

export const ITEMS = [
  { name: "Atta 5kg", price: 260, color: "#e8b56a", shape: "bag" },
  { name: "Ghee 500ml", price: 340, color: "#f4c430", shape: "jar" },
  { name: "Tata Salt x2", price: 56, color: "#e25a4a", shape: "pack" },
  { name: "Sabun x4", price: 220, color: "#4fa8e0", shape: "box" },
  { name: "Chawal 2kg", price: 240, color: "#7bbf74", shape: "bag" },
] as const;
export const itemAt = (i: number) => 1.08 + i * 0.16;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** 0 before `a`, 1 after `b`, smooth in between. */
const k = (s: number, a: number, b: number) => {
  const t = clamp((s - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const arc = (from: Vector3, to: Vector3, t: number, height: number, out: Vector3) => {
  out.lerpVectors(from, to, t);
  out.y += Math.sin(Math.PI * t) * height;
  return out;
};

/** Runs `move` every frame with the group and the story position. */
function useStory(view: RefObject<View>, move: (g: Group, s: number, time: number) => void) {
  const ref = useRef<Group>(null);
  useFrame(({ clock }) => ref.current && view.current && move(ref.current, view.current.s, clock.elapsedTime));
  return ref;
}

/** Words painted on a canvas, for price tags and signs. */
function useLabel(text: string, bg: string, fg: string, width = 512, height = 160) {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const g = c.getContext("2d")!;
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(0, 0, width, height, 34);
    g.fill();
    g.fillStyle = fg;
    g.textAlign = "center";
    g.textBaseline = "middle";
    let size = height * 0.46;
    do g.font = `800 ${size}px sans-serif`;
    while (g.measureText(text).width > width * 0.88 && (size -= 4));
    g.fillText(text, width / 2, height / 2 + 4);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [text, bg, fg, width, height]);
}

/** A label that always faces the camera. */
function Sign({ text, bg = "#ffffff", fg = "#12142b", scale = 1 }: { text: string; bg?: string; fg?: string; scale?: number }) {
  const map = useLabel(text, bg, fg);
  return (
    <sprite scale={[1.05 * scale, 0.33 * scale, 1]}>
      <spriteMaterial map={map} toneMapped={false} depthTest={false} />
    </sprite>
  );
}

function Person({ shirt, legs, hair, refs }: { shirt: string; legs: string; hair: string; refs?: RefObject<(Group | null)[]> }) {
  return (
    <group>
      {[-0.13, 0.13].map((x, i) => (
        <group key={x} ref={(el) => void (refs?.current && (refs.current[i] = el))} position={[x, 0.72, 0]}>
          <mesh position={[0, -0.34, 0]}><capsuleGeometry args={[0.095, 0.5, 6, 12]} /><meshStandardMaterial color={legs} /></mesh>
          <RoundedBox args={[0.19, 0.11, 0.3]} radius={0.05} position={[0, -0.66, 0.06]}><meshStandardMaterial color="#f4f1ea" /></RoundedBox>
        </group>
      ))}
      <mesh position={[0, 1.05, 0]}><capsuleGeometry args={[0.27, 0.4, 8, 18]} /><meshStandardMaterial color={shirt} roughness={0.7} /></mesh>
      {[-0.34, 0.34].map((x) => (
        <group key={x}>
          <mesh position={[x, 1.03, 0]} rotation={[0, 0, x > 0 ? 0.14 : -0.14]}><capsuleGeometry args={[0.07, 0.46, 6, 12]} /><meshStandardMaterial color={shirt} roughness={0.7} /></mesh>
          <mesh position={[x * 1.13, 0.72, 0]}><sphereGeometry args={[0.078, 14, 14]} /><meshStandardMaterial color="#d9a37c" /></mesh>
        </group>
      ))}
      <mesh position={[0, 1.66, 0]}><sphereGeometry args={[0.22, 28, 28]} /><meshStandardMaterial color="#d9a37c" roughness={0.8} /></mesh>
      <mesh position={[0, 1.72, -0.03]}><sphereGeometry args={[0.232, 28, 28, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color={hair} /></mesh>
      {[-0.22, 0.22].map((x) => <mesh key={x} position={[x, 1.64, 0]}><sphereGeometry args={[0.048, 12, 12]} /><meshStandardMaterial color="#d9a37c" /></mesh>)}
      <mesh position={[0, 1.6, 0.2]} rotation={[0, 0, Math.PI]}><torusGeometry args={[0.065, 0.013, 8, 20, Math.PI]} /><meshBasicMaterial color="#7a2e1d" /></mesh>
      <mesh position={[0, 1.42, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.15, 0.04, 10, 28]} /><meshStandardMaterial color="#ffffff" /></mesh>
      {[-0.075, 0.075].map((x) => <mesh key={x} position={[x, 1.68, 0.205]}><sphereGeometry args={[0.022, 10, 10]} /><meshBasicMaterial color="#20202c" /></mesh>)}
    </group>
  );
}

function Customer({ view }: { view: RefObject<View> }) {
  const legs = useRef<(Group | null)[]>([]);
  const ref = useStory(view, (g, s) => {
    const come = k(s, 0.05, 0.85);
    const go = k(s, 4.7, 5.3);
    g.position.set(MathUtils.lerp(-6, -1.7, come) - go * 5.5, 0, 1.25);
    // faces the way they walk, then turns towards the counter
    g.rotation.y = go > 0.02 ? -Math.PI / 2 : MathUtils.lerp(Math.PI / 2, 2.6, k(s, 0.8, 1));
    const walking = (come > 0.01 && come < 0.99) || (go > 0.01 && go < 0.99);
    legs.current.forEach((l, i) => l && (l.rotation.x = walking ? Math.sin(s * 34 + i * Math.PI) * 0.55 : 0));
    g.visible = go < 0.99;
  });
  return <group ref={ref}><Person shirt="#2f80c9" legs="#2b2f45" hair="#2a1d16" refs={legs} /></group>;
}

function Product({ shape, color, name }: { shape: string; color: string; name: string }) {
  const map = useLabel(name, "#ffffff", "#12142b", 384, 160);
  const front = (z: number, y: number) => (
    <mesh position={[0, y, z]}><planeGeometry args={[0.3, 0.125]} /><meshBasicMaterial map={map} toneMapped={false} /></mesh>
  );
  const paint = <meshStandardMaterial color={color} roughness={0.6} />;
  if (shape === "jar")
    return (
      <group>
        <mesh position={[0, 0.17, 0]}><cylinderGeometry args={[0.16, 0.16, 0.34, 28]} />{paint}</mesh>
        <mesh position={[0, 0.37, 0]}><cylinderGeometry args={[0.11, 0.11, 0.07, 28]} /><meshStandardMaterial color="#c0392b" /></mesh>
        {front(0.165, 0.17)}
      </group>
    );
  const [w, h, d] = shape === "bag" ? [0.36, 0.48, 0.22] : shape === "pack" ? [0.34, 0.3, 0.16] : [0.38, 0.24, 0.28];
  return (
    <group>
      <RoundedBox args={[w, h, d]} radius={shape === "bag" ? 0.07 : 0.025} position={[0, h / 2, 0]}>{paint}</RoundedBox>
      {front(d / 2 + 0.004, h / 2)}
    </group>
  );
}

const SPOT = (i: number) => new Vector3(-1.45 + i * 0.43, 1.02, 0.22);
const CARTON = new Vector3(-0.55, 1.02, 0.18);

/** One ordered item: it drops onto the counter, gets scanned, then goes into the carton. */
function Ordered({ view, i }: { view: RefObject<View>; i: number }) {
  const item = ITEMS[i]!;
  const tag = useRef<Group>(null);
  const tick = useRef<Mesh>(null);
  const spot = useMemo(() => SPOT(i), [i]);
  const above = useMemo(() => new Vector3(spot.x - 0.3, 3.1, -1.4), [spot]);
  const ref = useStory(view, (g, s) => {
    const drop = k(s, itemAt(i), itemAt(i) + 0.22);
    const pack = k(s, 4.62 + i * 0.04, 4.86 + i * 0.04);
    if (pack > 0) arc(spot, CARTON, pack, 0.5, g.position);
    else arc(above, spot, drop, 0.25, g.position);
    g.scale.setScalar(Math.max(0.001, drop * (1 - pack * 0.9)));
    g.visible = drop > 0 && pack < 0.98;
    g.rotation.y = (1 - drop) * Math.PI * 2;
    if (tag.current) tag.current.visible = drop > 0.9 && s < 2.05;
    if (tick.current) tick.current.visible = s > 2.2 + i * 0.13 && pack === 0;
  });
  return (
    <group ref={ref}>
      <Product shape={item.shape} color={item.color} name={item.name} />
      <group ref={tag} position={[0, 0.72 + (i % 2) * 0.24, 0]}><Sign text={`₹${item.price}`} scale={0.55} /></group>
      <mesh ref={tick} position={[0, 0.6, 0]}><sphereGeometry args={[0.055, 16, 16]} /><meshBasicMaterial color="#10b981" /></mesh>
    </group>
  );
}

/** The red line of the scanner sweeping over the items. */
function Scanner({ view }: { view: RefObject<View> }) {
  const ref = useStory(view, (g, s) => {
    const t = k(s, 2.1, 2.85);
    g.position.x = MathUtils.lerp(-1.7, 0.5, t);
    g.visible = t > 0 && t < 1;
  });
  return (
    <group ref={ref}>
      <mesh position={[0, 1.28, 0.22]}><boxGeometry args={[0.015, 0.55, 0.5]} /><meshBasicMaterial color="#ef4444" transparent opacity={0.45} /></mesh>
    </group>
  );
}

function Counter({ view, theme }: { view: RefObject<View>; theme: string }) {
  const brand = theme === "emerald" ? "#0f766e" : "#4f46e5";
  const map = useReceipt();
  const paper = useStory(view, (g, s) => {
    // prints out of the printer, then flies to the customer's hand and leaves with them
    const print = k(s, 3.02, 3.45);
    const give = k(s, 3.5, 3.95);
    arc(new Vector3(1.5, 1.34, 0.3), new Vector3(-1.45, 1.05, 1.5), give, 0.9, g.position);
    g.position.x -= k(s, 4.7, 5.3) * 5.5;
    g.scale.set(1, Math.max(0.001, print), 1);
    g.rotation.y = give * -0.5;
    g.visible = print > 0 && k(s, 4.7, 5.3) < 0.99;
  });
  return (
    <group>
      <RoundedBox args={[3.9, 0.98, 0.95]} radius={0.04} position={[0, 0.49, 0]}><meshStandardMaterial color="#c8875a" roughness={0.65} /></RoundedBox>
      <mesh position={[0, 0.99, 0]}><boxGeometry args={[4.05, 0.06, 1.1]} /><meshStandardMaterial color="#b98a56" roughness={0.55} /></mesh>
      <mesh position={[0, 0.5, 0.482]}><planeGeometry args={[3.7, 0.2]} /><meshStandardMaterial color={brand} /></mesh>
      <group position={[0.95, 1.02, -0.12]} rotation={[0, -0.3, 0]} scale={0.34}><Laptop theme={theme} /></group>
      <group position={[1.5, 1.02, 0.3]}>
        <RoundedBox args={[0.42, 0.28, 0.4]} radius={0.05} position={[0, 0.14, 0]}><meshStandardMaterial {...GRAPHITE} /></RoundedBox>
        <mesh position={[0.12, 0.16, 0.205]}><sphereGeometry args={[0.016, 12, 12]} /><meshBasicMaterial color="#34d399" /></mesh>
      </group>
      <group ref={paper}>
        <mesh position={[0, 0.3, 0]}><planeGeometry args={[0.34, 0.6]} /><meshBasicMaterial map={map} toneMapped={false} side={2} /></mesh>
      </group>
    </group>
  );
}

function Shop({ theme }: { theme: string }) {
  const brand = theme === "emerald" ? "#0f766e" : "#4f46e5";
  const name = useLabel("KASHI STORE", brand, "#ffffff", 1024, 180);
  const stock = useMemo(
    () => [0.55, 1.25, 1.95].flatMap((y, r) => Array.from({ length: 11 }, (_, i) => ({ x: -2.2 + i * 0.44, y, h: 0.28 + ((i * 7 + r * 3) % 4) * 0.07, color: ["#e8b56a", "#f4c430", "#e25a4a", "#4fa8e0", "#7bbf74", "#a78bfa"][(i + r * 2) % 6]! }))),
    [],
  );
  return (
    <group>
      <mesh position={[0, 1.55, -1.82]}><boxGeometry args={[5.4, 3.1, 0.12]} /><meshStandardMaterial color="#fde7c7" roughness={0.9} /></mesh>
      {[0.52, 1.22, 1.92].map((y) => <mesh key={y} position={[0, y, -1.6]}><boxGeometry args={[5.1, 0.05, 0.42]} /><meshStandardMaterial color="#b98a56" /></mesh>)}
      {stock.map((b) => (
        <mesh key={`${b.x}:${b.y}`} position={[b.x, b.y + b.h / 2, -1.6]}><boxGeometry args={[0.3, b.h, 0.26]} /><meshStandardMaterial color={b.color} roughness={0.7} /></mesh>
      ))}
      <mesh position={[0, 3.36, -1.74]}><planeGeometry args={[3.2, 0.56]} /><meshBasicMaterial map={name} transparent toneMapped={false} /></mesh>
      {Array.from({ length: 11 }, (_, i) => (
        <mesh key={i} position={[-2.5 + i * 0.5, 2.92, -1.5]} rotation={[0.55, 0, 0]}><boxGeometry args={[0.5, 0.05, 0.68]} /><meshStandardMaterial color={i % 2 ? "#ffffff" : brand} /></mesh>
      ))}
      <group position={[0.35, 0, -0.85]}><Person shirt={brand} legs="#2b2f45" hair="#151515" /></group>
    </group>
  );
}

/** Notes and coins travel to the counter, then the phone says the money arrived. */
function Payment({ view }: { view: RefObject<View> }) {
  const ref = useStory(view, (g, s) => {
    g.children.forEach((c, i) => {
      if (i === 8) {
        const pop = k(s, 4.4, 4.55);
        c.visible = pop > 0 && s < 4.95;
        c.scale.setScalar(Math.max(0.001, pop));
        return;
      }
      const t = k(s, 4.02 + i * 0.045, 4.4 + i * 0.045);
      arc(new Vector3(-1.5, 1.2, 1.2), new Vector3(0.1 + (i % 3) * 0.12, 1.05 + i * 0.012, 0.3), t, 1.1, c.position);
      c.rotation.set(t * Math.PI * 4, t * 3, 0);
      c.visible = t > 0 && s < 4.95;
    });
  });
  return (
    <group ref={ref}>
      {Array.from({ length: 8 }, (_, i) =>
        i % 2 ? (
          <mesh key={i}><cylinderGeometry args={[0.08, 0.08, 0.025, 24]} /><meshStandardMaterial color="#f5c542" metalness={0.8} roughness={0.25} /></mesh>
        ) : (
          <mesh key={i}><boxGeometry args={[0.34, 0.012, 0.17]} /><meshStandardMaterial color="#8fcf8a" roughness={0.7} /></mesh>
        ),
      )}
      <group position={[0.2, 2.15, 0.4]}><Sign text="✓ ₹1,116 mil gaye" bg="#10b981" fg="#ffffff" scale={1.5} /></group>
    </group>
  );
}

const truckX = (s: number) => MathUtils.lerp(13, 3.9, k(s, 4.95, 5.45)) + k(s, 6.3, 7.3) * 7;

function Truck({ view, theme }: { view: RefObject<View>; theme: string }) {
  const brand = theme === "emerald" ? "#0f766e" : "#4f46e5";
  const side = useLabel("KashiShop Delivery", "#ffffff", brand, 768, 180);
  const wheels = useRef<(Group | null)[]>([]);
  const ref = useStory(view, (g, s) => {
    g.position.x = truckX(s);
    g.visible = s > 4.9;
    wheels.current.forEach((w) => w && (w.rotation.z = -truckX(s) * 3));
  });
  // it arrives nose first from the right, then reverses round and leaves to the right
  return (
    <group ref={ref} position={[13, 0, 0.55]}>
      <mesh position={[0, 0.52, 0]}><boxGeometry args={[2.5, 0.14, 1.2]} /><meshStandardMaterial {...GRAPHITE} /></mesh>
      {[-0.56, 0.56].map((z) => <mesh key={z} position={[-0.35, 0.86, z]}><boxGeometry args={[1.75, 0.54, 0.06]} /><meshStandardMaterial color={brand} /></mesh>)}
      <mesh position={[0.52, 0.86, 0]}><boxGeometry args={[0.06, 0.54, 1.18]} /><meshStandardMaterial color={brand} /></mesh>
      <mesh position={[-0.35, 0.86, 0.595]}><planeGeometry args={[1.5, 0.35]} /><meshBasicMaterial map={side} transparent toneMapped={false} /></mesh>
      <RoundedBox args={[0.82, 1.05, 1.18]} radius={0.12} position={[1.02, 1.06, 0]}><meshStandardMaterial color={brand} roughness={0.35} metalness={0.2} /></RoundedBox>
      <mesh position={[1.435, 1.22, 0]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[0.95, 0.48]} /><meshStandardMaterial color="#bfe3ff" metalness={0.5} roughness={0.1} /></mesh>
      <mesh position={[1.05, 1.22, 0.595]}><planeGeometry args={[0.5, 0.44]} /><meshStandardMaterial color="#bfe3ff" metalness={0.5} roughness={0.1} /></mesh>
      {[-0.36, 0.36].map((z) => <mesh key={z} position={[1.44, 0.78, z]}><sphereGeometry args={[0.09, 16, 16]} /><meshBasicMaterial color="#fff1a8" /></mesh>)}
      <RoundedBox args={[0.1, 0.14, 1.22]} radius={0.04} position={[1.47, 0.58, 0]}><meshStandardMaterial color="#d7dae6" metalness={0.8} roughness={0.3} /></RoundedBox>
      {[[-0.85, 0.62], [-0.85, -0.62], [0.95, 0.62], [0.95, -0.62]].map(([x, z], i) => (
        <group key={i} ref={(el) => void (wheels.current[i] = el)} position={[x!, 0.34, z!]}>
          <mesh rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.34, 0.34, 0.2, 28]} /><meshStandardMaterial color="#1b1d28" roughness={0.9} /></mesh>
          <mesh position={[0, 0, z! > 0 ? 0.105 : -0.105]}><boxGeometry args={[0.36, 0.07, 0.01]} /><meshStandardMaterial color="#d7dae6" metalness={0.8} /></mesh>
          <mesh position={[0, 0, z! > 0 ? 0.106 : -0.106]}><boxGeometry args={[0.07, 0.36, 0.01]} /><meshStandardMaterial color="#d7dae6" metalness={0.8} /></mesh>
        </group>
      ))}
    </group>
  );
}

/** The packed cartons hop from the counter onto the truck and ride away. */
function Cartons({ view }: { view: RefObject<View> }) {
  const ref = useStory(view, (g, s) => {
    g.children.forEach((c, i) => {
      const t = k(s, 5.46 + i * 0.16, 5.78 + i * 0.16);
      const from = new Vector3(CARTON.x + i * 0.02, 1.22, CARTON.z);
      const bed = new Vector3(truckX(s) - 0.9 + (i % 2) * 0.55, 0.82 + (i === 2 ? 0.42 : 0), 0.55);
      arc(from, bed, t, 1.7, c.position);
      c.rotation.y = t * Math.PI * 2;
      c.scale.setScalar(Math.max(0.001, k(s, 4.62 + i * 0.05, 4.9 + i * 0.05)));
      // on the counter only the first is seen; the others appear as they set off
      c.visible = s > 4.62 && (i === 0 || t > 0.02);
    });
  });
  return (
    <group ref={ref}>
      {[0, 1, 2].map((i) => (
        <group key={i}>
          <RoundedBox args={[0.48, 0.4, 0.48]} radius={0.025}><meshStandardMaterial color="#c99a63" roughness={0.85} /></RoundedBox>
          <mesh position={[0, 0.202, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[0.1, 0.48]} /><meshStandardMaterial color="#a87b47" /></mesh>
          <mesh position={[0, 0, 0.242]}><planeGeometry args={[0.22, 0.14]} /><meshStandardMaterial color="#f4f1ea" /></mesh>
        </group>
      ))}
    </group>
  );
}

/** Trees, lamp posts and clouds round the shop. */
function Street() {
  const trees: [number, number, number][] = [[-5.2, -1.6, 1.1], [-4, -2.6, 0.8], [4.3, -2.2, 1], [5.6, -1.5, 0.75], [8, -2.4, 1.2], [11, -1.8, 0.9], [14, -2.3, 1.1], [-7.5, -1.2, 0.9]];
  return (
    <group>
      {trees.map(([x, z, k2]) => (
        <group key={x} position={[x, 0, z]} scale={k2}>
          <mesh position={[0, 0.45, 0]}><cylinderGeometry args={[0.09, 0.13, 0.9, 12]} /><meshStandardMaterial color="#8a5a3b" /></mesh>
          {[[0, 1.3, 0.55], [0.3, 1.02, 0.36], [-0.3, 1.05, 0.38], [0, 1.72, 0.34]].map(([dx, y, r], i) => (
            <mesh key={i} position={[dx!, y!, 0]}><icosahedronGeometry args={[r!, 1]} /><meshStandardMaterial color={i % 2 ? "#4cc38a" : "#34a26f"} flatShading /></mesh>
          ))}
        </group>
      ))}
      {[[-6, 5.2, -7], [3, 6, -9], [12, 5, -8]].map(([x, y, z]) => (
        <group key={x} position={[x!, y!, z!]}>
          {[[0, 0, 0.7], [0.75, -0.1, 0.5], [-0.75, -0.12, 0.45], [0.2, 0.35, 0.45]].map(([dx, dy, r], i) => (
            <mesh key={i} position={[dx!, dy!, 0]}><sphereGeometry args={[r!, 20, 20]} /><meshStandardMaterial color="#ffffff" roughness={1} emissive="#dbeafe" emissiveIntensity={0.35} /></mesh>
          ))}
        </group>
      ))}
      {[-3.4, 3.5, 9.5].map((x) => (
        <group key={x} position={[x, 0, -0.85]}>
          <mesh position={[0, 1.2, 0]}><cylinderGeometry args={[0.04, 0.06, 2.4, 10]} /><meshStandardMaterial {...GRAPHITE} /></mesh>
          <mesh position={[0, 2.5, 0]}><sphereGeometry args={[0.15, 18, 18]} /><meshBasicMaterial color="#ffd77a" /></mesh>
        </group>
      ))}
    </group>
  );
}

function Done({ view }: { view: RefObject<View> }) {
  const ref = useStory(view, (g, s, time) => {
    const t = k(s, 6.55, 6.8);
    g.visible = t > 0;
    g.scale.setScalar(Math.max(0.001, t));
    // rides above the lorry as it leaves
    g.position.set(truckX(s), 2.45 + Math.sin(time * 2) * 0.06, 0.55);
  });
  return <group ref={ref}><Sign text="✓ Order pahunch gaya" bg="#10b981" fg="#ffffff" scale={2} /></group>;
}

/** Where the camera stands and looks at each step. */
const SHOTS: [number[], number[]][] = [
  [[-2.2, 2.7, 8.4], [-1.3, 1.25, 0]],
  [[-0.9, 3.0, 6.2], [-0.45, 1.35, 0]],
  [[0.9, 2.7, 5.2], [-0.2, 1.35, 0]],
  [[2.6, 2.6, 5.4], [0, 1.35, 0.5]],
  [[1.9, 3.1, 5.8], [-0.55, 1.35, 0.5]],
  [[4.2, 3.6, 9.6], [2.0, 1.0, 0.4]],
  [[3.6, 4.8, 14.5], [3.9, 0.9, 0.4]],
];

function Camera({ view }: { view: RefObject<View> }) {
  const { size } = useThree();
  const look = useRef(new Vector3());
  const shift = useRef(0);
  useFrame(({ camera }, delta) => {
    const v = view.current;
    if (!v) return;
    // the story follows the scroll a little behind, so it never jumps
    v.s = MathUtils.damp(v.s, v.target, 5, delta);
    if (v.drag === null) v.turn = MathUtils.damp(v.turn, 0, 0.6, delta);
    // each step holds its shot and travels to the next near its end
    const i = Math.min(SHOTS.length - 1, Math.floor(v.s));
    const next = Math.min(SHOTS.length - 1, i + 1);
    const t = k(v.s - i, 0.7, 1);
    const [p0, l0] = SHOTS[i]!;
    const [p1, l1] = SHOTS[next]!;
    look.current.set(MathUtils.lerp(l0[0]!, l1[0]!, t), MathUtils.lerp(l0[1]!, l1[1]!, t), MathUtils.lerp(l0[2]!, l1[2]!, t));
    const narrow = size.width < 900;
    const zoom = Math.max(1, (narrow ? 1.08 : 1.5) / (size.width / size.height));
    const offset = new Vector3(MathUtils.lerp(p0[0]!, p1[0]!, t), MathUtils.lerp(p0[1]!, p1[1]!, t), MathUtils.lerp(p0[2]!, p1[2]!, t)).sub(look.current);
    offset.applyAxisAngle(new Vector3(0, 1, 0), v.turn).multiplyScalar(zoom);
    camera.position.copy(look.current).add(offset);
    camera.lookAt(look.current);
    // the words sit on alternate sides, so the scene slides to the free side
    shift.current = MathUtils.damp(shift.current, narrow ? 0 : (Math.round(v.s - 0.35) % 2 === 0 ? -1 : 1) * 0.15, 3, delta);
    (camera as PerspectiveCamera).setViewOffset(size.width, size.height, size.width * shift.current, narrow ? size.height * 0.02 : 0, size.width, size.height);
  });
  return null;
}

export default function World({ view, theme }: { view: RefObject<View>; theme: string }) {
  return (
    <>
      <hemisphereLight args={["#e0efff", "#b9d8a8", 0.85]} />
      <directionalLight position={[5, 8, 6]} intensity={1.7} color="#fff3dd" />
      <mesh position={[0, -0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[40, 72]} /><meshStandardMaterial color="#cfe8c9" roughness={1} /></mesh>
      <mesh position={[5, -0.05, 0.55]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[34, 1.9]} /><meshStandardMaterial color="#3a3f55" roughness={0.95} /></mesh>
      {Array.from({ length: 16 }, (_, i) => <mesh key={i} position={[-10 + i * 2, -0.04, 1.3]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[0.8, 0.07]} /><meshBasicMaterial color="#ffffff" /></mesh>)}
      <Street />
      <Shop theme={theme} />
      <Counter view={view} theme={theme} />
      <Customer view={view} />
      {ITEMS.map((item, i) => <Ordered key={item.name} view={view} i={i} />)}
      <Scanner view={view} />
      <Payment view={view} />
      <Truck view={view} theme={theme} />
      <Cartons view={view} />
      <Done view={view} />
      <ContactShadows position={[0, 0, 0]} scale={16} resolution={512} blur={2.4} opacity={0.32} far={3} />
      <Environment resolution={128}>
        <Lightformer intensity={1.8} position={[0, 6, 2]} rotation={[-Math.PI / 2, 0, 0]} scale={[10, 6, 1]} />
        <Lightformer intensity={1} position={[-7, 2, 3]} rotation={[0, Math.PI / 2, 0]} scale={[6, 3, 1]} />
      </Environment>
      <Camera view={view} />
    </>
  );
}
