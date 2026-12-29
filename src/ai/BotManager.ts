import * as THREE from 'three';
import type { MiniMapEntity } from '../combat/CombatTypes';
import { PLAYER_ID } from '../combat/MatchManager';
import { selectSafeSpawnPoint, type SpawnActorSnapshot } from '../combat/SpawnSelector';
import { CHARACTER_ORDER, type CharacterId } from '../config/characters';
import { getHeadgearById } from '../config/headgear';
import type { MapDefinition, TeamId, Vec3Tuple } from '../config/map';
import {
  BOT_CONFIG,
  BOT_DIFFICULTY,
  BOT_NAMES_ALPHA,
  BOT_NAMES_BRAVO,
  MATCH_CONFIG,
  type BotDifficultySpec,
  type DifficultyId,
} from '../config/match';
import { WEAPONS, type HitZone, type WeaponId } from '../config/weapons';
import { hasLineOfSight } from '../map/MapValidator';
import { computeSpreadDirection } from '../weapons/Ballistics';
import type { TracerPool } from '../weapons/TracerPool';
import { BotEntity, createSharedBotAssets, type SharedBotAssets } from './BotEntity';
import type { NavMeshManager } from './NavMeshManager';

export interface PlayerTargetSnapshot {
  position: THREE.Vector3;
  yaw: number;
  alive: boolean;
  protected: boolean;
}

export interface BotHitPlayerEvent {
  attackerId: string;
  attackerName: string;
  attackerTeam: TeamId;
  attackerPos: THREE.Vector3;
  weapon: WeaponId;
  damage: number;
  headshot: boolean;
}

export interface BotKillEvent {
  killerId: string;
  killerName: string;
  killerTeam: TeamId;
  victimId: string;
  victimName: string;
  victimTeam: TeamId;
  weapon: WeaponId;
  headshot: boolean;
}

export interface BotManagerCallbacks {
  onPlayerDamaged: (ev: BotHitPlayerEvent) => void;
  onBotKilled: (ev: BotKillEvent) => void;
  onBotRespawnState: (botId: string, alive: boolean) => void;
  onBotFired?: (worldPos: THREE.Vector3, weaponId: WeaponId) => void;
  onBotThrowGrenade?: (origin: THREE.Vector3, direction: THREE.Vector3, bot: BotEntity) => void;
  onBotMelee?: (attacker: BotEntity, targetId: string, damage: number) => void;
}

export interface BotDamageResult {
  applied: boolean;
  blockedByProtection: boolean;
  killed: boolean;
  remainingHp: number;
  botName: string;
  botTeam: TeamId;
  headWorldPos: THREE.Vector3;
}

interface LivingTarget {
  id: string;
  team: TeamId;
  position: THREE.Vector3;
  eyePos: THREE.Vector3;
  isPlayer: boolean;
}

/**
 * Coordinates all ally and enemy bots: Recast NavMesh pathing, LOS vision,
 * reaction times, opening-shot inaccuracy, sound reactions, reload hiding,
 * sniper scope glint, respawn safety, and bot-vs-bot / bot-vs-player firefights.
 */
export class BotManager {
  private readonly group = new THREE.Group();
  private readonly assets: SharedBotAssets;
  private readonly bots: BotEntity[] = [];
  private readonly botMap = new Map<string, BotEntity>();
  private readonly hitMeshes: THREE.Mesh[] = [];
  private difficulty: DifficultyId = 'medium';

  private readonly tmpEyeA = new THREE.Vector3();
  private readonly tmpEyeB = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpMuzzle = new THREE.Vector3();
  private readonly tmpEnd = new THREE.Vector3();
  private readonly tmpBotFwd = new THREE.Vector3();
  private readonly tmpStrafePos = new THREE.Vector3();
  private readonly tmpShotVec = new THREE.Vector3();
  private readonly tmpPlayerEye = new THREE.Vector3();
  private readonly tmpCandEye = new THREE.Vector3();
  private readonly tmpBestPos = new THREE.Vector3();
  private readonly tmpBestEye = new THREE.Vector3();
  private readonly tmpGoalVec = new THREE.Vector3();

  constructor(
    private readonly map: MapDefinition,
    private readonly navMesh: NavMeshManager,
    private readonly scene: THREE.Scene,
    private readonly tracerPool: TracerPool,
    private readonly callbacks: BotManagerCallbacks,
  ) {
    this.group.name = 'bots-layer';
    this.assets = createSharedBotAssets();
    this.scene.add(this.group);
  }

