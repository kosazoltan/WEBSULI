import * as THREE from "three";
import { SlotPool } from "./instancePool";

/**
 * G-15a POOL (kanban #85 K.4/4–5): rocks as InstancedMesh slots. Per size a few pre-built rock shapes ("variants"),
 * each one InstancedMesh with a shared material; a spawned rock takes a slot instead of building geometry + material.
 * Hit flash: the instance colour brightens (the shared material must not flash every rock at once).
 */
export type RockSize = 1 | 2 | 3;

interface Bucket {
  readonly size: RockSize;
  readonly mesh: THREE.InstancedMesh;
  readonly pool: SlotPool;
}

const NORMAL = new THREE.Color(1, 1, 1);
const FLASH = new THREE.Color(2.4, 2.4, 2.4);

export class RockInstances {
  readonly group = new THREE.Group();
  private readonly buckets: Bucket[] = [];
  private readonly bucketById = new Map<number, Bucket>();
  private readonly dummy = new THREE.Object3D();
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpColor = new THREE.Color();
  private readonly dirty = new Set<Bucket>();

  constructor(
    geometry: (size: RockSize, variant: number) => THREE.BufferGeometry,
    material: (size: RockSize) => THREE.Material,
    readonly variants = 3,
    readonly capacity = 24,
  ) {
    for (const size of [3, 2, 1] as const) {
      const mat = material(size);
      for (let v = 0; v < variants; v++) {
        const mesh = new THREE.InstancedMesh(geometry(size, v), mat, capacity);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        // instanceColor must exist before the first compile (USE_INSTANCING_COLOR shader variant).
        for (let i = 0; i < capacity; i++) mesh.setColorAt(i, NORMAL);
        mesh.count = 0;
        mesh.frustumCulled = false; // the base geometry's bounding sphere sits at the origin
        this.group.add(mesh);
        this.buckets.push({ size, mesh, pool: new SlotPool(capacity) });
      }
    }
  }

  has(id: number): boolean {
    return this.bucketById.has(id);
  }

  ids(): IterableIterator<number> {
    return this.bucketById.keys();
  }

  /** Puts the rock into a slot (variant picked from `pick`, the next variant on overflow). `false` = every bucket is full. */
  add(id: number, size: RockSize, pick: number): boolean {
    if (this.bucketById.has(id)) return true;
    const ofSize = this.buckets.filter((b) => b.size === size);
    for (let k = 0; k < ofSize.length; k++) {
      const b = ofSize[(Math.abs(Math.floor(pick)) + k) % ofSize.length];
      const slot = b.pool.acquire(id);
      if (slot === null) continue;
      b.mesh.setColorAt(slot, NORMAL);
      this.bucketById.set(id, b);
      b.mesh.count = b.pool.count;
      this.dirty.add(b);
      return true;
    }
    return false;
  }

  update(id: number, x: number, y: number, rx: number, ry: number, rz: number, flash: boolean): void {
    const b = this.bucketById.get(id);
    if (!b) return;
    const slot = b.pool.slotOf(id) as number;
    this.dummy.position.set(x, y, 0);
    this.dummy.rotation.set(rx, ry, rz);
    this.dummy.updateMatrix();
    b.mesh.setMatrixAt(slot, this.dummy.matrix);
    b.mesh.setColorAt(slot, flash ? FLASH : NORMAL);
    this.dirty.add(b);
  }

  remove(id: number): void {
    const b = this.bucketById.get(id);
    if (!b) return;
    this.bucketById.delete(id);
    const moved = b.pool.release(id);
    if (moved) {
      b.mesh.getMatrixAt(moved.from, this.tmpMatrix);
      b.mesh.setMatrixAt(moved.to, this.tmpMatrix);
      b.mesh.getColorAt(moved.from, this.tmpColor);
      b.mesh.setColorAt(moved.to, this.tmpColor);
    }
    b.mesh.count = b.pool.count;
    this.dirty.add(b);
  }

  /** Uploads the changed instance buffers once per frame. */
  commit(): void {
    for (const b of this.dirty) {
      b.mesh.instanceMatrix.needsUpdate = true;
      if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;
    }
    this.dirty.clear();
  }
}
