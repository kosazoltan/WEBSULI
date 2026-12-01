import * as THREE from "three";
import type { ClipAccent, ClipWorld } from "@shared/clip-variants";
import { mulberry32, seedFrom } from "@shared/seeded";
import type { ClipLook } from "./look";
import { canvasTexture, glowCanvas, hexToRgb } from "./text";

/**
 * KISFILM-KODBOL K2: a 18 témavilág (a jóváhagyott demók nyelvén). `play`: fényes, megvilágított 3D játékvilág a tábla mögött;
 * `studio`: sötét, rácsos „papír” nagy síkja (a táblák ezen utaznak, a v3 szerint); `cinema`: filmes mélység (csillagmező,
 * földgömb, tervrajz-padló, sarki fény, hullámzó óceán, neonváros). Minden világ determinisztikus (mag a változatból).
 */
export type BuiltWorld = { group: THREE.Group; update(t: number): void; lights: THREE.Light[] };
type Env = { look: ClipLook; quality: number; disposables: Array<{ dispose(): void }> };

const tr = <T extends { dispose(): void }>(env: Env, x: T): T => { env.disposables.push(x); return x; };
const mat = (env: Env, hex: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => tr(env, new THREE.MeshStandardMaterial({ color: new THREE.Color(hex), roughness: 0.6, metalness: 0.02, ...o }));
const mesh = (env: Env, geo: THREE.BufferGeometry, m: THREE.Material) => { const x = new THREE.Mesh(tr(env, geo), m); x.castShadow = true; x.receiveShadow = true; return x; };

function skyDome(env: Env, top: string, bottom: string): THREE.Mesh {
  const geo = tr(env, new THREE.SphereGeometry(400, 32, 16));
  const m = tr(env, new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) } },
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = smoothstep(-0.25, 0.55, vP.y); gl_FragColor = vec4(mix(bottom, top, h), 1.0); }",
  }));
  return new THREE.Mesh(geo, m);
}

