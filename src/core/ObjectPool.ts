export interface PoolItem {
  active: boolean;
}

/**
 * Fixed-capacity reusable object pool to avoid GC spikes during firefights.
 */
export class ObjectPool<T extends PoolItem> {
  private readonly items: T[] = [];
  private cursor = 0;

  constructor(
    private readonly capacityCount: number,
    factory: (index: number) => T,
    private readonly onRelease?: (item: T) => void,
  ) {
    for (let i = 0; i < capacityCount; i++) {
      const item = factory(i);
      item.active = false;
      this.items.push(item);
    }
  }

  public get capacity(): number {
    return this.capacityCount;
  }

  public get activeCount(): number {
    let count = 0;
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].active) count++;
    }
    return count;
  }

  /**
   * Acquires an inactive slot, or recycles the oldest slot if the pool is full.
   */
  public acquire(): T {
    for (let i = 0; i < this.items.length; i++) {
      const idx = (this.cursor + i) % this.items.length;
      const item = this.items[idx];
      if (!item.active) {
        item.active = true;
        this.cursor = (idx + 1) % this.items.length;
        return item;
      }
    }
    const recycled = this.items[this.cursor];
    this.onRelease?.(recycled);
    recycled.active = true;
    this.cursor = (this.cursor + 1) % this.items.length;
    return recycled;
  }

  public release(item: T): void {
    if (!item.active) return;
    item.active = false;
    this.onRelease?.(item);
  }

  public releaseAll(): void {
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].active) {
        this.release(this.items[i]);
      }
    }
  }

  public forEachActive(callback: (item: T) => void): void {
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      if (item.active) callback(item);
    }
  }
}