  public spawnRoster(
    alliesCount: number,
    enemiesCount: number,
    difficulty: DifficultyId,
    playerCharacterId: CharacterId = 'ayla',
  ): BotEntity[] {
    this.clearRoster();
    this.difficulty = difficulty;

    const alphaCycle: CharacterId[] = [
      ...CHARACTER_ORDER.filter((c) => c !== playerCharacterId),
      playerCharacterId,
    ];
    const bravoCycle: readonly CharacterId[] = CHARACTER_ORDER;

    const createTeam = (
      team: TeamId,
      count: number,
      names: readonly string[],
      cycle: readonly CharacterId[],
    ) => {
      for (let i = 0; i < count; i++) {
        const role = i === 0 ? 'sniper' : 'assault';
        const id = `bot-${team}-${i + 1}`;
        const name = names[i % names.length];
        const charId = cycle[i % cycle.length];
        const primaryWeapon: WeaponId =
          role === 'sniper' ? 'leylek' : i % 2 === 0 ? 'burulgan' : 'qargi';
        const headgear = role === 'sniper' || i === 1 ? 'red_beret' : 'helmet';
        const bot = new BotEntity(id, name, team, role, this.assets, charId, primaryWeapon, headgear);
        this.bots.push(bot);
        this.botMap.set(id, bot);
        this.hitMeshes.push(...bot.hitMeshes);
        this.group.add(bot.root);
      }
    };

    createTeam('alpha', alliesCount, BOT_NAMES_ALPHA, alphaCycle);
    createTeam('bravo', enemiesCount, BOT_NAMES_BRAVO, bravoCycle);

    // Assign safe initial positions without mutual overlap
    for (const bot of this.bots) {
      const sel = selectSafeSpawnPoint(bot.team, this.map, this.buildActorSnapshots(null));
      bot.resetAtSpawn(sel.position, sel.lookAt);
      this.assignPatrolDestination(bot);
    }

    return [...this.bots];
  }

  public clearRoster(): void {
    for (const bot of this.bots) {
      this.group.remove(bot.root);
      bot.dispose();
    }
    this.bots.length = 0;
    this.botMap.clear();
    this.hitMeshes.length = 0;
  }

  public getBots(): readonly BotEntity[] {
    return this.bots;
  }

  public getBot(id: string): BotEntity | undefined {
    return this.botMap.get(id);
  }

  public getHitMeshes(): THREE.Mesh[] {
    return this.hitMeshes;
  }

  public getActiveCount(): { total: number; alive: number } {
    let alive = 0;
    for (const b of this.bots) {
      if (b.alive) alive++;
    }
    return { total: this.bots.length, alive };
  }

  public getMiniMapEntities(): MiniMapEntity[] {
    return this.bots.map((b) => ({
      x: b.root.position.x,
      z: b.root.position.z,
      yaw: b.yaw,
      team: b.team,
      isPlayer: false,
      isSniper: b.role === 'sniper',
      alive: b.alive,
      revealed: b.minimapRevealTimer > 0,
    }));
  }

  /**
   * Notifies bots of a loud gunshot or explosion so nearby unengaged enemies
   * turn and navigate to investigate.
   */
  public notifyGunshot(origin: THREE.Vector3, shooterTeam: TeamId): void {
    const diff = BOT_DIFFICULTY[this.difficulty];
    for (const bot of this.bots) {
      if (!bot.alive || bot.team === shooterTeam) continue;
      const dist = bot.root.position.distanceTo(origin);
      if (dist > diff.hearRadius) continue;
      bot.minimapRevealTimer = Math.max(bot.minimapRevealTimer, 0.25);

      if (bot.state === 'patrol' || bot.state === 'investigate') {
        bot.state = 'investigate';
        bot.investigateTimer = BOT_CONFIG.investigateDuration;
        this.requestPath(bot, origin);
      }
    }
  }

