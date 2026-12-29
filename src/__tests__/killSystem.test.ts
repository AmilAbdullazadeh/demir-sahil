import { describe, expect, it } from 'vitest';
import { KILL_SYSTEM_CONFIG } from '../config/killSystem';
import { KillTracker } from '../progression/KillTracker';

describe('KillTracker (12 kill events, stars & XP)', () => {
  it('awards ordinary kill (100 XP, white star, random line from 3 options)', () => {
    const tracker = new KillTracker(() => 0.4); // picks index 1: "Hədəf düşdü!"
    const res = tracker.recordKill(
      { victimId: 'b1', weapon: 'qargi', headshot: false, shotId: 1 },
      1000,
    );
    expect(res.events).toEqual(['kill']);
    expect(res.xpGained).toBe(100);
    expect(res.addedStars[0].variant).toBe('white');
    expect(res.announcements[0].text).toBe(KILL_SYSTEM_CONFIG.ordinaryKillLines[1]);
  });

  it('tracks multi-kill chains within 4 s (Double -> Triple -> Storm) and expires outside 4 s', () => {
    const tracker = new KillTracker();
    tracker.recordKill({ victimId: 'b1', weapon: 'qargi', headshot: false }, 1000);
    const k2 = tracker.recordKill({ victimId: 'b2', weapon: 'qargi', headshot: false }, 4900);
    expect(k2.events).toContain('double');
    expect(k2.xpGained).toBe(150); // 100 + 50
    expect(k2.effect).toBe('sparkle');

    const k3 = tracker.recordKill({ victimId: 'b3', weapon: 'qargi', headshot: false }, 8800);
    expect(k3.events).toContain('triple');
    expect(k3.xpGained).toBe(200); // 100 + 100
    expect(k3.effect).toBe('flame');

    const k4 = tracker.recordKill({ victimId: 'b4', weapon: 'qargi', headshot: false }, 12500);
    expect(k4.events).toContain('storm');
    expect(k4.xpGained).toBe(250); // 100 + 150
    expect(k4.effect).toBe('lightning');

    // Outside 4 s window resets multi-kill chain
    const k5 = tracker.recordKill({ victimId: 'b5', weapon: 'qargi', headshot: false }, 17000);
    expect(k5.events).not.toContain('storm');
    expect(k5.events).not.toContain('double');
    // Still streak 5!
    expect(k5.events).toContain('streak5');
    expect(k5.rowIgnited).toBe(true);
    expect(k5.xpGained).toBe(300); // 100 + 200
  });

  it('detects headshot + Marksman (3 consecutive headshots) and places Headshot first in prompts', () => {
    const tracker = new KillTracker();
    const h1 = tracker.recordKill({ victimId: 'b1', weapon: 'qargi', headshot: true }, 1000);
    expect(h1.events).toContain('headshot');
    expect(h1.xpGained).toBe(150); // 100 + 50
    expect(h1.addedStars[0].variant).toBe('gold');

    // Double + Headshot -> Headshot MUST be first prompt
    const h2 = tracker.recordKill({ victimId: 'b2', weapon: 'qargi', headshot: true }, 2000);
    expect(h2.announcements[0].eventId).toBe('headshot');
    expect(h2.announcements[1].eventId).toBe('double');

    // 3rd consecutive headshot triggers Marksman (+150 XP)
    const h3 = tracker.recordKill({ victimId: 'b3', weapon: 'qargi', headshot: true }, 3000);
    expect(h3.events).toContain('marksman');
    expect(h3.xpGained).toBe(100 + 50 + 150 + 100); // kill + hs + marksman + triple
    expect(h3.announcements[0].eventId).toBe('headshot');
    expect(h3.effect).toBe('marksman_merge');

    // Body kill resets consecutive headshot counter
    tracker.recordKill({ victimId: 'b4', weapon: 'qargi', headshot: false }, 9000);
    expect(tracker.getState().consecutiveHeadshots).toBe(0);
  });

  it('detects collateral (1 shot, 2 kills), silent (Qarmaq), explosion (Qumbara), and revenge', () => {
    const tracker = new KillTracker();
    tracker.recordKill({ victimId: 'b1', weapon: 'leylek', headshot: false, shotId: 77 }, 1000);
    const col = tracker.recordKill(
      { victimId: 'b2', weapon: 'leylek', headshot: false, shotId: 77 },
      1001,
    );
    expect(col.events).toContain('collateral');
    expect(col.addedStars).toHaveLength(2);
    expect(col.addedStars[0].variant).toBe('twin');

    const silent = tracker.recordKill({ victimId: 'b3', weapon: 'qarmaq', headshot: false }, 10000);
    expect(silent.events).toContain('silent');
    expect(silent.addedStars[0].variant).toBe('turquoise');
    expect(silent.xpGained).toBe(175);

    const boom = tracker.recordKill({ victimId: 'b4', weapon: 'qumbara', headshot: false }, 20000);
    expect(boom.events).toContain('explosion');
    expect(boom.addedStars[0].variant).toBe('red');
    expect(boom.xpGained).toBe(150);

    // Player dies to 'b5' -> stars shatter & nemesis stored
    const death = tracker.recordPlayerDeath('b5');
    expect(death.shatteredCount).toBeGreaterThan(0);
    expect(tracker.getState().starRow).toHaveLength(0);
    expect(tracker.getState().currentStreak).toBe(0);
    expect(tracker.getState().matchTotalStars).toBe(5); // Preserved for match end screen!

    // Revenge triggers once and clears nemesis
    const rev = tracker.recordKill({ victimId: 'b5', weapon: 'qargi', headshot: false }, 30000);
    expect(rev.events).toContain('revenge');
    expect(rev.addedStars[0].variant).toBe('duotone');
    const rev2 = tracker.recordKill({ victimId: 'b5', weapon: 'qargi', headshot: false }, 40000);
    expect(rev2.events).not.toContain('revenge');
  });

  it('collapses 10 small stars into 1 grand star and awards streak10 (+500 XP)', () => {
    const tracker = new KillTracker();
    let lastResult = null;
    for (let i = 1; i <= 10; i++) {
      lastResult = tracker.recordKill(
        { victimId: `b${i}`, weapon: 'qargi', headshot: false },
        i * 6000,
      );
    }
    expect(lastResult?.events).toContain('streak10');
    expect(lastResult?.xpGained).toBe(600); // 100 + 500
    expect(lastResult?.collapsedToGrandStar).toBe(true);
    expect(tracker.getState().grandStars).toBe(1);
    expect(tracker.getState().starRow).toHaveLength(0);
    expect(tracker.getState().matchTotalStars).toBe(10);
  });
});
