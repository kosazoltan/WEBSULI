import * as THREE from "three";
import { revealSchedule, type CodeClip, type CodeClipRole } from "@shared/clip-scene";
import { ROLE_LABEL, TRANSITION_FX, type Path } from "./fx";
import { clipVariantById, CODE_CLIP_VARIANTS } from "@shared/clip-variants";
import { detectLookTier, type LookTier } from "../../../game-engine/three-look/tier";
import { createGameRenderer } from "../../../game-engine/three-look/renderer";
import { disposeObjectTree } from "../../../game-engine/three-look/dispose";
import { SparkleField } from "../../../game-engine/three-look/particles";
import { clipLook, type ClipLook } from "./look";
import { BOARD, buildVisual, type BuiltVisual } from "./visuals";
import { buildWorld } from "./worlds";
import { canvasTexture, glowCanvas, hexToRgb, setOpacity, textCanvas } from "./text";

/**
 * KISFILM-KODBOL K2: a kódos kisfilm színpada. A lejátszó (`CodeClipPlayer`) minden képkockán megadja, melyik lépés hányadik
 * ezredmásodpercénél tart (élő hangnál a hang saját órája); a színpad ebből TISZTA módon rajzol (nincs belső idő-állapot →
 * ugrás, szünet, újrajátszás mindig ugyanazt a képet adja). Minőség-lépcső: induló szint a készülékből (`detectLookTier`),
 * futás közben lassú képkockáknál lefelé lép (árnyék és izzás ki, kisebb pixelarány, kevesebb részecske).
 */
const SPACING: Record<Path, THREE.Vector3> = { same: new THREE.Vector3(0, 0, 0), x: new THREE.Vector3(16, 0, 0), y: new THREE.Vector3(0, -10, 0), z: new THREE.Vector3(0, 0, -24), diag: new THREE.Vector3(14, -6, 0) };
const FOV = { play: 42, studio: 30, cinema: 38 } as const;
const MOVE_MS = 1100, FADE_MS = 420;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const easeBack = (x: number) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };

export type StageInfo = { tier: LookTier; quality: number; downgraded: boolean };
export type CodeClipStage = {
  /** A `step` lépés `t` ezredmásodpercénél (a lépés hossza `stepMs`) rajzol egy képkockát. */
  render(step: number, t: number, stepMs: number): void;
  resize(width: number, height: number): void;
  info(): StageInfo;
  dispose(): void;
};

type Board = { root: THREE.Group; built: BuiltVisual; anchor: THREE.Vector3; flash: THREE.Sprite[] };