  public applyDamageToBot(
    botId: string,
    damage: number,
    zone: HitZone,
    attackerPos: THREE.Vector3,
    attackerTeam: TeamId,
  ): BotDamageResult {
    const bot = this.botMap.get(botId);
    const headWorldPos = new THREE.Vector3();
    if (!bot || !bot.alive) {
      return {
        applied: false,
        blockedByProtection: false,
        killed: false,
        remainingHp: 0,
        botName: '',
        botTeam: 'bravo',
        headWorldPos,
      };
    }

    if (bot.spawnProtectionTimer > 0) {
      return {
        applied: false,
        blockedByProtection: true,
        killed: false,
        remainingHp: bot.hp,
        botName: bot.name,
        botTeam: bot.team,
        headWorldPos,
      };
    }

    // Apply tactical headgear headshot mitigation (matching player Kaska / Beret mechanics!)
    let finalDamage = damage;
    if (zone === 'head') {
      const gear = getHeadgearById(bot.headgearId);
      finalDamage = Math.max(1, Math.round(finalDamage * gear.headshotDamageMultiplier));
      if (bot.headgearCharges > 0) {
        bot.headgearCharges -= 1;
        finalDamage = Math.max(1, Math.round(finalDamage * gear.headshotBlockFactor));
      }
    }

    bot.headMesh.getWorldPosition(headWorldPos);
    bot.hp = Math.max(0, bot.hp - finalDamage);
    bot.hitFlashTimer = 0.14;
    bot.minimapRevealTimer = BOT_CONFIG.minimapRevealDuration;

    // Alert bot toward attacker if still alive
    if (bot.hp > 0 && bot.team !== attackerTeam) {
      const dx = attackerPos.x - bot.root.position.x;
      const dz = attackerPos.z - bot.root.position.z;
      bot.yaw = Math.atan2(dx, dz);
      bot.lastSeenPos = attackerPos.clone();
      bot.lastSeenTimer = BOT_CONFIG.lastSeenDuration;
      if (Math.random() < 0.22) {
        bot.triggerJump();
      }
      if (bot.hp < bot.maxHp * BOT_CONFIG.coverSeekHpRatio && bot.state !== 'reload_hide') {
        bot.state = 'seek_cover';
        this.moveBotToCover(bot, attackerPos);
      } else if (bot.state === 'patrol') {
        bot.state = 'investigate';
        bot.investigateTimer = BOT_CONFIG.investigateDuration;
        this.requestPath(bot, attackerPos);
      }
    }

    const killed = bot.hp <= 0;
    if (killed) {
      this.killBot(bot, zone === 'head', false, attackerPos);
    }

    return {
      applied: true,
      blockedByProtection: false,
      killed,
      remainingHp: bot.hp,
      botName: bot.name,
      botTeam: bot.team,
      headWorldPos,
    };
  }