function sprite(env: Env, rgb: string, scale: number, opacity = 0.6): THREE.Sprite {
  const s = new THREE.Sprite(tr(env, new THREE.SpriteMaterial({ map: tr(env, canvasTexture(glowCanvas(rgb))), transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
  s.scale.setScalar(scale);
  return s;
}

/** Részecske-alak a kiemelő grafikához (vászonra rajzolva). */
function accentCanvas(accent: ClipAccent, look: ClipLook): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const p = look.variant.palette;
  g.translate(32, 32);
  const star = (r1: number, r2: number, n: number) => { g.beginPath(); for (let i = 0; i < n * 2; i++) { const r = i % 2 ? r2 : r1, a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); };
  switch (accent) {
    case "coins": g.fillStyle = "#f5b301"; g.beginPath(); g.arc(0, 0, 26, 0, 7); g.fill(); g.fillStyle = "#ffd85a"; g.beginPath(); g.arc(-3, -3, 18, 0, 7); g.fill(); break;
    case "stars": g.fillStyle = p.glow; star(28, 12, 5); break;
    case "bubbles": g.strokeStyle = "rgba(255,255,255,0.9)"; g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 24, 0, 7); g.stroke(); g.fillStyle = "rgba(255,255,255,0.7)"; g.beginPath(); g.arc(-8, -8, 5, 0, 7); g.fill(); break;
    case "snowflakes": g.strokeStyle = "#ffffff"; g.lineWidth = 4; for (let i = 0; i < 3; i++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(-26, 0); g.lineTo(26, 0); g.stroke(); } break;
    case "leaves": g.fillStyle = p.good; g.beginPath(); g.ellipse(0, 0, 26, 12, 0.6, 0, 7); g.fill(); break;
    case "gems": g.fillStyle = p.accent2; g.beginPath(); g.moveTo(0, -28); g.lineTo(22, 0); g.lineTo(0, 28); g.lineTo(-22, 0); g.closePath(); g.fill(); break;
    case "confetti": g.fillStyle = p.accent; g.fillRect(-18, -9, 36, 18); break;
    case "shards": g.fillStyle = p.accent; g.beginPath(); g.moveTo(-6, -28); g.lineTo(12, 20); g.lineTo(-14, 10); g.closePath(); g.fill(); break;
    case "petals": g.fillStyle = p.accent; g.beginPath(); g.ellipse(0, 0, 14, 26, 0, 0, 7); g.fill(); break;
    case "rain": g.strokeStyle = `rgba(${hexToRgb(p.glow)},0.8)`; g.lineWidth = 3; g.beginPath(); g.moveTo(4, -28); g.lineTo(-4, 28); g.stroke(); break;
    case "orbits": g.strokeStyle = p.accent2; g.lineWidth = 3; g.beginPath(); g.ellipse(0, 0, 28, 10, 0.4, 0, 7); g.stroke(); break;
    case "grid-lines": g.strokeStyle = `rgba(${hexToRgb(p.accent2)},0.8)`; g.lineWidth = 2; g.strokeRect(-20, -20, 40, 40); break;
    default: {
      // dust, sparks, embers, fireflies, rays, aurora: lágy izzó pont
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 30);
      const rgb = hexToRgb(accent === "embers" ? "#ff9f43" : accent === "fireflies" ? "#fff3a0" : p.glow);
      gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.35, `rgba(${rgb},0.45)`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(-32, -32, 64, 64);
    }
  }
  return c;
}

type Motion = "fall" | "rise" | "float";
const MOTION: Partial<Record<ClipAccent, Motion>> = { snowflakes: "fall", leaves: "fall", confetti: "fall", petals: "fall", rain: "fall", bubbles: "rise", embers: "rise", sparks: "rise" };

/** A kiemelő részecskék (egy rajzhívás): esés / emelkedés / lebegés a változat kiemelője szerint. */
function accentField(env: Env, accent: ClipAccent, count: number, box: THREE.Vector3, center: THREE.Vector3, size: number): { points: THREE.Points; update(t: number): void } {
  const n = Math.max(8, Math.round(count * env.quality));
  const rnd = mulberry32(seedFrom(`${env.look.variant.id}\u0001${accent}`));
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos[i * 3] = (rnd() - 0.5) * box.x; pos[i * 3 + 1] = (rnd() - 0.5) * box.y; pos[i * 3 + 2] = (rnd() - 0.5) * box.z; seed[i] = rnd(); }
  const base = pos.slice();
  const geo = tr(env, new THREE.BufferGeometry());
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const additive = !["coins", "confetti", "leaves", "petals", "gems", "shards", "snowflakes", "stars", "bubbles", "orbits", "grid-lines", "rain"].includes(accent);
  const m = tr(env, new THREE.PointsMaterial({ size, map: tr(env, canvasTexture(accentCanvas(accent, env.look))), transparent: true, depthWrite: false, alphaTest: additive ? 0 : 0.2, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false, sizeAttenuation: true }));
  const points = new THREE.Points(geo, m);
  points.position.copy(center);
  const motion = MOTION[accent] ?? "float";
  return {
    points,
    update(t) {
      const s = t / 1000;
      for (let i = 0; i < n; i++) {
        const k = seed[i];
        if (motion === "float") { pos[i * 3] = base[i * 3] + Math.sin(s * 0.5 + k * 9) * 0.4; pos[i * 3 + 1] = base[i * 3 + 1] + Math.sin(s * 0.7 + k * 13) * 0.5; continue; }
        const dir = motion === "fall" ? -1 : 1, speed = 0.4 + k * 0.8;
        const y = base[i * 3 + 1] + dir * ((s * speed) % box.y);
        pos[i * 3 + 1] = ((((y + box.y / 2) % box.y) + box.y) % box.y) - box.y / 2;
        pos[i * 3] = base[i * 3] + Math.sin(s + k * 7) * 0.3;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

function lightsFor(env: Env, group: THREE.Group, hemi: number, sun: number): THREE.Light[] {
  const p = env.look.variant.palette;
  const h = new THREE.HemisphereLight(new THREE.Color(p.sky[1]), new THREE.Color(p.ground), hemi);
  const d = new THREE.DirectionalLight(0xffffff, sun);
  d.position.set(6, 12, 9);
  d.castShadow = env.quality >= 1;
  d.shadow.mapSize.set(1024, 1024);
  Object.assign(d.shadow.camera, { left: -14, right: 14, top: 10, bottom: -10, near: 1, far: 40 });
  group.add(h, d);
  return [h, d];
}

/** A `studio` család rácsos „papírja” (nagy sík, a táblák ezen utaznak). */
function paperTexture(env: Env, world: ClipWorld): THREE.CanvasTexture {
  const p = env.look.variant.palette;
  const W = 2048, H = 1152, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(W / 2, H * 0.42, 60, W / 2, H / 2, W * 0.62);
  gr.addColorStop(0, p.ground); gr.addColorStop(0.55, p.sky[0]); gr.addColorStop(1, p.sky[1]);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const line = `rgba(${hexToRgb(p.accent2)},`;
  const rnd = mulberry32(seedFrom(world));
  if (world === "graph-navy" || world === "drafting-desk") {
    for (let x = 0, i = 0; x <= W; x += 32, i++) { g.strokeStyle = `${line}${i % 5 ? 0.05 : 0.12})`; g.lineWidth = i % 5 ? 1 : 2; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 0, i = 0; y <= H; y += 32, i++) { g.strokeStyle = `${line}${i % 5 ? 0.05 : 0.12})`; g.lineWidth = i % 5 ? 1 : 2; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    if (world === "drafting-desk") { g.strokeStyle = `rgba(${hexToRgb(p.accent)},0.12)`; g.lineWidth = 3; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(rnd() * W, rnd() * H, 120 + rnd() * 260, 0, 7); g.stroke(); } }
  } else if (world === "dot-grid") {
    g.fillStyle = `${line}0.22)`;
    for (let x = 16; x < W; x += 40) for (let y = 16; y < H; y += 40) { g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill(); }
  } else if (world === "slate-board") {
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.035})`; g.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 3, 1 + rnd() * 2); }
    g.strokeStyle = "rgba(255,255,255,0.04)"; g.lineWidth = 40; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(rnd() * W, rnd() * H); g.lineTo(rnd() * W, rnd() * H); g.stroke(); }
  } else if (world === "carbon-panel") {
    for (let x = -H; x < W; x += 14) { g.strokeStyle = "rgba(255,255,255,0.035)"; g.lineWidth = 6; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + H, H); g.stroke(); }
  } else {
    // night-atlas: szélességi / hosszúsági ívek és halvány csillagok
    g.strokeStyle = `${line}0.1)`; g.lineWidth = 2;
    for (let i = 1; i < 8; i++) { g.beginPath(); g.ellipse(W / 2, H * 1.6, W * 0.12 * i, H * 0.2 * i, 0, Math.PI, 2 * Math.PI); g.stroke(); }
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(255,255,255,${rnd() * 0.4})`; g.fillRect(rnd() * W, rnd() * H * 0.7, 2, 2); }
  }
  const v = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  return tr(env, canvasTexture(c));
}

