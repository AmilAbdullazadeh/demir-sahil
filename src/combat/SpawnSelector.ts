import type { MapDefinition, TeamId, Vec3Tuple } from '../config/map';
import { MATCH_CONFIG } from '../config/match';
import { hasLineOfSight } from '../map/MapValidator';

export interface SpawnActorSnapshot {
  id: string;
  team: TeamId;
  position: Vec3Tuple;
  alive: boolean;
  isPlayer?: boolean;
}

export interface SpawnSelection {
  position: Vec3Tuple;
  lookAt: Vec3Tuple;
  hadLineOfSight: boolean;
}

/**
 * Selects the safest spawn point for a team combatant.
 * Strongly avoids any point with direct line-of-sight to the player (for enemy spawns)
 * or to any living enemy, and avoids overlapping living teammates.
 */
export function selectSafeSpawnPoint(
  team: TeamId,
  map: MapDefinition,
  actors: readonly SpawnActorSnapshot[],
): SpawnSelection {
  const zone = map.spawns.find((s) => s.team === team) ?? map.spawns[0];
  const livingEnemies = actors.filter((a) => a.alive && a.team !== team);
  const livingAllies = actors.filter((a) => a.alive && a.team === team);

  let bestPoint: Vec3Tuple = zone.points[0];
  let bestScore = -Infinity;
  let bestHadLos = false;

  for (const pt of zone.points) {
    const eye: Vec3Tuple = [pt[0], pt[1] + 1.55, pt[2]];

    let seesAnyEnemy = false;
    let seesPlayer = false;
    let nearestEnemyDist = 100;

    for (const enemy of livingEnemies) {
      const dist = Math.hypot(
        pt[0] - enemy.position[0],
        pt[1] - enemy.position[1],
        pt[2] - enemy.position[2],
      );
      if (dist < nearestEnemyDist) nearestEnemyDist = dist;

      const enemyEye: Vec3Tuple = [enemy.position[0], enemy.position[1] + 1.55, enemy.position[2]];
      if (hasLineOfSight(eye, enemyEye, map.blocks)) {
        seesAnyEnemy = true;
        if (enemy.isPlayer) seesPlayer = true;
      }
    }

    let allyCrowdingPenalty = 0;
    for (const ally of livingAllies) {
      const dist = Math.hypot(pt[0] - ally.position[0], pt[2] - ally.position[2]);
      if (dist < MATCH_CONFIG.spawnMinSeparation) {
        allyCrowdingPenalty += 120 * (MATCH_CONFIG.spawnMinSeparation - dist);
      } else if (dist < MATCH_CONFIG.spawnMinSeparation * 2) {
        allyCrowdingPenalty += 12;
      }
    }

    let score = Math.min(45, nearestEnemyDist) * 1.4 - allyCrowdingPenalty;
    if (nearestEnemyDist < MATCH_CONFIG.spawnSafeMinDistance) {
      score -= 220;
    }
    if (seesAnyEnemy) {
      score -= 1000;
    }
    if (seesPlayer) {
      score -= 5000;
    }
    // Slight random tie-breaker so repeated respawns vary cleanly.
    score += Math.random() * 1.5;

    if (score > bestScore) {
      bestScore = score;
      bestPoint = pt;
      bestHadLos = seesAnyEnemy;
    }
  }

  return {
    position: bestPoint,
    lookAt: zone.lookAt,
    hadLineOfSight: bestHadLos,
  };
}