  public update(dt: number, player: PlayerTargetSnapshot): void {
    const diff = BOT_DIFFICULTY[this.difficulty];
    const nowSec = performance.now() * 0.001;

    for (const bot of this.bots) {
      if (bot.minimapRevealTimer > 0) {
        bot.minimapRevealTimer = Math.max(0, bot.minimapRevealTimer - dt);
      }

      if (!bot.alive) {
        bot.respawnTimer -= dt;
        bot.updateVisuals(dt, 0);
        if (bot.respawnTimer <= 0) {
          const sel = selectSafeSpawnPoint(bot.team, this.map, this.buildActorSnapshots(player));
          bot.resetAtSpawn(sel.position, sel.lookAt);
          this.assignPatrolDestination(bot);
          this.callbacks.onBotRespawnState(bot.id, true);
        }
        continue;
      }

      if (bot.spawnProtectionTimer > 0) {
        bot.spawnProtectionTimer = Math.max(0, bot.spawnProtectionTimer - dt);
      }
      if (bot.fireCooldown > 0) bot.fireCooldown = Math.max(0, bot.fireCooldown - dt);
      if (bot.repathTimer > 0) bot.repathTimer = Math.max(0, bot.repathTimer - dt);

      // Handle reload timer
      if (bot.reloadTimer > 0) {
        bot.reloadTimer -= dt;
        if (bot.reloadTimer <= 0) {
          bot.reloadTimer = 0;
          bot.magAmmo = WEAPONS[bot.weaponId].magSize;
          if (bot.weaponId === bot.primaryWeaponId) {
            bot.primaryMagAmmo = bot.magAmmo;
          } else if (bot.weaponId === 'caxmaq') {
            bot.pistolMagAmmo = bot.magAmmo;
          }
          bot.state = bot.currentEnemyId ? 'engage' : 'patrol';
        }
      }
      if (bot.crouchTimer > 0) {
        bot.crouchTimer = Math.max(0, bot.crouchTimer - dt);
        if (bot.crouchTimer <= 0 && bot.state !== 'reload_hide') {
          bot.isCrouching = false;
        }
      }
      // Return from temporary grenade weapon back to primary cleanly
      if (
        bot.weaponId === 'qumbara' &&
        bot.throwAnimTimer <= 0 &&
        bot.reloadTimer <= 0
      ) {
        bot.setActiveWeapon(bot.primaryWeaponId);
      }

      // Vision check against opposing living combatants
      const visibleTarget = this.findVisibleEnemy(bot, player, diff);

      if (
        bot.weaponId === 'qarmaq' &&
        bot.meleeAnimTimer <= 0 &&
        (!visibleTarget || bot.root.position.distanceTo(visibleTarget.position) > 3.2)
      ) {
        bot.setActiveWeapon(bot.primaryWeaponId);
      }

      if (visibleTarget) {
        if (bot.team === 'bravo') {
          bot.minimapRevealTimer = Math.max(bot.minimapRevealTimer, 0.35);
        }
        if (bot.currentEnemyId !== visibleTarget.id) {
          bot.currentEnemyId = visibleTarget.id;
          bot.reactionTimer = diff.reactionMs / 1000;
          bot.shotsAtCurrentTarget = 0;
          bot.burstTimer = this.randRange(diff.burstMin, diff.burstMax);
          bot.burstPauseTimer = 0;
        }
        bot.lastSeenPos = visibleTarget.position.clone();
        bot.lastSeenTimer = BOT_CONFIG.lastSeenDuration;

        if (bot.reloadTimer > 0) {
          bot.state = 'reload_hide';
        } else if (
          bot.hp < bot.maxHp * BOT_CONFIG.coverSeekHpRatio &&
          bot.state !== 'seek_cover'
        ) {
          bot.state = 'seek_cover';
          this.moveBotToCover(bot, visibleTarget.position);
        } else if (bot.state !== 'seek_cover') {
          bot.state = 'engage';
        }
      } else if (bot.currentEnemyId) {
        // Target disappeared behind cover: remember last seen position
        bot.lastSeenTimer -= dt;
        if (bot.lastSeenTimer <= 0) {
          bot.currentEnemyId = null;
          bot.lastSeenPos = null;
          bot.state = 'patrol';
          this.assignPatrolDestination(bot);
        } else if (bot.state === 'engage' && bot.lastSeenPos) {
          bot.state = 'investigate';
          bot.investigateTimer = BOT_CONFIG.investigateDuration;
          this.requestPath(bot, bot.lastSeenPos);
        }
      }

      // Execute current AI state movement & combat
      let movedSpeed = 0;
      const outOfCombat =
        bot.state === 'patrol' || bot.state === 'seek_cover' || bot.state === 'investigate';
      bot.isSprinting = outOfCombat && !bot.isCrouching && bot.jumpY <= 0.02;
      const baseSpeed =
        BOT_CONFIG.moveSpeed *
        diff.speedScale *
        (bot.isSprinting ? 1.18 : 1.0) *
        (bot.isCrouching ? 0.68 : 1.0) *
        (bot.role === 'sniper' && bot.state === 'engage' ? 0.55 : 1.0);
      const moveSpeed = baseSpeed;

      if (bot.state === 'engage' && visibleTarget) {
        // Turn toward visible enemy
        const desiredYaw = Math.atan2(
          visibleTarget.position.x - bot.root.position.x,
          visibleTarget.position.z - bot.root.position.z,
        );
        bot.yaw = lerpAngle(bot.yaw, desiredYaw, Math.min(1, dt * 10));

        // Tactical crouching at medium/long range for tighter accuracy
        const dist = bot.root.position.distanceTo(visibleTarget.position);
        if (dist > 18 && !bot.isCrouching && bot.crouchTimer <= 0 && Math.random() < dt * 0.45) {
          bot.isCrouching = true;
          bot.crouchTimer = 1.6 + Math.random() * 1.4;
        }
        // Occasional tactical hop/jump-peek while advancing or strafing
        if (
          dist > 6 &&
          dist < 28 &&
          bot.role === 'assault' &&
          bot.jumpCooldown <= 0 &&
          Math.random() < dt * 0.14
        ) {
          bot.triggerJump();
        }

        // Subtle combat strafe so bots don't stand completely frozen
        bot.strafeTimer -= dt;
        if (bot.strafeTimer <= 0) {
          bot.strafeTimer = this.randRange(BOT_CONFIG.strafeIntervalMin, BOT_CONFIG.strafeIntervalMax);
          bot.strafeDir = Math.random() < 0.5 ? -1 : 1;
        }
        if (dist > 6 && dist < 34 && bot.role === 'assault') {
          const sx = Math.cos(bot.yaw) * bot.strafeDir * moveSpeed * 0.45 * dt;
          const sz = -Math.sin(bot.yaw) * bot.strafeDir * moveSpeed * 0.45 * dt;
          this.tmpStrafePos.set(
            bot.root.position.x + sx,
            bot.root.position.y,
            bot.root.position.z + sz,
          );
          const snapped = this.navMesh.findNearestPoint(this.tmpStrafePos);
          if (snapped && snapped.distanceTo(bot.root.position) < 0.7) {
            bot.root.position.copy(snapped);
            movedSpeed = moveSpeed * 0.45;
          }
        }

        // Point-blank melee slash with QARMAQ (Kukri)
        if (dist < 2.3 && bot.fireCooldown <= 0 && bot.meleeAnimTimer <= 0) {
          bot.setActiveWeapon('qarmaq');
          bot.meleeAnimTimer = bot.meleeAnimDuration;
          bot.fireCooldown = 0.65;
          this.callbacks.onBotMelee?.(bot, visibleTarget.id, WEAPONS.qarmaq.damage);
        } else if (
          // Tactical grenade throw (QUMBARA) at mid-range
          dist >= 9 &&
          dist <= 22 &&
          bot.grenadesRemaining > 0 &&
          bot.grenadeCooldown <= 0 &&
          bot.throwAnimTimer <= 0 &&
          this.callbacks.onBotThrowGrenade &&
          Math.random() < dt * 0.22
        ) {
          bot.grenadesRemaining -= 1;
          bot.grenadeCooldown = 8.0;
          bot.setActiveWeapon('qumbara');
          bot.throwAnimTimer = bot.throwAnimDuration;
          bot.fireCooldown = 0.75;
          const origin = bot.getEyePosition(new THREE.Vector3());
          const dir = visibleTarget.eyePos.clone().sub(origin).normalize();
          dir.y += 0.14;
          dir.normalize();
          this.callbacks.onBotThrowGrenade(origin, dir, bot);
        } else if (bot.reactionTimer > 0) {
          bot.reactionTimer -= dt;
        } else if (bot.reloadTimer <= 0 && bot.throwAnimTimer <= 0 && bot.meleeAnimTimer <= 0) {
          this.tryBotFire(bot, visibleTarget, diff, dt);
        }
      } else if (bot.state === 'seek_cover' || bot.state === 'reload_hide') {
        movedSpeed = this.followPath(bot, moveSpeed, dt);
        if (bot.pathIndex >= bot.path.length || bot.state === 'reload_hide') {
          bot.isCrouching = true;
          bot.crouchTimer = 1.4;
        }
        if (bot.reloadTimer <= 0 && bot.magAmmo <= 0) {
          bot.reloadTimer = WEAPONS[bot.weaponId].reloadTime;
        }
        if (bot.pathIndex >= bot.path.length && bot.reloadTimer <= 0) {
          bot.isCrouching = false;
          bot.state = visibleTarget ? 'engage' : 'patrol';
          if (!visibleTarget) this.assignPatrolDestination(bot);
        }
      } else if (bot.state === 'investigate') {
        movedSpeed = this.followPath(bot, moveSpeed * 0.92, dt);
        bot.investigateTimer -= dt;
        if (bot.pathIndex >= bot.path.length) {
          bot.yaw += Math.sin(nowSec * 2.2) * dt * 1.1;
        }
        if (bot.investigateTimer <= 0) {
          bot.state = 'patrol';
          this.assignPatrolDestination(bot);
        }
      } else {
        // Patrol along NavMesh waypoints (switch back to primary weapon if holding pistol)
        if (bot.weaponId !== bot.primaryWeaponId && bot.throwAnimTimer <= 0 && bot.meleeAnimTimer <= 0) {
          bot.setActiveWeapon(bot.primaryWeaponId);
        }
        if (bot.weaponId === bot.primaryWeaponId && bot.magAmmo < WEAPONS[bot.primaryWeaponId].magSize * 0.35 && bot.reloadTimer <= 0) {
          bot.reloadTimer = WEAPONS[bot.primaryWeaponId].reloadTime;
        }
        movedSpeed = this.followPath(bot, moveSpeed * 0.92, dt);
        if (bot.jumpCooldown <= 0 && movedSpeed > 3.5 && Math.random() < dt * 0.08) {
          bot.triggerJump();
        }
        if (bot.pathIndex >= bot.path.length) {
          this.assignPatrolDestination(bot);
        }
      }

      // Stuck recovery guard
      bot.stuckCheckTimer += dt;
      if (bot.stuckCheckTimer >= BOT_CONFIG.stuckCheckInterval) {
        bot.stuckCheckTimer = 0;
        if (
          bot.state !== 'engage' &&
          bot.pathIndex < bot.path.length &&
          bot.root.position.distanceTo(bot.lastStuckPos) < BOT_CONFIG.stuckMinDistance
        ) {
          this.assignPatrolDestination(bot);
        }
        bot.lastStuckPos.copy(bot.root.position);
      }

      // Distant enemy sniper optic glint
      if (bot.glintMesh) {
        const distToPlayer = bot.root.position.distanceTo(player.position);
        if (player.alive && distToPlayer > BOT_CONFIG.sniperGlintMinDistance) {
          const bEye = bot.getEyePosition(this.tmpEyeA);
          const pEye = this.tmpEyeB.set(player.position.x, player.position.y + 1.55, player.position.z);
          const toPlayer = this.tmpDir.subVectors(pEye, bEye).normalize();
          this.tmpBotFwd.set(Math.sin(bot.yaw), 0, Math.cos(bot.yaw));
          const aimingToward = toPlayer.dot(this.tmpBotFwd) > 0.72;
          const canSee =
            aimingToward &&
            hasLineOfSight(
              [bEye.x, bEye.y, bEye.z],
              [pEye.x, pEye.y, pEye.z],
              this.map.blocks,
            );
          bot.glintMesh.visible = canSee;
          if (canSee) {
            const pulse = 0.85 + Math.sin(nowSec * 14) * 0.35;
            bot.glintMesh.scale.setScalar(pulse);
            bot.glintMesh.lookAt(pEye);
          }
        } else {
          bot.glintMesh.visible = false;
        }
      }

      bot.updateVisuals(dt, movedSpeed);
      if (bot.consumeJustLanded()) {
        this.tracerPool.spawnSurfaceImpact(bot.root.position, new THREE.Vector3(0, 1, 0), 'salt', false);
      }
    }
  }