export function buildWorld(look: ClipLook, quality: number, disposables: Array<{ dispose(): void }>, extent: THREE.Vector3): BuiltWorld {
  const env: Env = { look, quality, disposables };
  const p = look.variant.palette, world = look.variant.world;
  const group = new THREE.Group();
  const updates: Array<(t: number) => void> = [];
  const rnd = mulberry32(seedFrom(`world\u0001${look.variant.id}`));
  let lights: THREE.Light[];
  const [acc0, acc1] = look.variant.accents;
  if (look.family === "play") {
    group.add(skyDome(env, p.sky[0], p.sky[1]));
    lights = lightsFor(env, group, 1.0, 2.0);
    const ground = mesh(env, new THREE.CylinderGeometry(26, 22, 2.4, 48), mat(env, p.ground));
    ground.position.set(0, -5.4, -10);
    group.add(ground);
    const props = new THREE.Group(); props.position.set(0, -4.2, -10); group.add(props);
    const place = (o: THREE.Object3D, i: number, count: number) => { const a = (i / count) * Math.PI * 2 + rnd() * 0.4; const r = 9 + rnd() * 11; o.position.set(Math.cos(a) * r, 0, Math.sin(a) * r * 0.6 - 2); props.add(o); };
    const N = Math.round(14 * Math.max(0.5, quality));
    for (let i = 0; i < N; i++) {
      const o = new THREE.Group();
      const s = 0.8 + rnd() * 0.9;
      switch (world) {
        case "floating-island": { const t = mesh(env, new THREE.ConeGeometry(1.1 * s, 2.6 * s, 8), mat(env, i % 3 ? "#2f9e44" : "#40c057")); t.position.y = 1.9 * s; const tr2 = mesh(env, new THREE.CylinderGeometry(0.22, 0.28, 1.2, 6), mat(env, "#8d5524")); tr2.position.y = 0.6; o.add(t, tr2); break; }
        case "candy-land": { const stick = mesh(env, new THREE.CylinderGeometry(0.1, 0.1, 2.6 * s, 8), mat(env, "#ffffff")); stick.position.y = 1.3 * s; const pop = mesh(env, new THREE.SphereGeometry(0.8 * s, 18, 12), mat(env, [p.accent, p.accent2, p.good, "#ffbe0b"][i % 4], { roughness: 0.25 })); pop.position.y = 2.7 * s; o.add(stick, pop); break; }
        case "space-garden": { const rock = mesh(env, new THREE.IcosahedronGeometry(0.9 * s, 0), mat(env, "#5a4fcf", { flatShading: true })); rock.position.y = 2 + rnd() * 5; const plant = mesh(env, new THREE.ConeGeometry(0.25 * s, 1.1 * s, 6), mat(env, p.good, { emissive: new THREE.Color(p.good), emissiveIntensity: 0.6 })); plant.position.y = rock.position.y + 1 * s; o.add(rock, plant); updates.push((t) => { o.position.y = Math.sin(t / 1400 + i) * 0.4; }); break; }
        case "coral-reef": { for (let k = 0; k < 3; k++) { const b = mesh(env, new THREE.CylinderGeometry(0.12 * s, 0.22 * s, (1.5 + k * 0.6) * s, 8), mat(env, [p.accent, "#ff99c8", p.accent2][k])); b.position.set((k - 1) * 0.4 * s, (0.75 + k * 0.3) * s, 0); b.rotation.z = (k - 1) * 0.35; o.add(b); } break; }
        case "snow-village": {
          if (i % 2) { const h = mesh(env, new THREE.BoxGeometry(1.6 * s, 1.2 * s, 1.4 * s), mat(env, ["#f4a261", "#e76f51", "#90be6d"][i % 3])); h.position.y = 0.6 * s; const roof = mesh(env, new THREE.ConeGeometry(1.35 * s, 0.9 * s, 4), mat(env, "#ffffff")); roof.position.y = 1.65 * s; roof.rotation.y = Math.PI / 4; o.add(h, roof); }
          else for (let k = 0; k < 3; k++) { const c = mesh(env, new THREE.ConeGeometry((1 - k * 0.25) * s, 1.2 * s, 8), mat(env, k === 2 ? "#ffffff" : "#2d6a4f")); c.position.y = (0.8 + k * 0.7) * s; o.add(c); }
          break;
        }
        default: { // jungle-camp
          const trunk = mesh(env, new THREE.CylinderGeometry(0.16, 0.24, 3.2 * s, 7), mat(env, "#8d6e4f")); trunk.position.y = 1.6 * s; trunk.rotation.z = (rnd() - 0.5) * 0.3; o.add(trunk);
          for (let k = 0; k < 5; k++) { const leaf = mesh(env, new THREE.ConeGeometry(0.35 * s, 2 * s, 4), mat(env, "#2b9348")); leaf.position.y = 3.2 * s; leaf.rotation.set(Math.PI / 2.4, (k / 5) * Math.PI * 2, 0, "YXZ"); leaf.translateY(0.9 * s); o.add(leaf); }
          if (i === 0) { const tent = mesh(env, new THREE.ConeGeometry(1.8, 2.2, 4), mat(env, p.accent)); tent.position.set(3, 1.1, 0); o.add(tent); }
        }
      }
      place(o, i, N);
    }
    // Felhők / buborékkupacok a magasban (a v2 1–4. sziget-égboltja).
    if (world !== "space-garden" && world !== "coral-reef") {
      for (let i = 0; i < 5; i++) {
        const cloud = new THREE.Group();
        for (let k = 0; k < 4; k++) { const b = mesh(env, new THREE.SphereGeometry(1 + rnd() * 0.8, 14, 10), mat(env, "#ffffff", { roughness: 0.9 })); b.position.set(k * 1.3 - 2, rnd() * 0.5, 0); b.castShadow = false; cloud.add(b); }
        cloud.position.set(-22 + i * 11, 7 + rnd() * 4, -26 - rnd() * 8);
        group.add(cloud);
        updates.push((t) => { cloud.position.x = -22 + i * 11 + Math.sin(t / 9000 + i) * 2; });
      }
    }
    if (world === "space-garden") { const planet = mesh(env, new THREE.SphereGeometry(5, 32, 20), mat(env, p.accent2, { emissive: new THREE.Color(p.accent2), emissiveIntensity: 0.25 })); planet.position.set(18, 10, -40); const ring = mesh(env, new THREE.TorusGeometry(8, 0.4, 8, 64), mat(env, p.glow)); ring.rotation.x = 1.2; planet.add(ring); group.add(planet); }
    if (world === "floating-island") {
      // Kisvonat körpályán (a v2 sziget-jelenete).
      const train = new THREE.Group();
      const colors = [p.bad, p.accent, p.accent2];
      for (let k = 0; k < 3; k++) { const car = mesh(env, new THREE.BoxGeometry(1.4, 1, 1), mat(env, colors[k], { roughness: 0.3 })); car.position.x = -k * 1.6; train.add(car); }
      group.add(train);
      updates.push((t) => { const a = t / 5000; train.position.set(Math.cos(a) * 15, -3.3, -12 + Math.sin(a) * 7); train.rotation.y = -a + Math.PI / 2; });
    }
  } else if (look.family === "studio") {
    group.add(skyDome(env, p.sky[1], p.sky[1]));
    lights = lightsFor(env, group, 0.9, 1.6);
    const paper = new THREE.Mesh(tr(env, new THREE.PlaneGeometry(extent.x + 80, extent.y + 50)), tr(env, new THREE.MeshBasicMaterial({ map: paperTexture(env, world), toneMapped: false })));
    paper.position.set(extent.x / 2, -extent.y / 2, -1.2);
    paper.receiveShadow = true;
    group.add(paper);
  } else {
    group.add(skyDome(env, p.sky[0], p.sky[1]));
    lights = lightsFor(env, group, 0.6, 1.4);
    // Csillagmező mindegyik filmes világ mögött (mélység).
    const sn = Math.round(1400 * quality), sp = new Float32Array(sn * 3);
    for (let i = 0; i < sn; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(150 + rnd() * 120); sp.set([v.x, Math.abs(v.y) * 0.8 + 5, v.z - 60], i * 3); }
    const sg = tr(env, new THREE.BufferGeometry()); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    group.add(new THREE.Points(sg, tr(env, new THREE.PointsMaterial({ size: 0.9, color: 0xffffff, transparent: true, opacity: 0.7, toneMapped: false }))));
    const cx = extent.x / 2, cz = -extent.z / 2;
    switch (world) {
      case "deep-space": {
        for (const [c, x, y, s] of [[p.accent, -30, 10, 70], [p.accent2, 35, -6, 60], [p.glow, 0, 20, 90]] as const) { const n = sprite(env, hexToRgb(c), s, 0.28); n.position.set(cx + x, y, cz - 70); group.add(n); }
        const planet = mesh(env, new THREE.SphereGeometry(40, 48, 32), mat(env, "#0b1b3a", { emissive: new THREE.Color(p.accent), emissiveIntensity: 0.05 }));
        planet.position.set(cx, -52, cz - 30); group.add(planet);
        const halo = sprite(env, hexToRgb(p.accent), 110, 0.35); halo.position.set(cx, -40, cz - 32); group.add(halo);
        updates.push((t) => { planet.rotation.y = t / 30000; });
        break;
      }
      case "earth-map": {
        const c = document.createElement("canvas"); c.width = 1024; c.height = 512;
        const g = c.getContext("2d")!; g.fillStyle = "#0e3a52"; g.fillRect(0, 0, 1024, 512);
        g.fillStyle = "#3d6b4f";
        for (let i = 0; i < 26; i++) { g.beginPath(); g.ellipse(rnd() * 1024, 90 + rnd() * 330, 30 + rnd() * 110, 20 + rnd() * 70, rnd() * 3, 0, 7); g.fill(); }
        g.strokeStyle = "rgba(255,255,255,0.12)"; g.lineWidth = 1.5;
        for (let x = 0; x < 1024; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 512); g.stroke(); }
        for (let y = 0; y < 512; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(1024, y); g.stroke(); }
        const globe = mesh(env, new THREE.SphereGeometry(16, 64, 40), mat(env, "#ffffff", { map: tr(env, canvasTexture(c)), roughness: 0.8 }));
        globe.position.set(cx + 20, -4, cz - 40); group.add(globe);
        const halo = sprite(env, hexToRgb(p.accent2), 46, 0.3); halo.position.copy(globe.position).add(new THREE.Vector3(0, 0, -2)); group.add(halo);
        updates.push((t) => { globe.rotation.y = t / 9000; });
        break;
      }
      case "blueprint-grid": {
        const grid = new THREE.GridHelper(400, 160, new THREE.Color(p.accent), new THREE.Color(p.accent2));
        (grid.material as THREE.Material).transparent = true; (grid.material as THREE.Material).opacity = 0.35;
        tr(env, grid.geometry); tr(env, grid.material as THREE.Material);
        grid.position.set(cx, -6, cz); group.add(grid);
        for (let i = 0; i < 6; i++) {
          const w = new THREE.LineSegments(tr(env, new THREE.EdgesGeometry(i % 2 ? new THREE.IcosahedronGeometry(3 + rnd() * 3, 0) : new THREE.BoxGeometry(4, 4, 4))), tr(env, new THREE.LineBasicMaterial({ color: new THREE.Color(p.accent), transparent: true, opacity: 0.5, toneMapped: false })));
          w.position.set(cx + (rnd() - 0.5) * 70, 2 + rnd() * 10, cz - 20 - rnd() * 40); group.add(w);
          updates.push((t) => { w.rotation.set(t / 7000 + i, t / 5000, 0); });
        }
        break;
      }
      case "aurora-ridge": {
        for (let k = 0; k < 3; k++) {
          const shape = new THREE.Shape(); shape.moveTo(-120, -20);
          for (let x = -120; x <= 120; x += 8) shape.lineTo(x, -6 + rnd() * (10 + k * 4) - k * 3);
          shape.lineTo(120, -20);
          const m = new THREE.Mesh(tr(env, new THREE.ShapeGeometry(shape)), tr(env, new THREE.MeshBasicMaterial({ color: new THREE.Color(p.sky[1]).lerp(new THREE.Color("#000000"), 0.3 + k * 0.2), toneMapped: false })));
          m.position.set(cx, -4, cz - 60 + k * 14); group.add(m);
        }
        const auroraMat = tr(env, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
          uniforms: { t: { value: 0 }, a: { value: new THREE.Color(p.accent) }, b: { value: new THREE.Color(p.accent2) } },
          vertexShader: "varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
          fragmentShader: "uniform float t; uniform vec3 a; uniform vec3 b; varying vec2 vU; void main(){ float w = sin(vU.x*12.0 + t*0.6)*0.08 + sin(vU.x*31.0 - t*0.9)*0.03; float band = smoothstep(0.0, 0.35, vU.y + w) * (1.0 - smoothstep(0.35, 1.0, vU.y + w)); gl_FragColor = vec4(mix(a, b, vU.x), band * 0.55); }" }));
        const aurora = new THREE.Mesh(tr(env, new THREE.PlaneGeometry(200, 40, 1, 1)), auroraMat); aurora.position.set(cx, 22, cz - 80); group.add(aurora);
        updates.push((t) => { auroraMat.uniforms.t.value = t / 1000; });
        break;
      }
      case "ink-ocean": {
        const seg = quality >= 1 ? 80 : 40;
        const geo = tr(env, new THREE.PlaneGeometry(260, 160, seg, seg)); geo.rotateX(-Math.PI / 2);
        const sea = new THREE.Mesh(geo, mat(env, p.ground, { roughness: 0.25, metalness: 0.3, flatShading: true }));
        sea.position.set(cx, -6, cz - 30); group.add(sea);
        const basePos = (geo.attributes.position.array as Float32Array).slice();
        updates.push((t) => {
          const a = geo.attributes.position.array as Float32Array, s = t / 1000;
          for (let i = 0; i < a.length; i += 3) a[i + 1] = Math.sin(basePos[i] * 0.08 + s) * 0.9 + Math.cos(basePos[i + 2] * 0.1 + s * 0.8) * 0.7;
          geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
        });
        const moon = sprite(env, hexToRgb(p.glow), 40, 0.5); moon.position.set(cx + 30, 26, cz - 110); group.add(moon);
        break;
      }
      default: { // neon-city
        const n = Math.round(70 * Math.max(0.5, quality));
        const win = document.createElement("canvas"); win.width = 64; win.height = 128;
        const wg = win.getContext("2d")!; wg.fillStyle = "#0b0b12"; wg.fillRect(0, 0, 64, 128);
        for (let y = 6; y < 128; y += 12) for (let x = 6; x < 64; x += 12) { wg.fillStyle = rnd() > 0.6 ? (rnd() > 0.5 ? p.accent : p.accent2) : "#1a1a26"; wg.fillRect(x, y, 6, 6); }
        const wt = tr(env, canvasTexture(win));
        const geo = tr(env, new THREE.BoxGeometry(1, 1, 1));
        const m = tr(env, new THREE.MeshStandardMaterial({ map: wt, emissiveMap: wt, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.9, roughness: 0.6 }));
        const city = new THREE.InstancedMesh(geo, m, n);
        const mx = new THREE.Matrix4();
        for (let i = 0; i < n; i++) { const h = 6 + rnd() * 30; mx.compose(new THREE.Vector3(cx + (rnd() - 0.5) * 160, -6 + h / 2, cz - 40 - rnd() * 80), new THREE.Quaternion(), new THREE.Vector3(4 + rnd() * 5, h, 4 + rnd() * 5)); city.setMatrixAt(i, mx); }
        group.add(city);
        const glow = sprite(env, hexToRgb(p.accent), 120, 0.25); glow.position.set(cx, 0, cz - 90); group.add(glow);
      }
    }
  }
  // Kiemelő részecskék (mindegyik világban, a minőségi szinthez igazított számmal).
  const center = new THREE.Vector3(extent.x / 2, look.family === "studio" ? -extent.y / 2 : 1, -extent.z / 2 - 4);
  const box = new THREE.Vector3(extent.x + 40, 22, Math.max(14, extent.z + 10));
  // 1–4. (play): a kiemelők (csillag, érme) mindig a táblák síkja MÖGÖTT — különben az összefoglaló szövegére úsznak (K2 vizuális hiba).
  if (look.family === "play") center.z = Math.min(center.z, -2.5 - box.z / 2);
  for (const [accent, count, size] of [[acc0, 90, look.family === "play" ? 0.6 : 0.35], [acc1, 40, 0.3]] as const) {
    const f = accentField(env, accent, count, box, center, size);
    group.add(f.points);
    updates.push(f.update);
  }
  return { group, lights, update: (t) => updates.forEach((u) => u(t)) };
}
