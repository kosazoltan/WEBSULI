/**
 * G-15a POOL (kanban #85 K.4/4–5): pure allocators for instanced / pooled rendering.
 * No THREE import here so the bookkeeping is unit-testable in node.
 */

/** Dense slot allocator: live ids occupy slots 0..count-1, release swaps the last slot into the hole. */
export class SlotPool {
  private readonly slotById = new Map<number, number>();
  private readonly idBySlot: number[] = [];

  constructor(readonly capacity: number) {}

  get count(): number {
    return this.idBySlot.length;
  }

  has(id: number): boolean {
    return this.slotById.has(id);
  }

  slotOf(id: number): number | undefined {
    return this.slotById.get(id);
  }

  ids(): readonly number[] {
    return this.idBySlot;
  }

  /** The id's slot (idempotent), or `null` when the pool is full. */
  acquire(id: number): number | null {
    const have = this.slotById.get(id);
    if (have !== undefined) return have;
    if (this.idBySlot.length >= this.capacity) return null;
    const slot = this.idBySlot.length;
    this.idBySlot.push(id);
    this.slotById.set(id, slot);
    return slot;
  }

  /** Frees the id's slot. Returns the move the caller must mirror in its instance buffers (last slot → freed slot). */
  release(id: number): { id: number; from: number; to: number } | null {
    const slot = this.slotById.get(id);
    if (slot === undefined) return null;
    this.slotById.delete(id);
    const last = this.idBySlot.length - 1;
    const lastId = this.idBySlot.pop() as number;
    if (slot === last) return null;
    this.idBySlot[slot] = lastId;
    this.slotById.set(lastId, slot);
    return { id: lastId, from: last, to: slot };
  }
}

/** Object free list: `take` reuses a released object before creating a new one. */
export class FreeList<T> {
  private readonly free: T[] = [];
  private readonly freeSet = new Set<T>();
  private made = 0;

  constructor(private readonly create: () => T) {}

  get created(): number {
    return this.made;
  }

  get available(): number {
    return this.free.length;
  }

  take(): T {
    const reused = this.free.pop();
    if (reused !== undefined) {
      this.freeSet.delete(reused);
      return reused;
    }
    this.made += 1;
    return this.create();
  }

  give(item: T): void {
    if (this.freeSet.has(item)) return;
    this.freeSet.add(item);
    this.free.push(item);
  }
}