export function createCodeClipStage(canvas: HTMLCanvasElement, clip: CodeClip, opts: { tier?: LookTier } = {}): CodeClipStage | null {
  const tier = opts.tier ?? detectLookTier();
  const created = createGameRenderer(canvas, tier, { exposure: 1.0 });
  if (!created) return null;
  const renderer: THREE.WebGLRenderer = created;
  const variant = clipVariantById(clip.variant) ?? CODE_CLIP_VARIANTS.find((v) => v.family === clip.family)!;
  const look: ClipLook = clipLook(variant);
  let quality = tier === "low" ? 0.45 : tier === "medium" ? 0.75 : 1;
  const fx = TRANSITION_FX[variant.transition];
  const scene = new THREE.Scene();
  const disposables: Array<{ dispose(): void }> = [];
  const camera = new THREE.PerspectiveCamera(FOV[look.family], 16 / 9, 0.1, 900);
  let baseFov: number = FOV[look.family];
  const n = clip.steps.length;
  const extent = new THREE.Vector3().copy(SPACING[fx.path]).multiplyScalar(Math.max(1, n - 1));
  const world = buildWorld(look, quality, disposables, new THREE.Vector3(Math.abs(extent.x), Math.abs(extent.y), Math.abs(extent.z)));
  scene.add(world.group);
  if (look.family !== "play") scene.fog = new THREE.Fog(new THREE.Color(variant.palette.sky[1]), 40, 260);
  const sparks = new SparkleField(scene, Math.round(260 * quality));
  disposables.push(sparks);
  const glowTex = canvasTexture(glowCanvas(hexToRgb(variant.palette.glow)));
  disposables.push(glowTex);

  // A lépések táblái (előre felépítve: a kamera-utazás a következő táblát már látja).
  const boards: Board[] = clip.steps.map((step, i) => {
    const root = new THREE.Group();
    const anchor = SPACING[fx.path].clone().multiplyScalar(i);
    root.position.copy(anchor);
    const built = buildVisual(step.visual, look, disposables);
    root.add(built.group);
    // Fény-pára a tábla mögött (a v3 tábláinak „lámpafénye”).
    if (look.family !== "play") {
      const haze = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      haze.scale.set(16, 10, 1); haze.position.z = -0.9; built.base.add(haze);
    }
    const flash = built.items.map(() => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      s.scale.setScalar(0.01); root.add(s); return s;
    });
    root.visible = false;
    scene.add(root);
    return { root, built, anchor, flash };
  });

  // Átvezető szó a mélyből (studio / cinema): a lépés szerepe nagy betűvel előresuhan.
  const roleWords = new Map<CodeClipRole, THREE.Mesh>();
  const roleWord = (role: CodeClipRole) => {
    let m = roleWords.get(role);
    if (!m) {
      const c = textCanvas({ text: ROLE_LABEL[role].toLocaleUpperCase("hu"), px: 120, family: look.display.family, weight: look.display.weight, tracking: 0.08, color: variant.palette.accent });
      m = new THREE.Mesh(new THREE.PlaneGeometry((2.2 * c.width) / c.height, 2.2), new THREE.MeshBasicMaterial({ map: canvasTexture(c), transparent: true, depthWrite: false, toneMapped: false, fog: false }));
      m.renderOrder = 30; scene.add(m); roleWords.set(role, m);
    }
    return m;
  };
  const sweep = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 9), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
  sweep.renderOrder = 25; scene.add(sweep);

  const schedules = clip.steps.map((s) => revealSchedule(s, s.ms ?? Math.max(2500, s.say.length * 65)));
  const dist = (BOARD.h * 0.66) / Math.tan(THREE.MathUtils.degToRad(FOV[look.family]) / 2);
  const camOffset = look.family === "play" ? new THREE.Vector3(0, 1.4, dist) : look.family === "studio" ? new THREE.Vector3(0, -0.4, dist) : new THREE.Vector3(0, -0.8, dist);
  const lookAt = new THREE.Vector3();
  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  let lastStep = -1, lastT = -1, lastRevealed: number[] = [];
  const shadowsAllowed = renderer.shadowMap.enabled;
  for (const l of world.lights) if (l instanceof THREE.DirectionalLight) l.castShadow = shadowsAllowed;
  renderer.compile(scene, camera);

  // Adaptív minőség: 1 mp átlag > 22 ms → árnyék ki + pixelarány 1 + részecskék fele; második lépcső: izzás (glow) ki.
  let frames = 0, acc = 0, prev = 0, downgraded = false, level = 0;
  const degrade = () => {
    level++;
    downgraded = true;
    if (level === 1) { renderer.shadowMap.enabled = false; renderer.setPixelRatio(1); quality *= 0.5; }
    if (level === 2) scene.traverse((o) => { if (o instanceof THREE.Sprite || (o instanceof THREE.Points && o !== sparks.points)) o.visible = false; });
  };

  function place(obj: THREE.Object3D, from: { dx?: number; dy?: number; dz?: number; rx?: number; ry?: number; rz?: number; s?: number }, p: number, home: THREE.Vector3) {
    const q = 1 - p;
    obj.position.set(home.x + (from.dx ?? 0) * q, home.y + (from.dy ?? 0) * q, home.z + (from.dz ?? 0) * q);
    obj.rotation.set((from.rx ?? 0) * q, (from.ry ?? 0) * q, (from.rz ?? 0) * q);
    obj.scale.setScalar(1 + ((from.s ?? 1) - 1) * q);
  }

  const homes = boards.map((b) => b.built.items.map((o) => o.position.clone()));

  function render(step: number, t: number, stepMs: number) {
    const now = performance.now();
    if (prev) {
      const dt = now - prev;
      if (dt < 250) { acc += dt; frames++; }
      if (frames >= 60) { if (acc / frames > 22 && level < 2 && t > 2500) degrade(); frames = 0; acc = 0; }
    }
    prev = now;
    const i = Math.min(n - 1, Math.max(0, step));
    const moveP = i > 0 && fx.path !== "same" ? easeInOut(clamp01(t / MOVE_MS)) : 1;
    const from = boards[Math.max(0, i - 1)].anchor, to = boards[i].anchor;
    tmpA.copy(from).lerp(to, moveP);
    // Lassú filmes sodródás a lépésen belül (betolás, enyhe körív) — determinisztikusan t-ből.
    const drift = clamp01(t / Math.max(1500, stepMs));
    const push = look.family === "cinema" ? 1.2 : look.family === "studio" ? 0.6 : 0.4;
    camera.position.copy(tmpA).add(camOffset).add(tmpB.set(Math.sin((i + drift) * 1.3) * 0.5, 0, -drift * push));
    camera.fov = fx.punch && t < 500 ? baseFov - 6 * Math.sin((t / 500) * Math.PI) : baseFov;
    camera.updateProjectionMatrix();
    lookAt.copy(tmpA).add(tmpB.set(0, look.family === "play" ? 0.15 : 0, 0));
    camera.lookAt(lookAt);

    boards.forEach((b, k) => {
      let a = 0;
      if (k === i) a = 1;
      else if (k === i - 1) a = fx.path === "same" ? 1 - clamp01(t / FADE_MS) : 1 - clamp01(t / MOVE_MS) * 0.85;
      else if (fx.path !== "same" && Math.abs(k - i) === 1 && k > i) a = 0.12;
      b.root.visible = a > 0.003;
      if (!b.root.visible) return;
      setOpacity(b.built.base, a);
      const sched = schedules[k];
      b.built.items.forEach((item, j) => {
        // A korábbi tábla elemei teljesen kint vannak; a jelenlegié a kimondott szóhoz időzítve úszik be.
        const local = k < i ? Number.POSITIVE_INFINITY : k > i ? -1 : t - sched[j];
        const p = clamp01(local / (fx.ms ?? 520));
        const e = fx.overshoot ? easeBack(p) : easeOut(p);
        place(item, fx.from, e, homes[k][j]);
        setOpacity(item, (k === i ? clamp01(p * 1.6) : k < i ? 1 : 0) * a);
        const flash = b.flash[j];
        const fp = k === i ? clamp01(local / 600) : 1;
        flash.position.copy(homes[k][j]).setZ(homes[k][j].z - 0.2);
        flash.scale.setScalar(0.5 + fp * 5);
        flash.material.opacity = k === i && local >= 0 && fp < 1 ? (1 - fp) * (look.family === "play" ? 0.7 : 0.35) * a : 0;
      });
      b.built.update?.(t + k * 1000);
    });

    // Részecske-burst az új elemeknél (élő lejátszásnál, előre haladva).
    if (i !== lastStep) lastRevealed = [];
    const sched = schedules[i];
    sched.forEach((at, j) => {
      if (t >= at && !lastRevealed.includes(j) && (fx.burst || clip.steps[i].role === "recap")) {
        lastRevealed.push(j);
        if (lastStep === i && t > lastT && t - at < 400) {
          const pos = tmpB.copy(boards[i].anchor).add(homes[i][j]);
          sparks.emit(pos.clone(), { count: Math.round(28 * quality), color: j % 2 ? variant.palette.accent : variant.palette.accent2, speed: 3.2, life: 0.9, gravity: look.family === "play" ? 4 : 0.5, size: 0.16, spread: 0.4 });
        }
      } else if (t >= at && !lastRevealed.includes(j)) lastRevealed.push(j);
    });
    // Ünneplés az összefoglalónál (1–4.): konfetti-zápor.
    if (look.family === "play" && clip.steps[i].role === "recap" && lastStep === i && lastT < 300 && t >= 300) {
      for (let k = 0; k < 4; k++) sparks.emit(tmpB.copy(boards[i].anchor).add(new THREE.Vector3(-4 + k * 2.6, 3, 0)).clone(), { count: Math.round(50 * quality), color: [variant.palette.accent, variant.palette.accent2, variant.palette.good, variant.palette.glow][k], speed: 5, life: 1.6, gravity: 5, size: 0.2, spread: 0.6, direction: new THREE.Vector3(0, 1, 0), directionality: 0.5 });
    }

    // Átvezető szó (studio / cinema), fénysöprés (a „sweep” áttűnéseknél).
    roleWords.forEach((m) => { m.visible = false; });
    if (look.family !== "play" && i > 0 && t < 1100 && clip.steps[i].role !== clip.steps[i - 1].role) {
      const m = roleWord(clip.steps[i].role), p = t / 1100;
      m.visible = true;
      m.position.copy(boards[i].anchor).add(new THREE.Vector3(0, 0.3, -14 + p * 22));
      (m.material as THREE.MeshBasicMaterial).opacity = Math.sin(p * Math.PI) * 0.9;
    }
    sweep.visible = !!fx.sweep && t < 900;
    if (sweep.visible) { const p = t / 900; sweep.position.copy(boards[i].anchor).add(new THREE.Vector3(-7 + p * 14, 0, 0.6)); (sweep.material as THREE.MeshBasicMaterial).opacity = Math.sin(p * Math.PI) * 0.8; }

    world.update(t + i * 4000);
    sparks.update(lastStep === i && t > lastT ? Math.min(0.05, (t - lastT) / 1000) : 0);
    lastStep = i; lastT = t;
    renderer.render(scene, camera);
  }

  return {
    render,
    resize(width, height) {
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(1, height);
      // Keskeny (álló telefon) képernyőn a tábla is kiférjen: a látómező a szélességhez igazodik.
      const base = FOV[look.family];
      baseFov = camera.aspect < 16 / 9 ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(base) / 2) * ((16 / 9) / camera.aspect))) : base;
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
      sparks.setViewportHeight(height * renderer.getPixelRatio(), camera.fov);
    },
    info: () => ({ tier, quality, downgraded }),
    dispose() {
      disposeObjectTree(scene);
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
  };
}
