import { describe, expect, it } from 'vitest';
import { AnnouncerQueue } from '../audio/AnnouncerQueue';

describe('AnnouncerQueue rules', () => {
  it('dispatches immediately (< 100 ms) when idle and plays only one clip at a time', () => {
    const played: { id: string; latencyMs: number }[] = [];
    const queue = new AnnouncerQueue(
      { onPlay: (item, latencyMs) => played.push({ id: item.id, latencyMs }) },
      2,
      1500,
      1000,
    );

    queue.enqueue({ id: 'kill', text: 'Eliminated!', voiceKey: 'kill_1', priority: 10 }, 100);
    expect(played).toHaveLength(1);
    expect(played[0].latencyMs).toBeLessThan(100);
    expect(queue.getActive()?.id).toBe('kill');

    // Enqueue while active -> goes into pending queue instead of interrupting
    queue.enqueue({ id: 'double', text: 'Double Kill!', voiceKey: 'double_kill', priority: 60 }, 200);
    expect(played).toHaveLength(1);
    expect(queue.getPending()).toHaveLength(1);

    // Advance past clip end -> promotes next clip
    queue.update(1100);
    expect(played).toHaveLength(2);
    expect(played[1].id).toBe('double');
  });

  it('orders Headshot strictly before simultaneous events', () => {
    const played: string[] = [];
    const queue = new AnnouncerQueue(
      { onPlay: (item) => played.push(item.id) },
      2,
      1500,
      900,
    );

    queue.enqueueBatch(
      [
        { id: 'triple', text: 'Triple Kill!', voiceKey: 'triple_kill', priority: 72 },
        { id: 'headshot', text: 'Headshot!', voiceKey: 'headshot', priority: 100 },
      ],
      0,
    );

    expect(played[0]).toBe('headshot');
    queue.update(950);
    expect(played[1]).toBe('triple');
  });

  it('caps pending queue at 2 items and drops stale items older than 1.5 s', () => {
    const played: string[] = [];
    const queue = new AnnouncerQueue(
      { onPlay: (item) => played.push(item.id) },
      2,
      1500,
      2000,
    );

    queue.enqueue({ id: 'active', text: 'A', voiceKey: 'a', priority: 10 }, 0);
    queue.enqueue({ id: 'p1', text: 'P1', voiceKey: 'p1', priority: 40 }, 100);
    queue.enqueue({ id: 'p2', text: 'P2', voiceKey: 'p2', priority: 50 }, 200);
    // Queue is full (2): lower priority ignored
    queue.enqueue({ id: 'low', text: 'Low', voiceKey: 'low', priority: 20 }, 250);
    expect(queue.getPending()).toHaveLength(2);
    expect(queue.getPending().map((x) => x.id)).not.toContain('low');

    // Higher priority replaces lowest queued item
    queue.enqueue({ id: 'high', text: 'High', voiceKey: 'high', priority: 90 }, 300);
    expect(queue.getPending()).toHaveLength(2);
    expect(queue.getPending().map((x) => x.id)).toContain('high');

    // At t = 2050, items enqueued at 200 (age 1850) and 300 (age 1750) are stale (> 1500 ms) and dropped!
    queue.update(2050);
    expect(queue.getPending()).toHaveLength(0);
    expect(played).toEqual(['active']);
  });
});