  public dispose(): void {
    this.clearRoster();
    this.group.parent?.remove(this.group);
    this.assets.dispose();
  }

  private killBot(
    bot: BotEntity,
    headshot: boolean,
    meleeKnockback = false,
    impactFromPos?: THREE.Vector3,
  ): void {
    bot.alive = false;
    bot.hp = 0;
    bot.respawnTimer = MATCH_CONFIG.respawnDelaySeconds;
    bot.spawnProtectionTimer = 0;
    bot.triggerDeath(headshot, meleeKnockback, impactFromPos);
    this.callbacks.onBotRespawnState(bot.id, false);
  }

  private findVisibleEnemy(
    bot: BotEntity,
    player: PlayerTargetSnapshot,
    diff: BotDifficultySpec,
  ): LivingTarget | null {
    const maxRange = bot.role === 'sniper' ? diff.sniperSightRange : diff.sightRange;
    const minCos = Math.cos((BOT_CONFIG.fovHalfDeg * Math.PI) / 180);
    const botEye = bot.getEyePosition(this.tmpEyeA);
    this.tmpBotFwd.set(Math.sin(bot.yaw), 0, Math.cos(bot.yaw));

    let best: LivingTarget | null = null;
    let bestDist = maxRange;

    const consider = (
      id: string,
      team: TeamId,
      position: THREE.Vector3,
      eyePos: THREE.Vector3,
      isPlayer: boolean,
    ) => {
      const dist = botEye.distanceTo(eyePos);
      if (dist >= bestDist) return;

      const toCand = this.tmpDir.subVectors(eyePos, botEye).normalize();
      // Within close 5 m hearing/proximity radius bots notice quickly even behind angle.
      if (dist > 5.0 && toCand.dot(this.tmpBotFwd) < minCos) return;

      if (
        !hasLineOfSight(
          [botEye.x, botEye.y, botEye.z],
          [eyePos.x, eyePos.y, eyePos.z],
          this.map.blocks,
        )
      ) {
        return;
      }

      bestDist = dist;
      this.tmpBestPos.copy(position);
      this.tmpBestEye.copy(eyePos);
      best = {
        id,
        team,
        position: this.tmpBestPos,
        eyePos: this.tmpBestEye,
        isPlayer,
      };
    };

    if (bot.team === 'bravo' && player.alive) {
      this.tmpPlayerEye.set(player.position.x, player.position.y + 1.5, player.position.z);
      consider(PLAYER_ID, 'alpha', player.position, this.tmpPlayerEye, true);
    }

    for (const other of this.bots) {
      if (!other.alive || other.team === bot.team || other.id === bot.id) continue;
      this.tmpCandEye.set(
        other.root.position.x,
        other.root.position.y + BOT_CONFIG.eyeHeight,
        other.root.position.z,
      );
      consider(other.id, other.team, other.root.position, this.tmpCandEye, false);
    }

    return best;
  }

