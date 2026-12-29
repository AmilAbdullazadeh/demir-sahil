import { KILL_SYSTEM_CONFIG } from '../config/killSystem';

export interface QueuedAnnouncement {
  id: string;
  text: string;
  voiceKey: string;
  priority: number;
  enqueuedAtMs: number;
  durationMs?: number;
  xpDelta?: number;
}

export interface AnnouncerPlayCallback {
  onPlay: (item: QueuedAnnouncement, latencyMs: number) => void;
  onFinish?: (item: QueuedAnnouncement) => void;
}

/**
 * Deterministic, testable announcer queue enforcing:
 * - Only one clip plays at a time
 * - At most 2 items wait in the queue
 * - Any queued item older than 1.5 s is dropped
 * - Headshot always precedes simultaneous events (via priority ordering)
 * - Immediate dispatch (< 100 ms, typically 0 ms) when idle
 */
export class AnnouncerQueue {
  private readonly queue: QueuedAnnouncement[] = [];
  private active: QueuedAnnouncement | null = null;
  private activeEndMs = 0;

  constructor(
    private readonly callbacks: AnnouncerPlayCallback,
    private readonly maxQueueSize: number = KILL_SYSTEM_CONFIG.announcerMaxQueueSize,
    private readonly staleMs: number = KILL_SYSTEM_CONFIG.announcerStaleMs,
    private readonly defaultDurationMs: number = KILL_SYSTEM_CONFIG.announcerDefaultClipMs,
  ) {}

  public getActive(): QueuedAnnouncement | null {
    return this.active;
  }

  public getPending(): readonly QueuedAnnouncement[] {
    return this.queue;
  }

  public enqueue(
    item: Omit<QueuedAnnouncement, 'enqueuedAtMs'>,
    nowMs: number,
  ): void {
    this.enqueueBatch([item], nowMs);
  }

  /**
   * Enqueues one or more simultaneous announcements. Items are ordered by priority
   * descending so `headshot` (100) always plays ahead of other events on the same kill.
   */
  public enqueueBatch(
    items: readonly Omit<QueuedAnnouncement, 'enqueuedAtMs'>[],
    nowMs: number,
  ): void {
    if (items.length === 0) return;

    this.pruneStale(nowMs);
    this.finishIfExpired(nowMs);

    const sorted = [...items].sort((a, b) => b.priority - a.priority);
    const wrapped: QueuedAnnouncement[] = sorted.map((it) => ({
      ...it,
      enqueuedAtMs: nowMs,
    }));

    // If idle, immediately dispatch the highest-priority item (e.g. Headshot!).
    let startIdx = 0;
    if (!this.active) {
      this.startItem(wrapped[0], nowMs);
      startIdx = 1;
    }

    for (let i = startIdx; i < wrapped.length; i++) {
      this.pushToQueue(wrapped[i]);
    }
  }

  public update(nowMs: number): void {
    this.pruneStale(nowMs);
    this.finishIfExpired(nowMs);

    if (!this.active && this.queue.length > 0) {
      const next = this.queue.shift()!;
      this.startItem(next, nowMs);
    }
  }

  public clear(): void {
    this.queue.length = 0;
    this.active = null;
    this.activeEndMs = 0;
  }

  private pushToQueue(item: QueuedAnnouncement): void {
    if (this.queue.length < this.maxQueueSize) {
      this.queue.push(item);
      this.queue.sort((a, b) => b.priority - a.priority || a.enqueuedAtMs - b.enqueuedAtMs);
      return;
    }

    // Queue full (max 2): only replace the lowest-priority queued item if the new one is higher.
    let lowestIdx = 0;
    for (let i = 1; i < this.queue.length; i++) {
      if (this.queue[i].priority < this.queue[lowestIdx].priority) {
        lowestIdx = i;
      }
    }
    if (item.priority > this.queue[lowestIdx].priority) {
      this.queue[lowestIdx] = item;
      this.queue.sort((a, b) => b.priority - a.priority || a.enqueuedAtMs - b.enqueuedAtMs);
    }
  }

  private pruneStale(nowMs: number): void {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      if (nowMs - this.queue[i].enqueuedAtMs > this.staleMs) {
        this.queue.splice(i, 1);
      }
    }
  }

  private finishIfExpired(nowMs: number): void {
    if (this.active && nowMs >= this.activeEndMs) {
      const done = this.active;
      this.active = null;
      this.callbacks.onFinish?.(done);
    }
  }

  private startItem(item: QueuedAnnouncement, nowMs: number): void {
    this.active = item;
    this.activeEndMs = nowMs + (item.durationMs ?? this.defaultDurationMs);
    const latencyMs = Math.max(0, nowMs - item.enqueuedAtMs);
    this.callbacks.onPlay(item, latencyMs);
  }
}