  private tryBotFire(
    bot: BotEntity,
    target: LivingTarget,
    diff: BotDifficultySpec,
    dt: number,
  ): void {
    const cfg = WEAPONS[bot.weaponId];

    // Burst pacing for assault rifles
    if (bot.role === 'assault') {
      if (bot.burstPauseTimer > 0) {
        bot.burstPauseTimer -= dt;
        return;
      }
      bot.burstTimer -= dt;
      if (bot.burstTimer <= 0) {
        bot.burstPauseTimer = this.randRange(diff.burstPauseMin, diff.burstPauseMax);
        bot.burstTimer = this.randRange(diff.burstMin, diff.burstMax);
        return;
      }
    }

    if (bot.fireCooldown > 0) return;

    if (bot.magAmmo <= 0) {
      const dist = bot.root.position.distanceTo(target.position);
      // Fast secondary swap to ÇAXMAQ (Glock-18) when enemy is close!
      if (bot.weaponId === bot.primaryWeaponId && dist < 16 && bot.pistolMagAmmo > 0) {
        bot.setActiveWeapon('caxmaq');
        bot.fireCooldown = 0.28;
        return;
      }
      bot.reloadTimer = cfg.reloadTime;
      bot.state = 'reload_hide';
      this.moveBotToCover(bot, target.position);
      return;
    }

    // Firing cancels bot spawn protection immediately
    bot.spawnProtectionTimer = 0;
    bot.magAmmo -= 1;
    bot.fireCooldown = 60 / cfg.rpm;
    bot.minimapRevealTimer = Math.max(bot.minimapRevealTimer, 1.4);

    bot.muzzleFlash.visible = true;
    bot.muzzleFlashTimer = 0.05;
    bot.muzzlePoint.getWorldPosition(this.tmpMuzzle);
    this.callbacks.onBotFired?.(this.tmpMuzzle.clone(), bot.weaponId);

    const botEye = bot.getEyePosition(this.tmpEyeA);
    const idealDir = this.tmpDir.subVectors(target.eyePos, botEye).normalize();

    // First shots are intentionally inaccurate so player has fair reaction window.
    const openingPenalty =
      bot.shotsAtCurrentTarget < diff.firstShotsInaccurateCount
        ? diff.firstShotExtraErrorDeg
        : 0;
    const totalErrorDeg = diff.aimErrorDeg + openingPenalty;
    bot.shotsAtCurrentTarget += 1;

    const shotDir = computeSpreadDirection(idealDir, totalErrorDeg);
    const dist = botEye.distanceTo(target.eyePos);

    // Hit check probability derived from angular error vs target silhouette size
    const angularHitRadius = Math.atan2(0.55, Math.max(2, dist)) * (180 / Math.PI);
    const dot = Math.max(-1, Math.min(1, idealDir.x * shotDir.x + idealDir.y * shotDir.y + idealDir.z * shotDir.z));
    const missAngleDeg = Math.acos(dot) * (180 / Math.PI);
    const hit = missAngleDeg <= angularHitRadius + 0.45;
    const isSniper = bot.weaponId === 'leylek' || bot.weaponId === 'awm';

    this.tmpShotVec.set(shotDir.x, shotDir.y, shotDir.z);
    this.tmpEnd
      .copy(botEye)
      .addScaledVector(this.tmpShotVec, hit ? dist : dist + 8);
    this.tracerPool.spawnTracer(
      this.tmpMuzzle,
      this.tmpEnd,
      isSniper,
      cfg.tracerDuration,
    );
    this.tracerPool.spawnMuzzleSmoke(this.tmpMuzzle, this.tmpShotVec, isSniper);

    if (!hit) return;

    const isHeadshot = Math.random() < diff.headshotChance;
    const scale =
      bot.role === 'sniper' ? BOT_CONFIG.sniperDamageScale : BOT_CONFIG.assaultDamageScale;
    const baseDamage = Math.round(cfg.damage * scale * (isHeadshot ? 1.55 : 1.0));

    if (target.isPlayer) {
      this.callbacks.onPlayerDamaged({
        attackerId: bot.id,
        attackerName: bot.name,
        attackerTeam: bot.team,
        attackerPos: bot.root.position.clone(),
        weapon: bot.weaponId,
        damage: baseDamage,
        headshot: isHeadshot,
      });
    } else {
      const res = this.applyDamageToBot(
        target.id,
        baseDamage,
        isHeadshot ? 'head' : 'body',
        bot.root.position,
        bot.team,
      );
      if (res.applied) {
        this.tracerPool.spawnBodyImpactBurst(
          target.eyePos,
          this.tmpShotVec.clone().negate(),
          isHeadshot,
        );
      }
      if (res.killed) {
        if (isHeadshot) {
          this.tracerPool.spawnVisorShatter(res.headWorldPos);
        }
        this.callbacks.onBotKilled({
          killerId: bot.id,
          killerName: bot.name,
          killerTeam: bot.team,
          victimId: target.id,
          victimName: res.botName,
          victimTeam: res.botTeam,
          weapon: bot.weaponId,
          headshot: isHeadshot,
        });
      }
    }
  }

  private moveBotToCover(bot: BotEntity, threatPos: THREE.Vector3): void {
    let bestPoint: Vec3Tuple | null = null;
    let bestDist = Infinity;
    const threatEye: Vec3Tuple = [threatPos.x, threatPos.y + 1.55, threatPos.z];

    for (const cov of this.map.coverPoints) {
      const covEye: Vec3Tuple = [cov.position[0], cov.position[1] + 1.25, cov.position[2]];
      // Prefer cover points that break line of sight to the threat.
      if (hasLineOfSight(covEye, threatEye, this.map.blocks)) continue;
      const d = Math.hypot(
        cov.position[0] - bot.root.position.x,
        cov.position[2] - bot.root.position.z,
      );
      if (d < bestDist && d > 1.5) {
        bestDist = d;
        bestPoint = cov.position;
      }
    }

    if (bestPoint) {
      this.tmpGoalVec.set(bestPoint[0], bestPoint[1], bestPoint[2]);
      this.requestPath(bot, this.tmpGoalVec);
    } else {
      this.assignPatrolDestination(bot);
    }
  }

  private assignPatrolDestination(bot: BotEntity): void {
    // Sniper bots prefer North lane perches first.
    if (bot.role === 'sniper' && Math.random() < 0.72) {
      const perch =
        bot.team === 'alpha'
          ? this.map.sniperPerches[0]
          : this.map.sniperPerches[1];
      if (perch) {
        this.tmpGoalVec.set(
          perch.eyePoint[0],
          perch.eyePoint[1] - 1.6,
          perch.eyePoint[2],
        );
        this.requestPath(bot, this.tmpGoalVec);
        return;
      }
    }

    const wps = this.map.botWaypoints;
    const pick = wps[Math.floor(Math.random() * wps.length)];
    this.tmpGoalVec.set(pick[0], pick[1], pick[2]);
    this.requestPath(bot, this.tmpGoalVec);
  }

  private requestPath(bot: BotEntity, destination: THREE.Vector3): void {
    bot.targetGoal = destination.clone();
    const path = this.navMesh.findPath(bot.root.position, destination);
    if (path.length > 0) {
      bot.path = path;
      bot.pathIndex = path.length > 1 ? 1 : 0;
    } else {
      bot.path = [destination.clone()];
      bot.pathIndex = 0;
    }
    bot.repathTimer = this.randRange(BOT_CONFIG.repathIntervalMin, BOT_CONFIG.repathIntervalMax);
  }

  private followPath(bot: BotEntity, speed: number, dt: number): number {
    if (bot.pathIndex >= bot.path.length) return 0;

    const waypoint = bot.path[bot.pathIndex];
    const dx = waypoint.x - bot.root.position.x;
    const dz = waypoint.z - bot.root.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist <= BOT_CONFIG.waypointReachRadius) {
      bot.pathIndex += 1;
      return 0;
    }

    const step = Math.min(dist, speed * dt);
    const nx = dx / dist;
    const nz = dz / dist;

    bot.root.position.x += nx * step;
    bot.root.position.z += nz * step;
    // Smoothly track vertical height along ramps / mezzanine
    bot.root.position.y = THREE.MathUtils.lerp(bot.root.position.y, waypoint.y, Math.min(1, dt * 10));

    const desiredYaw = Math.atan2(nx, nz);
    bot.yaw = lerpAngle(bot.yaw, desiredYaw, Math.min(1, dt * 8));
    return step / Math.max(0.0001, dt);
  }

  private buildActorSnapshots(player: PlayerTargetSnapshot | null): SpawnActorSnapshot[] {
    const out: SpawnActorSnapshot[] = [];
    if (player && player.alive) {
      out.push({
        id: PLAYER_ID,
        team: 'alpha',
        position: [player.position.x, player.position.y, player.position.z],
        alive: true,
        isPlayer: true,
      });
    }
    for (const bot of this.bots) {
      out.push({
        id: bot.id,
        team: bot.team,
        position: [bot.root.position.x, bot.root.position.y, bot.root.position.z],
        alive: bot.alive,
      });
    }
    return out;
  }

  private randRange(min: number, max: number): number {
    return min + Math.random() * (max - min);
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
