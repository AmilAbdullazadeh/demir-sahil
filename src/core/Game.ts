import * as THREE from 'three';
import { BotEntity, createSharedBotAssets, type SharedBotAssets } from '../ai/BotEntity';
import { BotManager } from '../ai/BotManager';
import { NavMeshManager } from '../ai/NavMeshManager';
import { SoundEngine, type AnnouncerStingTier } from '../audio/SoundEngine';
import { VoiceAnnouncer } from '../audio/VoiceAnnouncer';
import { HeroOperatorModel } from '../character/HeroOperatorModel';
import { HeroShowcaseStage } from '../character/HeroShowcaseStage';
import type {
  DamageIndicatorEvent,
  DamageSourceWeapon,
  KillFeedEntry,
  MiniMapEntity,
  ScoreboardRow,
} from '../combat/CombatTypes';
import { GrenadeSystem } from '../combat/GrenadeSystem';
import { MatchManager, PLAYER_ID } from '../combat/MatchManager';
import { selectSafeSpawnPoint, type SpawnActorSnapshot } from '../combat/SpawnSelector';
import {
  CHARACTER_ORDER,
  isCharacterId,
  type CharacterId,
} from '../config/characters';
import {
  FINAL_KILL_SLOWMO,
  FOOTSTEP_CONFIG,
  GRAPHICS_PRESETS,
  HEARTBEAT_CONFIG,
} from '../config/effects';
import {
  getNextGrenadeVariantId,
  GRENADES,
  isGrenadeVariantId,
  type GrenadeVariantId,
} from '../config/grenades';
import {
  isHeadgearUnlocked,
  resolveEquippedHeadgear,
  type HeadgearId,
} from '../config/headgear';
import { AZ } from '../config/i18n';
import {
  KILL_EVENTS,
  RANK_UP_ANNOUNCEMENT,
  type KillEventId,
  type StarEffect,
  type StarVariant,
} from '../config/killSystem';
import { DUZ_ZAVODU_MAP, getLaneForPosition, getSurfaceUnderPosition } from '../config/map';
import { MATCH_CONFIG, type MatchSetupOptions } from '../config/match';
import { PLAYER_CONFIG } from '../config/movement';
import {
  advanceMissionProgress,
  computeCombatModifiers,
  getWeaponUnlockInfo,
} from '../config/progression';
import { getRealismStageFlags, parseInitialBasamak } from '../config/realismStage';
import {
  getNewlyUnlockedSkins,
  getRankMeta,
  getRankProgress,
  getSkinById,
  MATCH_XP_BONUS,
  MAX_RANK,
} from '../config/ranks';
import {
  activateFourStarGeneral,
  computeChannelGain,
  hydratePersistentProfile,
  loadProfile,
  loadSettings,
  resetCareerProfile,
  restoreSavedCareer,
  saveProfile,
  saveSettings,
  type PlayerProfile,
  type UserSettings,
} from '../config/storage';
import { WEAPONS, type WeaponId } from '../config/weapons';
import { buildDuzZavoduMap, type WallColliderUserData } from '../map/DuzZavoduBuilder';
import { PlayerController } from '../player/PlayerController';
import { KillTracker } from '../progression/KillTracker';
import { PostProcessPipeline } from '../render/PostProcessPipeline';
import {
  HudController,
  type HitMarkerKind,
  type MatchEndSummary,
  type PlayerCameraMode,
} from '../ui/HudController';
import {
  computeSpreadDirection,
  resolveBulletHits,
  type BallisticIntersection,
} from '../weapons/Ballistics';
import { TracerPool } from '../weapons/TracerPool';
import { ViewmodelRig } from '../weapons/ViewmodelRig';
import { WeaponSystem, type ShotEvent } from '../weapons/WeaponSystem';
import { InputManager } from './InputManager';
import { PhysicsWorld } from './PhysicsWorld';

const POLIQON_SLOT_BY_KEY: Readonly<Record<string, WeaponId>> = {
  Digit1: 'qargi',
  Digit2: 'leylek',
  Digit3: 'burulgan',
  Digit4: 'caxmaq',
  Digit5: 'qarmaq',
  Digit6: 'qumbara',
  Digit8: 'awm',
};

/**
 * Coordinates the Three.js renderer, Rapier physics world, Recast navmesh,
 * DUZ ZAVODU textured map + skylight/skyline, bots, match loop, kill system,
 * announcer queue, 8-point stars, 20 ranks & skins, 5-channel Web Audio API
 * sound engine, final-kill slow-mo, player controls, and tabbed settings UI.
 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly worldScene = new THREE.Scene();
  private readonly worldCamera: THREE.PerspectiveCamera;
  private readonly hud: HudController;
  private readonly input: InputManager;
  private readonly match = new MatchManager();
  private readonly weapons = new WeaponSystem();
  private readonly killTracker = new KillTracker();
  private readonly announcer: VoiceAnnouncer;
  private readonly sound = new SoundEngine();
  private readonly raycaster = new THREE.Raycaster();

  private physics: PhysicsWorld | null = null;
  private navMesh: NavMeshManager | null = null;
  private mapResult: ReturnType<typeof buildDuzZavoduMap> | null = null;
  private botManager: BotManager | null = null;
  private grenades: GrenadeSystem | null = null;
  private tracerPool: TracerPool | null = null;
  private viewmodel: ViewmodelRig | null = null;
  private postProcess: PostProcessPipeline | null = null;
  private readonly worldMuzzleLight = new THREE.PointLight(0xffb357, 0, 7.5, 2);
  private basamak = parseInitialBasamak();
  private lastDirectCalls = 0;
  private lastDirectTriangles = 0;
  private player: PlayerController | null = null;
  private lobbyAssets: SharedBotAssets | null = null;
  private lobbyHero: HeroOperatorModel | null = null;
  private playerAvatar: HeroOperatorModel | null = null;
  private heroShowcase: HeroShowcaseStage | null = null;
  private lobbyOrbitAngle = 0;
  private cameraMode: PlayerCameraMode = 'first';
  private cameraZoomOffset = 0;
  private readonly tmpCamTarget = new THREE.Vector3();
  private readonly tmpCamDesired = new THREE.Vector3();
  private readonly tmpCamDir = new THREE.Vector3();
  private readonly tmpAimOrigin = new THREE.Vector3();
  private readonly tmpAimDir = new THREE.Vector3();
  private readonly tmpCamHits: THREE.Intersection[] = [];

  // Poliqon 3D firing range state
  private poliqonActive = false;
  private readonly poliqonGroup = new THREE.Group();
  private poliqonTargets: { bot: BotEntity; home: readonly [number, number, number]; respawn: number }[] = [];
  private poliqonHitMeshes: THREE.Mesh[] = [];
  private poliqonGrenadeRefill = 0;
  private medkitsRemaining = 3;
  private readonly medkitMaxPerLife = 3;
  private medkitHealTimer = 0;
  private readonly medkitHealDuration = 1.15;
  private readonly medkitHealPct = 0.40;
  private poliqonDemoStars: { id: number; variant: StarVariant; effect: StarEffect }[] = [];
  private poliqonDemoKillFeed: KillFeedEntry[] = [];
  private poliqonDemoFeedId = 9000;
  private poliqonDemoNextStarId = 1;
  private poliqonDemoStreak = 0;
  private poliqonDemoGrand = 0;

  // 3D Silahxana showcase turntable state
  private showcaseState: {
    active: boolean;
    mode: 'character' | 'weapon';
    weaponId: WeaponId;
    yaw: number;
    pitch: number;
    zoom: number;
  } = {
    active: false,
    mode: 'character',
    weaponId: 'qargi',
    yaw: 0.28,
    pitch: 0.08,
    zoom: 1.0,
  };

  private settings: UserSettings;
  private profile: PlayerProfile;
  private paused = true;
  private disposed = false;
  private rafId = 0;
  private lastTimestamp = 0;
  private accumulator = 0;

  private fpsSmoothed = 60;
  private lastFrameMs = 16.6;
  private lastHitSummary = '';
  private currentFov: number;
  private nextShotId = 1;
  private stepDistAccum = 0;
  private heartbeatTimer = 0;
  private finalKillSlowmoRemaining = 0;
  private killFovPulse = 0;
  private shotFovKick = 0;
  private sprintFovBoost = 0;
  private playerDeathActive = false;
  private playerDeathAnimTime = 0;
  private playerDeathRollSign = 1;
  private playerDeathStartEyeY = 1.6;
  private readonly playerDeathAttackerPos = new THREE.Vector3();
  private activeMoveSpeedMult = 1.0;
  private activeAmmoDamageMult = 1.0;
  private activeRangeDamageBonus = 0;
  private lastHitBotId: string | null = null;
  private lastHitBotTimer = 0;
  private whizCooldownTimer = 0;
  private debugReflexPreview = false;
  private debugTargetHpPreview: number | null = null;
  private readonly tmpProjVec = new THREE.Vector3();
  private readonly tmpHeadVec = new THREE.Vector3();
  private readonly damageIndicators: DamageIndicatorEvent[] = [];

  private readonly handleResizeBound: () => void;
  private readonly handleCanvasClickBound: () => void;
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();
  private readonly tmpPoint = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpRayDir = new THREE.Vector3();
  private readonly tmpEjectPos = new THREE.Vector3();
  private readonly tmpAttackDir = new THREE.Vector3();
  private readonly tmpGrenadeOrigin = new THREE.Vector3();
  private readonly tmpHitNormal = new THREE.Vector3();
  private readonly tmpLaserHit = new THREE.Vector3();
  private readonly tmpLaserHits: THREE.Intersection[] = [];
  private readonly laserDotGeo = new THREE.SphereGeometry(0.024, 8, 6);
  private readonly laserDotMat = new THREE.MeshBasicMaterial({
    color: 0xff2820,
    toneMapped: false,
    transparent: true,
    opacity: 0.94,
    depthTest: true,
  });
  private readonly laserDotMesh = new THREE.Mesh(this.laserDotGeo, this.laserDotMat);

  constructor(private readonly container: HTMLElement) {
    this.settings = loadSettings();
    this.profile = loadProfile();
    this.syncCombatModifiers();
    void hydratePersistentProfile().then((synced) => {
      if (!synced || this.disposed) return;
      this.profile = synced;
      const rankNum = getRankProgress(this.profile.totalXp).rankNumber;
      const gear = resolveEquippedHeadgear(
        this.profile.selectedHeadgearId,
        rankNum,
        this.profile.unlockedTitles,
      );
      const skin = getSkinById(this.profile.selectedSkinId);
      this.match.setPlayerRank(rankNum);
      this.match.setPlayerHeadgear(gear);
      this.syncCombatModifiers();
      this.viewmodel?.applySkin(skin);
      this.viewmodel?.setGrenadeVariant(this.getSelectedGrenadeId());
      this.lobbyHero?.setCharacter(this.getSelectedCharacterId());
      this.lobbyHero?.setHeadgear(gear.id);
      this.lobbyHero?.setGrenadeVariant(this.getSelectedGrenadeId());
      this.lobbyHero?.setSkin(skin);
      this.heroShowcase?.setCharacter(this.getSelectedCharacterId());
      this.heroShowcase?.setHeadgear(gear.id);
      this.heroShowcase?.setGrenadeVariant(this.getSelectedGrenadeId());
      this.heroShowcase?.setSkin(skin);
      this.playerAvatar?.setCharacter(this.getSelectedCharacterId());
      this.playerAvatar?.setHeadgear(gear.id);
      this.playerAvatar?.setGrenadeVariant(this.getSelectedGrenadeId());
      this.playerAvatar?.setSkin(skin);
      this.hud.refreshProfileUi(this.profile);
    });
    this.currentFov = this.settings.fov;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    const preset = GRAPHICS_PRESETS[this.settings.graphicsQuality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.maxDpr));
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );
    this.renderer.shadowMap.enabled = preset.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.autoClear = false;
    container.appendChild(this.renderer.domElement);
    this.worldScene.add(this.worldMuzzleLight);
    this.laserDotMesh.visible = false;
    this.worldScene.add(this.laserDotMesh);

    const aspect =
      (container.clientWidth || window.innerWidth) /
      Math.max(1, container.clientHeight || window.innerHeight);
    this.worldCamera = new THREE.PerspectiveCamera(this.settings.fov, aspect, 0.08, 220);

    this.announcer = new VoiceAnnouncer({
      onCallout: (text, eventId, xpDelta) => {
        const streakCount = this.poliqonActive
          ? Math.max(1, this.poliqonDemoStreak)
          : Math.max(1, this.killTracker.getState().currentStreak);
        if (
          eventId !== 'ready_for_war' &&
          eventId !== 'match_win' &&
          eventId !== 'match_loss' &&
          eventId !== 'match_draw'
        ) {
          this.hud.showAnnouncerBanner(text, eventId, xpDelta, streakCount);
        }
        this.sound.playAnnouncerSting(this.mapAnnouncerStingTier(eventId));
      },
    });
    this.syncAudioVolumes();

    this.hud = new HudController(
      container,
      DUZ_ZAVODU_MAP,
      this.settings,
      this.match.getSetup(),
      this.profile,
      {
        onStartOrResume: () => {
          this.sound.unlock(this.settings);
          this.announcer.unlock();
          if (!this.physics || !this.botManager) return;
          this.showcaseState.active = false;
          if (this.poliqonActive) {
            this.sound.setMenuMusicActive(false);
            this.input.requestPointerLock();
            return;
          }
          if (this.match.getPhase() === 'setup' && !this.poliqonActive) {
            this.startNewMatch();
          }
          this.sound.setMenuMusicActive(false);
          this.input.requestPointerLock();
        },
        onEnterPoliqon: () => {
          this.sound.unlock(this.settings);
          this.announcer.unlock();
          if (!this.physics || !this.botManager) return;
          this.enterPoliqon();
        },
        onExitPoliqon: () => {
          this.exitPoliqon();
        },
        onPoliqonSelectWeapon: (weaponId) => {
          this.selectPoliqonWeapon(weaponId);
        },
        onToggleBurulganDual: () => {
          this.sound.unlock(this.settings);
          this.toggleBurulganDual(this.showcaseState.active);
        },
        onGrenadeVariantSelect: (id) => {
          this.sound.unlock(this.settings);
          this.selectGrenadeVariant(id);
        },
        onCycleGrenadeVariant: () => {
          this.sound.unlock(this.settings);
          this.cycleGrenadeVariant();
        },
        onTriggerKillEvent: (eventId) => {
          this.sound.unlock(this.settings);
          this.announcer.unlock();
          this.triggerPoliqonKillEvent(eventId);
        },
        onShowcaseChange: (active, weaponId) => {
          this.showcaseState.active = active;
          if (weaponId) {
            this.showcaseState.weaponId = weaponId;
          }
          if (active) {
            const dual = this.weapons.isBurulganDual();
            const skin = getSkinById(this.profile.selectedSkinId);
            const gear = this.getEquippedHeadgear();
            this.viewmodel?.setBurulganDual(dual);
            this.heroShowcase?.setWeapon(this.showcaseState.weaponId, dual, skin);
            this.heroShowcase?.setHeadgear(gear.id);
            this.hud.setBurulganDual(dual);
          }
          if (this.lobbyHero) {
            this.lobbyHero.root.visible =
              !active && !this.poliqonActive && this.match.getPhase() === 'setup';
          }
        },
        onShowcaseOrbit: (dyaw, dpitch) => {
          this.showcaseState.yaw += dyaw;
          this.showcaseState.pitch = Math.max(-0.9, Math.min(0.9, this.showcaseState.pitch + dpitch));
        },
        onShowcaseZoom: (delta) => {
          this.showcaseState.zoom = Math.max(0.65, Math.min(1.6, this.showcaseState.zoom + delta));
        },
        onShowcaseAnim: (kind) => {
          this.sound.unlock(this.settings);
          if (this.showcaseState.mode === 'character') {
            this.heroShowcase?.triggerAnim(kind);
          } else {
            this.viewmodel?.triggerShowcaseAnim(this.showcaseState.weaponId, kind);
          }
          if (kind === 'fire') {
            if (this.showcaseState.weaponId === 'qarmaq') {
              this.sound.playKukriSlash(false);
            } else {
              this.sound.playWeaponFire(this.showcaseState.weaponId, null);
            }
          } else if (kind === 'reload' && this.showcaseState.weaponId !== 'qarmaq' && this.showcaseState.weaponId !== 'qumbara') {
            this.sound.playReload(this.showcaseState.weaponId);
          }
        },
        onPreviewRankUp: () => {
          this.sound.unlock(this.settings);
          this.announcer.unlock();
          this.previewRankUpScreen();
        },
        onRestartMatch: () => {
          this.sound.unlock(this.settings);
          this.announcer.unlock();
          if (!this.physics || !this.botManager) return;
          this.startNewMatch();
          this.sound.setMenuMusicActive(false);
          this.input.requestPointerLock();
        },
        onBackToSetup: () => {
          this.returnToSetup();
        },
        onSettingsChange: (next) => {
          this.settings = next;
          this.syncAudioVolumes();
          this.applyGraphicsSettings();
          saveSettings(next);
        },
        onSetupChange: (next: MatchSetupOptions) => {
          const prevPrimary = this.match.getSetup().primaryWeapon;
          this.match.updateSetup(next);
          if (next.primaryWeapon !== prevPrimary) {
            this.syncLobbyHeroWeapon();
          }
        },
        onSkinSelect: (skinId) => {
          const rankNum = getRankProgress(this.profile.totalXp).rankNumber;
          const skin = getSkinById(skinId);
          if (skin.unlockRank <= rankNum) {
            this.profile.selectedSkinId = skin.id;
            saveProfile(this.profile);
            this.viewmodel?.applySkin(skin);
            this.heroShowcase?.setSkin(skin);
            this.lobbyHero?.setSkin(skin);
            this.playerAvatar?.setSkin(skin);
          }
        },
        onHeadgearSelect: (id) => {
          this.sound.unlock(this.settings);
          this.selectHeadgear(id);
        },
        onCharacterSelect: (id) => {
          this.sound.unlock(this.settings);
          this.selectCharacter(id);
        },
        onToggleGeneralBoost: () => {
          this.sound.unlock(this.settings);
          this.announcer.unlock();
          this.profile = this.profile.generalBoostActive
            ? restoreSavedCareer(this.profile)
            : activateFourStarGeneral(this.profile);
          const rankNum = getRankProgress(this.profile.totalXp).rankNumber;
          const gear = resolveEquippedHeadgear(
            this.profile.selectedHeadgearId,
            rankNum,
            this.profile.unlockedTitles,
          );
          const skin = getSkinById(this.profile.selectedSkinId);
          this.match.setPlayerRank(rankNum);
          this.match.setPlayerHeadgear(gear);
          this.syncCombatModifiers();
          this.viewmodel?.applySkin(skin);
          this.heroShowcase?.setSkin(skin);
          this.heroShowcase?.setHeadgear(gear.id);
          this.lobbyHero?.setSkin(skin);
          this.lobbyHero?.setHeadgear(gear.id);
          this.playerAvatar?.setSkin(skin);
          this.playerAvatar?.setHeadgear(gear.id);
          this.hud.refreshProfileUi(this.profile);
        },
        onResetCareer: () => {
          this.sound.unlock(this.settings);
          this.profile = resetCareerProfile(this.profile);
          const rankNum = getRankProgress(this.profile.totalXp).rankNumber;
          const gear = resolveEquippedHeadgear(
            this.profile.selectedHeadgearId,
            rankNum,
            this.profile.unlockedTitles,
          );
          const skin = getSkinById(this.profile.selectedSkinId);
          this.match.setPlayerRank(rankNum);
          this.match.setPlayerHeadgear(gear);
          this.syncCombatModifiers();
          this.viewmodel?.applySkin(skin);
          this.heroShowcase?.setSkin(skin);
          this.heroShowcase?.setHeadgear(gear.id);
          this.lobbyHero?.setSkin(skin);
          this.lobbyHero?.setHeadgear(gear.id);
          this.playerAvatar?.setSkin(skin);
          this.playerAvatar?.setHeadgear(gear.id);
          this.hud.refreshProfileUi(this.profile);
        },
        onProfileChange: (nextProfile) => {
          this.profile = nextProfile;
          saveProfile(this.profile);
          this.syncCombatModifiers();
          const rankNum = getRankProgress(this.profile.totalXp).rankNumber;
          const gear = resolveEquippedHeadgear(
            this.profile.selectedHeadgearId,
            rankNum,
            this.profile.unlockedTitles,
          );
          this.match.setPlayerHeadgear(gear);
          this.heroShowcase?.setHeadgear(gear.id);
          this.lobbyHero?.setHeadgear(gear.id);
          this.playerAvatar?.setHeadgear(gear.id);
          this.hud.refreshProfileUi(this.profile);
        },
        onCycleCameraMode: () => {
          this.cycleCameraMode();
        },
        onShowcaseModeChange: (mode) => {
          this.setShowcaseMode(mode);
        },
        onProfileIdentityChange: (callsign, squadTag) => {
          this.profile.callsign = callsign;
          this.profile.squadTag = squadTag;
          saveProfile(this.profile);
        },
        onRequestKeyCapture: (_action, onCaptured) => {
          this.input.startKeyCapture(onCaptured);
        },
      },
    );
    this.hud.setLoading(true);
    this.hud.setOverlayState('setup', true);

    this.input = new InputManager(this.renderer.domElement, {
      onLockChange: (locked) => {
        if (this.match.getPhase() === 'ended' || this.finalKillSlowmoRemaining > 0) {
          this.paused = true;
          return;
        }
        this.paused = !locked;
        if (this.poliqonActive) {
          this.hud.setPoliqonMode(true, locked);
          this.hud.setOverlayState('playing', false);
          return;
        }
        this.sound.setMenuMusicActive(this.paused && this.match.getPhase() === 'setup');
        this.hud.setOverlayState(this.match.getPhase(), this.paused);
      },
      onForcePause: () => {
        if (this.match.getPhase() === 'ended' || this.finalKillSlowmoRemaining > 0) return;
        this.paused = true;
        if (this.poliqonActive) {
          this.hud.setPoliqonMode(true, false);
          return;
        }
        this.hud.setOverlayState(this.match.getPhase(), true);
      },
      onToggleDebug: () => {
        this.hud.toggleDebug();
      },
      onUnlockedKeyDown: (code) => {
        if (this.showcaseState.active) {
          if (code === 'KeyV') {
            this.sound.unlock(this.settings);
            if (this.showcaseState.weaponId === 'burulgan') {
              this.toggleBurulganDual(true);
            } else if (this.showcaseState.weaponId === 'qumbara') {
              this.cycleGrenadeVariant();
            }
          }
          return;
        }
        if (!this.poliqonActive) return;
        if (code === 'Digit7') {
          this.sound.unlock(this.settings);
          this.triggerMedkitHeal();
          return;
        }
        const weaponId = POLIQON_SLOT_BY_KEY[code];
        if (weaponId) {
          this.selectPoliqonWeapon(weaponId);
          return;
        }
        if (code === 'KeyR') {
          this.triggerPoliqonUnlockedAction('reload');
        } else if (code === 'KeyF') {
          this.triggerPoliqonUnlockedAction('inspect');
        } else if (code === 'KeyV') {
          this.sound.unlock(this.settings);
          if (this.weapons.getActiveId() === 'qumbara') {
            this.cycleGrenadeVariant();
          } else {
            this.toggleBurulganDual(false);
          }
        } else if (code === 'KeyT') {
          this.cycleCameraMode();
        }
      },
    });

    this.handleResizeBound = this.handleResize.bind(this);
    this.handleCanvasClickBound = () => {
      if (this.poliqonActive && !this.input.isPointerLocked()) {
        this.sound.unlock(this.settings);
        this.announcer.unlock();
        this.input.requestPointerLock();
      }
    };
    window.addEventListener('resize', this.handleResizeBound);
    this.renderer.domElement.addEventListener('click', this.handleCanvasClickBound);
  }

  public async init(): Promise<void> {
    const alphaSpawn = DUZ_ZAVODU_MAP.spawns[0];
    const startFeet = alphaSpawn.points[1];

    let physics: PhysicsWorld;
    let navMesh: NavMeshManager;
    try {
      [physics, navMesh] = await Promise.all([
        PhysicsWorld.create(DUZ_ZAVODU_MAP.blocks, startFeet),
        NavMeshManager.create(DUZ_ZAVODU_MAP.blocks),
      ]);
    } catch (err) {
      this.hud.setLoadError(`Load error: ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
    if (this.disposed) {
      physics.dispose();
      navMesh.dispose();
      return;
    }

    this.physics = physics;
    this.navMesh = navMesh;
    this.mapResult = buildDuzZavoduMap(DUZ_ZAVODU_MAP, this.worldScene, this.renderer);
    this.tracerPool = new TracerPool(this.worldScene);
    this.grenades = new GrenadeSystem(this.worldScene, (pos) => {
      this.sound.playGrenadeBounce(pos);
    });
    const equippedSkin = getSkinById(this.profile.selectedSkinId);
    const equippedHeadgear = this.getEquippedHeadgear();
    const selectedChar = this.getSelectedCharacterId();
    const selectedGrenade = this.getSelectedGrenadeId();
    const initialAo = getRealismStageFlags(this.basamak).ambientOcclusion;

    this.viewmodel = new ViewmodelRig(this.worldCamera.aspect, this.renderer);
    this.viewmodel.applySkin(equippedSkin);
    this.viewmodel.setGrenadeVariant(selectedGrenade);
    this.heroShowcase = new HeroShowcaseStage(this.worldCamera.aspect, this.renderer);
    this.heroShowcase.setCharacter(selectedChar);
    this.heroShowcase.setGrenadeVariant(selectedGrenade);
    this.heroShowcase.setWeapon(this.showcaseState.weaponId, false, equippedSkin);
    this.heroShowcase.setHeadgear(equippedHeadgear.id);
    this.heroShowcase.setAmbientOcclusion(initialAo);
    this.heroShowcase.setReduceFlash(this.settings.reduceFlash);
    this.grenades.setReduceFlash(this.settings.reduceFlash);
    this.match.setPlayerHeadgear(equippedHeadgear);
    this.postProcess = new PostProcessPipeline(
      this.renderer,
      this.worldScene,
      this.worldCamera,
      this.viewmodel.scene,
      this.viewmodel.camera,
      this.container.clientWidth || window.innerWidth,
      Math.max(1, this.container.clientHeight || window.innerHeight),
    );
    this.player = new PlayerController(this.physics, startFeet, alphaSpawn.lookAt);
    this.player.syncCamera(this.worldCamera, 0, 0, this.settings.reduceShake);
    this.lobbyAssets = createSharedBotAssets();
    this.poliqonGroup.name = 'poliqon-targets';
    this.worldScene.add(this.poliqonGroup);
    this.initLobbyHero();
    this.initPlayerAvatar();
    this.mapResult.setRealismStage(this.basamak);
    this.applyGraphicsSettings();
    (window as unknown as Record<string, unknown>).__DS_DEBUG = {
      setBasamak: (n: number) => this.setRealismStage(n),
      getBasamak: () => this.basamak,
      getStats: () => ({
        fps: Math.round(this.fpsSmoothed),
        frameMs: Number(this.lastFrameMs.toFixed(1)),
        ...this.getLastRenderStats(),
      }),
      previewEndScreen: (outcome: 'alpha' | 'bravo' = 'alpha') =>
        this.previewDebugEndScreen(outcome),
      triggerReadyBanner: () => this.hud.showReadyForWar(),
      previewReflexAds: (active: boolean, fireFlash = false) => {
        this.debugReflexPreview = active;
        if (active) {
          this.weapons.switchTo('qargi');
          if (fireFlash) {
            this.hud.triggerAdsMuzzleGlow(this.viewmodel?.getActiveMuzzleTintHex() ?? '#ff9a38');
          }
        }
      },
      previewDamageDemo: () => {
        const feet = this.player?.getFeetPosition();
        const yaw = this.player?.getYaw() ?? 0;
        if (feet) {
          this.damageIndicators.push(
            {
              attackerX: feet.x - Math.sin(yaw) * 6 + Math.cos(yaw) * 5,
              attackerZ: feet.z - Math.cos(yaw) * 6 - Math.sin(yaw) * 5,
              age: 0,
              maxAge: 2.5,
            },
            {
              attackerX: feet.x + Math.sin(yaw) * 4 - Math.cos(yaw) * 7,
              attackerZ: feet.z + Math.cos(yaw) * 4 + Math.sin(yaw) * 7,
              age: 0,
              maxAge: 2.5,
            },
          );
        }
        this.hud.triggerDamageFlash(0.82);
        this.player?.addDamageFlinch(0.75, 1, this.settings.reduceShake);
      },
      previewTargetHpBar: (hp: number | null = 38) => {
        this.debugTargetHpPreview = hp;
      },
      setShowcaseView: (yaw: number, pitch = 0.08, zoom = 1.0) => {
        this.showcaseState.yaw = yaw;
        this.showcaseState.pitch = Math.max(-0.9, Math.min(0.9, pitch));
        this.showcaseState.zoom = Math.max(0.65, Math.min(1.6, zoom));
      },
      setCameraMode: (mode: PlayerCameraMode) => this.setCameraMode(mode),
      selectCharacter: (id: CharacterId) => this.selectCharacter(id),
    };

    this.botManager = new BotManager(
      DUZ_ZAVODU_MAP,
      this.navMesh,
      this.worldScene,
      this.tracerPool,
      {
        onBotFired: (pos, weaponId) => {
          this.sound.playWeaponFire(weaponId, pos);
          if (this.player && this.whizCooldownTimer <= 0 && !this.poliqonActive) {
            const pFeet = this.player.getFeetPosition();
            const d = Math.hypot(pos.x - pFeet.x, pos.z - pFeet.z);
            if (d > 2.2 && d < 24) {
              this.sound.playBulletWhiz(pos);
              this.whizCooldownTimer = 0.14;
            }
          }
        },
        onBotThrowGrenade: (origin, dir, bot) => {
          if (!this.grenades || this.poliqonActive) return;
          this.sound.playWeaponFire('qumbara', origin);
          this.grenades.throwGrenade(
            origin,
            dir,
            bot.id,
            bot.name,
            bot.team,
            bot.grenadeVariant,
          );
        },
        onBotMelee: (attacker, targetId, damage) => {
          if (this.poliqonActive || !this.botManager) return;
          this.sound.playKukriSlash(false);
          if (targetId === PLAYER_ID) {
            const res = this.match.applyPlayerDamage(
              damage,
              attacker.id,
              attacker.name,
              attacker.team,
              'qarmaq',
              false,
            );
            if (res.applied) {
              this.player?.addDamageFlinch(0.75, Math.random() < 0.5 ? -1 : 1, this.settings.reduceShake);
              this.sound.playPlayerWound(true);
              this.hud.triggerDamageFlash(0.75);
            }
            if (res.died) {
              this.triggerPlayerDeathCamera(attacker.root.position);
              const death = this.killTracker.recordPlayerDeath(attacker.id);
              this.hud.triggerStarShatter(death.shatteredCount);
              this.viewmodel?.triggerKillStarShatter();
            }
            if (this.match.getPhase() === 'ended') {
              this.triggerMatchEndSequence();
            }
          } else {
            const res = this.botManager.applyDamageToBot(
              targetId,
              damage,
              'body',
              attacker.root.position,
              attacker.team,
            );
            if (res.killed) {
              this.match.recordKill(
                attacker.id,
                attacker.name,
                attacker.team,
                targetId,
                res.botName,
                res.botTeam,
                'qarmaq',
                false,
              );
              if (this.match.getPhase() === 'ended') {
                this.triggerMatchEndSequence();
              }
            }
          }
        },
        onPlayerDamaged: (ev) => {
          const res = this.match.applyPlayerDamage(
            ev.damage,
            ev.attackerId,
            ev.attackerName,
            ev.attackerTeam,
            ev.weapon,
            ev.headshot,
          );
          if (res.applied) {
            this.damageIndicators.push({
              attackerX: ev.attackerPos.x,
              attackerZ: ev.attackerPos.z,
              age: 0,
              maxAge: MATCH_CONFIG.damageIndicatorDuration,
            });
            const appliedDmg = res.appliedDamage ?? ev.damage;
            const feet = this.player?.getFeetPosition();
            const yaw = this.player?.getYaw() ?? 0;
            const sideSign = feet
              ? (ev.attackerPos.x - feet.x) * Math.cos(yaw) +
                  (ev.attackerPos.z - feet.z) * -Math.sin(yaw) >=
                0
                ? 1
                : -1
              : 1;
            this.player?.addCameraKick(0.85, (Math.random() - 0.5) * 0.7, this.settings.reduceShake);
            this.player?.addDamageFlinch(appliedDmg / 38, sideSign, this.settings.reduceShake);
            this.sound.playPlayerWound(appliedDmg >= 30);
            this.hud.triggerDamageFlash(Math.min(1, appliedDmg / 36));
            if (res.headshotDeflected) {
              this.sound.playHelmetDeflect();
              this.hud.showHitToast('head', res.appliedDamage ?? ev.damage, AZ.headgear.deflectedTag, res.died);
            } else {
              this.sound.playHitTick(false, res.died);
            }
            if (res.died) {
              this.triggerPlayerDeathCamera(ev.attackerPos);
              const death = this.killTracker.recordPlayerDeath(ev.attackerId);
              this.hud.triggerStarShatter(death.shatteredCount);
              this.viewmodel?.triggerKillStarShatter();
            }
          }
          if (this.match.getPhase() === 'ended') {
            this.triggerMatchEndSequence();
          }
        },
        onBotKilled: (ev) => {
          this.match.recordKill(
            ev.killerId,
            ev.killerName,
            ev.killerTeam,
            ev.victimId,
            ev.victimName,
            ev.victimTeam,
            ev.weapon,
            ev.headshot,
          );
          if (this.match.getPhase() === 'ended') {
            this.triggerMatchEndSequence();
          }
        },
        onBotRespawnState: (botId, alive) => {
          this.match.setBotAlive(botId, alive);
        },
      },
    );

    this.hud.setLoading(false);
    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResizeBound);
    this.renderer.domElement.removeEventListener('click', this.handleCanvasClickBound);
    this.announcer.clear();
    this.sound.dispose();
    this.input.dispose();
    this.hud.dispose();
    this.postProcess?.dispose();
    this.heroShowcase?.dispose();
    this.heroShowcase = null;
    this.viewmodel?.dispose();
    if (this.lobbyHero) {
      this.worldScene.remove(this.lobbyHero.root);
      this.lobbyHero.dispose();
      this.lobbyHero = null;
    }
    if (this.playerAvatar) {
      this.worldScene.remove(this.playerAvatar.root);
      this.playerAvatar.dispose();
      this.playerAvatar = null;
    }
    this.clearPoliqonTargets();
    this.poliqonGroup.parent?.remove(this.poliqonGroup);
    this.worldScene.remove(this.laserDotMesh);
    this.laserDotGeo.dispose();
    this.laserDotMat.dispose();
    this.lobbyAssets?.dispose();
    this.grenades?.dispose();
    this.botManager?.dispose();
    this.tracerPool?.dispose();
    this.mapResult?.dispose();
    this.navMesh?.dispose();
    this.physics?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  public getSelectedGrenadeId(): GrenadeVariantId {
    return isGrenadeVariantId(this.profile.selectedGrenadeId)
      ? this.profile.selectedGrenadeId
      : 'f1';
  }

  public selectGrenadeVariant(id: GrenadeVariantId): void {
    const resolved: GrenadeVariantId = isGrenadeVariantId(id) ? id : 'f1';
    this.profile.selectedGrenadeId = resolved;
    saveProfile(this.profile);
    this.viewmodel?.setGrenadeVariant(resolved);
    this.heroShowcase?.setGrenadeVariant(resolved);
    this.lobbyHero?.setGrenadeVariant(resolved);
    this.playerAvatar?.setGrenadeVariant(resolved);
    this.hud.setGrenadeVariant(resolved);
  }

  public cycleGrenadeVariant(): void {
    const next = getNextGrenadeVariantId(this.getSelectedGrenadeId());
    this.selectGrenadeVariant(next);
    this.sound.playEmptyClick();
  }

  public selectCharacter(id: CharacterId): void {
    const resolved: CharacterId = isCharacterId(id) ? id : 'ayla';
    this.profile.selectedCharacterId = resolved;
    saveProfile(this.profile);
    this.heroShowcase?.setCharacter(resolved);
    this.lobbyHero?.setCharacter(resolved);
    this.playerAvatar?.setCharacter(resolved);
    this.hud.setSelectedCharacter(resolved);
  }

  public getSelectedCharacterId(): CharacterId {
    return isCharacterId(this.profile.selectedCharacterId)
      ? this.profile.selectedCharacterId
      : 'ayla';
  }

  public setCameraMode(mode: PlayerCameraMode): void {
    this.cameraMode = mode;
    this.cameraZoomOffset = 0;
    this.hud.setCameraMode(mode);
    if (this.playerAvatar) {
      const inView = this.poliqonActive || this.match.getPhase() === 'playing';
      const pAlive = this.poliqonActive ? true : this.match.getPlayerState().alive;
      this.playerAvatar.root.visible = inView && pAlive && mode !== 'first';
    }
  }

  public cycleCameraMode(): void {
    const next: PlayerCameraMode =
      this.cameraMode === 'first'
        ? 'third'
        : this.cameraMode === 'third'
          ? 'birdseye'
          : 'first';
    this.setCameraMode(next);
  }

  public selectHeadgear(id: HeadgearId): void {
    const rankNum = getRankProgress(this.profile.totalXp).rankNumber;
    if (!isHeadgearUnlocked(id, rankNum)) return;
    this.profile.selectedHeadgearId = id;
    saveProfile(this.profile);
    const resolved = resolveEquippedHeadgear(id, rankNum);
    this.match.setPlayerHeadgear(resolved);
    this.heroShowcase?.setHeadgear(resolved.id);
    this.lobbyHero?.setHeadgear(resolved.id);
    this.playerAvatar?.setHeadgear(resolved.id);
  }

  public setShowcaseMode(mode: 'character' | 'weapon'): void {
    if (this.showcaseState.mode === mode) return;
    this.showcaseState.mode = mode;
    if (mode === 'character') {
      this.showcaseState.yaw = 0.28;
      this.showcaseState.pitch = 0.08;
      this.showcaseState.zoom = 1.0;
      const dual = this.weapons.isBurulganDual();
      this.heroShowcase?.setWeapon(
        this.showcaseState.weaponId,
        dual,
        getSkinById(this.profile.selectedSkinId),
      );
      this.heroShowcase?.setHeadgear(this.getEquippedHeadgear().id);
    } else {
      this.showcaseState.yaw = -0.78;
      this.showcaseState.pitch = 0.1;
      this.showcaseState.zoom = 1.0;
    }
    if (this.lobbyHero) {
      this.lobbyHero.root.visible =
        !this.showcaseState.active && !this.poliqonActive && this.match.getPhase() === 'setup';
    }
  }

  private getEquippedHeadgear() {
    return resolveEquippedHeadgear(
      this.profile.selectedHeadgearId,
      getRankProgress(this.profile.totalXp).rankNumber,
    );
  }

  private syncAudioVolumes(): void {
    this.sound.applySettings(this.settings);
    this.announcer.setVolume(
      computeChannelGain(this.settings.masterVolume, this.settings.announcerVolume),
    );
  }

  private setRealismStage(stage: number): void {
    const flags = getRealismStageFlags(stage);
    this.basamak = flags.stage;
    this.mapResult?.setRealismStage(this.basamak);
    this.applyGraphicsSettings();
  }

  private getLastRenderStats(): { calls: number; triangles: number } {
    if (this.postProcess?.isEnabled()) {
      return this.postProcess.getLastRenderStats();
    }
    return {
      calls: this.lastDirectCalls,
      triangles: this.lastDirectTriangles,
    };
  }

  private applyGraphicsSettings(): void {
    const preset = GRAPHICS_PRESETS[this.settings.graphicsQuality];
    const flags = getRealismStageFlags(this.basamak);
    const dpr = Math.min(window.devicePixelRatio || 1, preset.maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = preset.shadows && flags.shadows;
    this.mapResult?.setGraphics(preset, this.settings.reduceFlash);
    this.tracerPool?.setReduceFlash(this.settings.reduceFlash);
    this.viewmodel?.setReduceFlash(this.settings.reduceFlash);
    this.heroShowcase?.setReduceFlash(this.settings.reduceFlash);
    this.grenades?.setReduceFlash(this.settings.reduceFlash);
    if (this.settings.reduceFlash) {
      this.worldMuzzleLight.intensity = 0;
    }
    this.postProcess?.setSettings(
      preset.bloom && flags.bloom,
      preset.bloomResolutionScale,
      this.settings.reduceFlash,
      flags.colorGrading,
    );
    this.lobbyHero?.setAmbientOcclusion(flags.ambientOcclusion);
    this.playerAvatar?.setAmbientOcclusion(flags.ambientOcclusion);
    this.heroShowcase?.setAmbientOcclusion(flags.ambientOcclusion);
    for (const entry of this.poliqonTargets) {
      entry.bot.setAmbientOcclusion(flags.ambientOcclusion);
    }
    if (this.botManager) {
      for (const bot of this.botManager.getBots()) {
        bot.setAmbientOcclusion(flags.ambientOcclusion);
      }
    }
    this.postProcess?.setSize(
      this.container.clientWidth || window.innerWidth,
      Math.max(1, this.container.clientHeight || window.innerHeight),
      dpr,
    );
  }

  private startNewMatch(): void {
    if (!this.botManager || !this.player || !this.grenades) return;
    this.poliqonActive = false;
    this.showcaseState.active = false;
    this.clearPoliqonTargets();
    this.hud.setPoliqonMode(false, false);

    const setup = this.match.getSetup();
    this.grenades.clearAll();
    this.damageIndicators.length = 0;
    this.killTracker.resetForMatch();
    this.announcer.clear();
    this.finalKillSlowmoRemaining = 0;
    this.hud.setFinalKillSlowmo(false);
    this.hud.updateStarRow([], 'none', 0, false, false);
    this.viewmodel?.hideKillStar();

    const playerRank = getRankProgress(this.profile.totalXp).rankNumber;
    this.match.setPlayerHeadgear(
      resolveEquippedHeadgear(
        this.profile.selectedHeadgearId,
        playerRank,
        this.profile.unlockedTitles,
      ),
    );
    this.syncCombatModifiers();
    // Enforce rank/title weapon unlock inside real matches (POLİQON stays 100% open)
    const primaryUnlock = getWeaponUnlockInfo(
      setup.primaryWeapon,
      playerRank,
      this.profile.unlockedTitles,
    );
    const resolvedPrimary = primaryUnlock.unlocked ? setup.primaryWeapon : 'qargi';
    const spawnedBots = this.botManager.spawnRoster(
      setup.alliesCount,
      setup.enemiesCount,
      setup.difficulty,
      this.getSelectedCharacterId(),
    );
    this.match.startMatch(
      spawnedBots.map((b) => ({ id: b.id, name: b.name, team: b.team, role: b.role })),
      playerRank,
      this.getPlayerDisplayName(),
    );
    if (this.lobbyHero) this.lobbyHero.root.visible = false;

    const alphaSpawn = DUZ_ZAVODU_MAP.spawns[0];
    this.player.respawn(alphaSpawn.points[2], alphaSpawn.lookAt);
    this.playerDeathActive = false;
    this.playerDeathAnimTime = 0;
    this.shotFovKick = 0;
    this.sprintFovBoost = 0;
    this.medkitsRemaining = this.medkitMaxPerLife;
    this.medkitHealTimer = 0;
    this.weapons.resetForRespawn(resolvedPrimary);
    this.viewmodel?.setBurulganDual(false);
    this.hud.setBurulganDual(false);
    this.viewmodel?.applySkin(getSkinById(this.profile.selectedSkinId));
    this.syncPlayerAvatarWeapon();
    this.lastHitSummary = '';

    this.hud.showReadyForWar();
    this.sound.playAnnouncerSting('ready');
    this.announcer.announceOne({
      id: 'ready_for_war',
      text: AZ.match.readyForWar,
      voiceKey: 'ready_for_war',
      priority: 110,
    });
  }

  private returnToSetup(): void {
    this.poliqonActive = false;
    this.showcaseState.active = false;
    this.clearPoliqonTargets();
    this.hud.setPoliqonMode(false, false);
    this.weapons.setBurulganDual(false, true);
    this.viewmodel?.setBurulganDual(false);
    this.hud.setBurulganDual(false);
    this.grenades?.clearAll();
    this.botManager?.clearRoster();
    this.damageIndicators.length = 0;
    this.killTracker.resetForMatch();
    this.announcer.clear();
    this.finalKillSlowmoRemaining = 0;
    this.hud.setFinalKillSlowmo(false);
    this.match.returnToSetup();
    this.setCameraMode('first');
    this.viewmodel?.hideKillStar();
    if (this.lobbyHero) this.lobbyHero.root.visible = !this.showcaseState.active;
    this.paused = true;
    this.sound.setMenuMusicActive(true);
    this.input.exitPointerLock();
    this.hud.setOverlayState('setup', true);
  }

  private enterPoliqon(): void {
    if (!this.player || !this.botManager || !this.grenades || !this.lobbyAssets) return;
    this.botManager.clearRoster();
    this.grenades.clearAll();
    this.damageIndicators.length = 0;
    this.killTracker.resetForMatch();
    this.announcer.clear();
    this.finalKillSlowmoRemaining = 0;
    this.showcaseState.active = false;
    this.poliqonActive = true;
    this.poliqonDemoStars = [];
    this.poliqonDemoKillFeed = [];
    this.poliqonDemoStreak = 0;
    this.poliqonDemoGrand = 0;
    this.poliqonGrenadeRefill = 0;
    this.medkitsRemaining = this.medkitMaxPerLife;
    this.medkitHealTimer = 0;

    this.match.setPlayerHeadgear(this.getEquippedHeadgear());
    if (this.lobbyHero) this.lobbyHero.root.visible = false;
    this.spawnPoliqonTargets();

    // Stand cleanly inside the sunlit North Salt Yard clear of the West ramp overhang
    this.player.respawn([-21.0, 0, -19.5], [18.0, 1.35, -18.0]);
    this.weapons.resetForRespawn(this.match.getSetup().primaryWeapon, true);
    this.weapons.refillPoliqonAmmo();
    this.viewmodel?.setBurulganDual(false);
    this.hud.setBurulganDual(false);
    const aoOn = getRealismStageFlags(this.basamak).ambientOcclusion;
    for (const entry of this.poliqonTargets) {
      entry.bot.setAmbientOcclusion(aoOn);
    }
    this.viewmodel?.applySkin(getSkinById(this.profile.selectedSkinId));
    this.syncPlayerAvatarWeapon();
    this.hud.updateStarRow([], 'none', 0, false, false);
    this.hud.setOverlayState('playing', false);
    this.hud.setPoliqonMode(true, false);
    this.sound.setMenuMusicActive(false);
    this.paused = false;
    this.input.requestPointerLock();
  }

  private exitPoliqon(): void {
    this.returnToSetup();
  }

  private spawnPoliqonTargets(): void {
    this.clearPoliqonTargets();
    if (!this.lobbyAssets) return;
    const spots: readonly { id: string; name: string; pos: readonly [number, number, number]; role: 'assault' | 'sniper' }[] = [
      { id: 'pt-1', name: 'TARGET-1', pos: [-15.5, 0, -18.0], role: 'assault' },
      { id: 'pt-2', name: 'TARGET-2', pos: [-6.5, 0, -21.0], role: 'assault' },
      { id: 'pt-3', name: 'TARGET-3', pos: [-6.5, 0, -15.0], role: 'assault' },
      { id: 'pt-4', name: 'TARGET-4', pos: [2.8, 0, -18.0], role: 'assault' },
      { id: 'pt-5', name: 'TARGET-5', pos: [6.2, 0, -18.0], role: 'assault' },
      { id: 'pt-6', name: 'SNIPER-6', pos: [19.5, 0, -18.0], role: 'sniper' },
    ];
    for (let idx = 0; idx < spots.length; idx++) {
      const s = spots[idx];
      const charId = CHARACTER_ORDER[idx % CHARACTER_ORDER.length];
      const bot = new BotEntity(s.id, s.name, 'bravo', s.role, this.lobbyAssets, charId);
      bot.resetAtSpawn(s.pos, [-24.5, 0, -18.0]);
      bot.spawnProtectionTimer = 0;
      this.poliqonGroup.add(bot.root);
      this.poliqonTargets.push({ bot, home: s.pos, respawn: 0 });
      this.poliqonHitMeshes.push(...bot.hitMeshes);
    }
  }

  private clearPoliqonTargets(): void {
    for (const entry of this.poliqonTargets) {
      this.poliqonGroup.remove(entry.bot.root);
      entry.bot.dispose();
    }
    this.poliqonTargets = [];
    this.poliqonHitMeshes = [];
  }

  private getTargetBotById(id: string): BotEntity | undefined {
    if (this.poliqonActive) {
      return this.poliqonTargets.find((t) => t.bot.id === id)?.bot;
    }
    return this.botManager?.getBot(id);
  }

  private getActiveHitMeshes(): THREE.Mesh[] {
    if (this.poliqonActive) return this.poliqonHitMeshes;
    return this.botManager?.getHitMeshes() ?? [];
  }

  private applyDamageToTarget(
    targetId: string,
    damage: number,
    zone: 'head' | 'body' | 'leg',
    attackerPos: THREE.Vector3,
  ) {
    if (this.poliqonActive) {
      const entry = this.poliqonTargets.find((t) => t.bot.id === targetId);
      const headWorldPos = new THREE.Vector3();
      if (!entry || !entry.bot.alive) {
        return {
          applied: false,
          blockedByProtection: false,
          killed: false,
          remainingHp: 0,
          botName: '',
          botTeam: 'bravo' as const,
          headWorldPos,
        };
      }
      entry.bot.headMesh.getWorldPosition(headWorldPos);
      entry.bot.hp = Math.max(0, entry.bot.hp - damage);
      entry.bot.hitFlashTimer = 0.14;
      const killed = entry.bot.hp <= 0;
      if (killed) {
        entry.bot.alive = false;
        entry.respawn = 2.2;
        entry.bot.triggerDeath(zone === 'head', false, attackerPos);
      }
      return {
        applied: true,
        blockedByProtection: false,
        killed,
        remainingHp: entry.bot.hp,
        botName: entry.bot.name,
        botTeam: 'bravo' as const,
        headWorldPos,
      };
    }
    return (
      this.botManager?.applyDamageToBot(targetId, damage, zone, attackerPos, 'alpha') ?? {
        applied: false,
        blockedByProtection: false,
        killed: false,
        remainingHp: 0,
        botName: '',
        botTeam: 'bravo' as const,
        headWorldPos: new THREE.Vector3(),
      }
    );
  }

  private selectPoliqonWeapon(weaponId: WeaponId): void {
    if (!this.poliqonActive) return;
    this.switchWeaponSlot(weaponId);
  }

  private switchWeaponSlot(weaponId: WeaponId): void {
    if (this.weapons.switchTo(weaponId)) {
      this.sound.playQuickSwitchClick();
      this.sound.playWeaponDraw(weaponId);
      this.syncPlayerAvatarWeapon();
    }
  }

  private triggerMedkitHeal(): void {
    const inMatchOrPoliqon = this.poliqonActive || this.match.getPhase() === 'playing';
    const pState = this.match.getPlayerState();
    if (!inMatchOrPoliqon || (!this.poliqonActive && !pState.alive)) return;
    if (this.medkitHealTimer > 0) return;
    if (this.medkitsRemaining <= 0) {
      this.hud.showStatusToast(AZ.hud.medkitEmpty);
      this.sound.playEmptyClick();
      return;
    }
    if (!this.poliqonActive && pState.hp >= pState.maxHp) {
      this.hud.showStatusToast(AZ.hud.medkitFull);
      return;
    }
    this.medkitHealTimer = this.medkitHealDuration;
    this.sound.playQuickSwitchClick();
  }

  private updateMedkitTimer(dt: number): void {
    if (this.medkitHealTimer <= 0) return;
    this.medkitHealTimer -= dt;
    if (this.medkitHealTimer > 0) return;

    this.medkitHealTimer = 0;
    if (this.medkitsRemaining <= 0) return;

    if (this.poliqonActive) {
      this.medkitsRemaining -= 1;
      const demoHealed = Math.round(this.match.getPlayerState().maxHp * this.medkitHealPct);
      this.sound.playHitTick(false, false);
      this.hud.triggerHealFlash(0.68);
      this.hud.showStatusToast(AZ.hud.medkitHealedFmt(demoHealed));
      return;
    }

    const res = this.match.healPlayerPercent(this.medkitHealPct);
    if (res.healed > 0) {
      this.medkitsRemaining -= 1;
      this.sound.playHitTick(false, false);
      this.hud.triggerHealFlash(0.75);
      this.hud.showStatusToast(AZ.hud.medkitHealedFmt(res.healed));
    }
  }

  private toggleBurulganDual(instant = false): void {
    if (this.showcaseState.active) {
      if (this.showcaseState.weaponId !== 'burulgan') return;
      if (!this.weapons.toggleBurulganDual(true)) return;
      const dual = this.weapons.isBurulganDual();
      this.viewmodel?.setBurulganDual(dual);
      this.heroShowcase?.setWeapon('burulgan', dual, getSkinById(this.profile.selectedSkinId));
      this.hud.setBurulganDual(dual);
      this.sound.playEmptyClick();
      return;
    }

    const inMatchOrPoliqon = this.poliqonActive || this.match.getPhase() === 'playing';
    const pAlive = this.poliqonActive ? true : this.match.getPlayerState().alive;
    if (!inMatchOrPoliqon || !pAlive || this.weapons.getActiveId() !== 'burulgan') return;

    if (!this.weapons.toggleBurulganDual(instant)) return;
    const dual = this.weapons.isBurulganDual();
    this.viewmodel?.setBurulganDual(dual);
    this.heroShowcase?.setWeapon('burulgan', dual, getSkinById(this.profile.selectedSkinId));
    this.syncPlayerAvatarWeapon();
    this.hud.setBurulganDual(dual);
    this.sound.playEmptyClick();
  }

  private triggerPoliqonUnlockedAction(action: 'reload' | 'inspect'): void {
    if (!this.poliqonActive) return;
    const prevReloadTimer = this.weapons.getActiveState().reloadTimer;
    this.weapons.update({
      dt: 0,
      fireHeld: false,
      firePressed: false,
      reloadPressed: action === 'reload',
      inspectPressed: action === 'inspect',
      adsPressed: false,
      wheelDelta: 0,
      shiftHeld: false,
      moveSpeed: 0,
      grounded: true,
    });
    if (action === 'reload' && prevReloadTimer <= 0 && this.weapons.getActiveState().reloadTimer > 0) {
      this.sound.playReload(this.weapons.getActiveId(), this.weapons.isReloadEmpty());
    }
  }

  private triggerPoliqonKillEvent(eventId: KillEventId): void {
    const def = KILL_EVENTS[eventId];
    const variant: StarVariant =
      def.starVariant ??
      (eventId === 'headshot' || eventId === 'marksman'
        ? 'gold'
        : eventId === 'double' || eventId === 'triple' || eventId === 'storm'
          ? 'gold'
          : 'white');
    const effect: StarEffect = def.starEffect ?? 'none';

    if (eventId === 'explosion') {
      const targetPos = new THREE.Vector3(-6.5, 0.8, -18.0);
      this.sound.playExplosion(targetPos);
      this.tracerPool?.spawnExplosionVfx(targetPos);
    } else if (eventId === 'headshot' || eventId === 'marksman') {
      this.sound.playHitTick(true, true);
      const aliveTarget = this.poliqonTargets.find((t) => t.bot.alive)?.bot;
      if (aliveTarget && this.tracerPool) {
        const hp = new THREE.Vector3();
        aliveTarget.headMesh.getWorldPosition(hp);
        this.tracerPool.spawnVisorShatter(hp);
      }
    } else {
      this.sound.playHitTick(false, true);
    }

    const addCount = eventId === 'collateral' ? 2 : 1;
    let collapsed = false;
    this.poliqonDemoStreak += eventId === 'streak10' ? Math.max(1, 10 - this.poliqonDemoStreak) : 1;
    for (let i = 0; i < addCount; i++) {
      this.poliqonDemoStars.push({
        id: this.poliqonDemoNextStarId++,
        variant,
        effect,
      });
      if (this.poliqonDemoStars.length >= 10) {
        this.poliqonDemoStars.splice(0, 10);
        this.poliqonDemoGrand += 1;
        collapsed = true;
      }
    }
    const ignited = this.poliqonDemoStreak >= 5;

    this.hud.updateStarRow(
      this.poliqonDemoStars,
      effect,
      this.poliqonDemoGrand,
      ignited,
      collapsed,
    );
    this.hud.triggerKillEmblem(
      collapsed ? 'grand' : variant,
      effect,
      this.poliqonDemoStreak,
    );
    const demoWeapon: DamageSourceWeapon =
      eventId === 'silent'
        ? 'qarmaq'
        : eventId === 'explosion'
          ? 'qumbara'
          : eventId === 'marksman' || eventId === 'collateral'
            ? 'awm'
            : this.weapons.getActiveId();
    this.poliqonDemoKillFeed.unshift({
      id: this.poliqonDemoFeedId++,
      killerId: PLAYER_ID,
      killerName: this.getPlayerDisplayName(),
      killerTeam: 'alpha',
      victimId: 'demo-target',
      victimName: eventId === 'marksman' ? 'SNIPER-6' : 'TARGET-1',
      victimTeam: 'bravo',
      weapon: demoWeapon,
      headshot: eventId === 'headshot' || eventId === 'marksman',
      remainingSeconds: 480,
    });
    if (this.poliqonDemoKillFeed.length > 5) {
      this.poliqonDemoKillFeed.length = 5;
    }
    this.announcer.announceOne({
      id: eventId,
      text: def.voiceText,
      voiceKey: def.voiceKey,
      priority: def.priority,
      xpDelta: def.xp,
    });
    this.grantPlayerXp(def.xp);
    this.hud.refreshProfileUi(this.profile);
  }

  private previewRankUpScreen(): void {
    const current = getRankProgress(this.profile.totalXp).rankNumber;
    const nextRank = Math.min(MAX_RANK, current + 1);
    const meta = getRankMeta(nextRank);
    const sample = getNewlyUnlockedSkins(current, nextRank);
    this.hud.showRankUp(
      {
        ...meta,
        totalXp: meta.cumulativeXp,
        xpIntoRank: 0,
        xpNeededForNext: meta.xpToNext,
        progressRatio: 0,
        isMaxRank: nextRank >= MAX_RANK,
      },
      sample,
    );
    this.announcer.announceOne({
      id: RANK_UP_ANNOUNCEMENT.id,
      text: RANK_UP_ANNOUNCEMENT.text,
      voiceKey: RANK_UP_ANNOUNCEMENT.voiceKey,
      priority: RANK_UP_ANNOUNCEMENT.priority,
    });
  }

  private syncCombatModifiers(): void {
    const rankNum = getRankProgress(this.profile.totalXp).rankNumber;
    const mods = computeCombatModifiers(this.profile, rankNum);
    this.activeMoveSpeedMult = mods.moveSpeedMult;
    this.activeAmmoDamageMult = mods.ammoDamageMult;
    this.activeRangeDamageBonus = mods.rangeDamageBonus;
    this.match.setPlayerArmor(mods.armorBonusHp, mods.armorDamageFactor);
    this.weapons.setCombatModifiers({
      fireRateMult: mods.fireRateMult,
      recoilMult: mods.recoilMult,
      firstShotSpreadMult: mods.firstShotSpreadMult,
      ammoSpreadMult: mods.ammoSpreadMult,
      reloadSpeedMult: mods.reloadSpeedMult,
      weaponSwitchSpeedMult: mods.weaponSwitchSpeedMult,
    });
  }

  private grantPlayerXp(amount: number): void {
    const oldRank = getRankProgress(this.profile.totalXp).rankNumber;
    this.profile.totalXp += Math.max(0, Math.floor(amount));
    const newProgress = getRankProgress(this.profile.totalXp);

    if (newProgress.rankNumber > oldRank) {
      const unlocked = getNewlyUnlockedSkins(oldRank, newProgress.rankNumber);
      const gear = resolveEquippedHeadgear(
        this.profile.selectedHeadgearId,
        newProgress.rankNumber,
        this.profile.unlockedTitles,
      );
      this.match.setPlayerRank(newProgress.rankNumber);
      this.match.setPlayerHeadgear(gear);
      this.syncCombatModifiers();
      this.heroShowcase?.setHeadgear(gear.id);
      this.lobbyHero?.setHeadgear(gear.id);
      this.hud.showRankUp(newProgress, unlocked);
      this.announcer.announceOne({
        id: RANK_UP_ANNOUNCEMENT.id,
        text: RANK_UP_ANNOUNCEMENT.text,
        voiceKey: RANK_UP_ANNOUNCEMENT.voiceKey,
        priority: RANK_UP_ANNOUNCEMENT.priority,
      });
    }
    saveProfile(this.profile);
  }

  private getPlayerDisplayName(): string {
    const call = (this.profile.callsign ?? AZ.playerCallsign).trim() || AZ.playerCallsign;
    const tag = (this.profile.squadTag ?? '').trim();
    return tag ? `[${tag}] ${call}` : call;
  }

  private initLobbyHero(): void {
    if (this.lobbyHero) {
      this.worldScene.remove(this.lobbyHero.root);
      this.lobbyHero.dispose();
    }
    this.lobbyHero = new HeroOperatorModel();
    // Exact top surface of west sniper perch deck (pos y=1.5, size y=3.0 => top y=3.0)
    this.lobbyHero.root.position.set(-29, 3.0, -18.5);
    this.lobbyHero.setCharacter(this.getSelectedCharacterId());
    this.lobbyHero.setAmbientOcclusion(getRealismStageFlags(this.basamak).ambientOcclusion);
    this.lobbyHero.setHeadgear(this.getEquippedHeadgear().id);
    this.syncLobbyHeroWeapon();
    this.lobbyHero.root.visible =
      !this.showcaseState.active && !this.poliqonActive && this.match.getPhase() === 'setup';
    this.worldScene.add(this.lobbyHero.root);
  }

  private initPlayerAvatar(): void {
    if (this.playerAvatar) {
      this.worldScene.remove(this.playerAvatar.root);
      this.playerAvatar.dispose();
    }
    this.playerAvatar = new HeroOperatorModel();
    this.playerAvatar.setCharacter(this.getSelectedCharacterId());
    this.playerAvatar.setGrenadeVariant(this.getSelectedGrenadeId());
    this.playerAvatar.setAmbientOcclusion(getRealismStageFlags(this.basamak).ambientOcclusion);
    this.playerAvatar.setHeadgear(this.getEquippedHeadgear().id);
    this.playerAvatar.root.visible = false;
    this.syncPlayerAvatarWeapon();
    this.worldScene.add(this.playerAvatar.root);
  }

  private syncPlayerAvatarWeapon(): void {
    if (!this.playerAvatar) return;
    const activeId = this.weapons.getActiveId();
    const dual = activeId === 'burulgan' && this.weapons.isBurulganDual();
    this.playerAvatar.setWeapon(activeId, dual, getSkinById(this.profile.selectedSkinId));
  }

  private computePlayerAimRay(originOut: THREE.Vector3, dirOut: THREE.Vector3): void {
    if (this.player && this.cameraMode !== 'first') {
      const feet = this.player.getFeetPosition();
      const eyeH = this.player.isCrouching()
        ? PLAYER_CONFIG.crouchEyeHeight
        : PLAYER_CONFIG.standingEyeHeight;
      originOut.set(feet.x, feet.y + eyeH, feet.z);
      const yaw = this.player.getYaw();
      const pitch = this.player.getPitch();
      const cp = Math.cos(pitch);
      dirOut.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp).normalize();
      return;
    }
    originOut.copy(this.worldCamera.position);
    this.worldCamera.getWorldDirection(dirOut);
  }

  private syncLobbyHeroWeapon(): void {
    if (!this.lobbyHero) return;
    const primary = this.match.getSetup().primaryWeapon;
    const dual = primary === 'burulgan' && this.weapons.isBurulganDual();
    this.lobbyHero.setWeapon(primary, dual, getSkinById(this.profile.selectedSkinId));
  }

  private handlePlayerKill(
    victimId: string,
    victimName: string,
    victimTeam: 'alpha' | 'bravo',
    weapon: DamageSourceWeapon,
    headshot: boolean,
    shotId?: number,
  ): void {
    this.match.recordKill(
      PLAYER_ID,
      this.getPlayerDisplayName(),
      'alpha',
      victimId,
      victimName,
      victimTeam,
      weapon,
      headshot,
    );

    const kRes = this.killTracker.recordKill(
      { victimId, weapon, headshot, shotId },
      performance.now(),
    );

    if (!this.poliqonActive) {
      this.profile.totalKills += 1;
      if (headshot) this.profile.totalHeadshots += 1;
      this.profile.totalStars += kRes.addedStars.length;
      this.profile.points = (this.profile.points ?? 500) + (headshot ? 25 : 15);
      // Advance active Mission Card objectives & reward ribbons/medals/XP
      let bonusMissionXp = 0;
      const mKill = advanceMissionProgress(this.profile, { kind: 'kill' });
      bonusMissionXp += mKill.xpEarned;
      if (headshot) {
        bonusMissionXp += advanceMissionProgress(this.profile, { kind: 'headshot' }).xpEarned;
      }
      if (weapon === 'awm' || weapon === 'leylek') {
        bonusMissionXp += advanceMissionProgress(this.profile, { kind: 'sniper_kill' }).xpEarned;
      } else if (weapon === 'qarmaq') {
        bonusMissionXp += advanceMissionProgress(this.profile, { kind: 'melee_kill' }).xpEarned;
      } else if (weapon === 'qumbara') {
        bonusMissionXp += advanceMissionProgress(this.profile, { kind: 'grenade_kill' }).xpEarned;
      }
      if (bonusMissionXp > 0) {
        this.grantPlayerXp(bonusMissionXp);
      } else {
        saveProfile(this.profile);
      }
    }

    const kState = this.killTracker.getState();
    this.hud.updateStarRow(
      kState.starRow,
      kRes.effect,
      kRes.grandStars,
      kRes.rowIgnited,
      kRes.collapsedToGrandStar,
    );
    const primaryBadge = kRes.addedStars[kRes.addedStars.length - 1];
    if (primaryBadge) {
      const badgeVar = kRes.collapsedToGrandStar ? 'grand' : primaryBadge.variant;
      this.hud.triggerKillEmblem(
        badgeVar,
        kRes.effect,
        kRes.currentStreak,
      );
    }

    this.announcer.announceBatch(
      kRes.announcements.map((a, idx) => ({
        id: a.eventId,
        text: a.text,
        voiceKey: a.voiceKey,
        priority: a.priority,
        xpDelta: idx === 0 ? kRes.xpGained : undefined,
      })),
    );

    if (!this.settings.reduceShake) {
      this.killFovPulse = 1.8;
    }

    this.grantPlayerXp(kRes.xpGained);

    if (this.match.getPhase() === 'ended') {
      this.triggerMatchEndSequence();
    }
  }

  private triggerMatchEndSequence(): void {
    if (this.finalKillSlowmoRemaining > 0) return;
    if (this.match.getEndReason() === 'score') {
      this.finalKillSlowmoRemaining = FINAL_KILL_SLOWMO.durationRealSec;
      this.hud.setFinalKillSlowmo(true);
    } else {
      this.finalizeMatchEnd();
    }
  }

  private finalizeMatchEnd(): void {
    this.finalKillSlowmoRemaining = 0;
    this.hud.setFinalKillSlowmo(false);
    this.paused = true;
    this.input.exitPointerLock();

    const outcome = this.match.getOutcome();
    const won = outcome === 'alpha';
    const bonusXp = won ? MATCH_XP_BONUS.win : MATCH_XP_BONUS.loss;

    this.sound.playMatchResultMusic(won);
    this.announcer.clear();
    if (outcome === 'alpha') {
      this.sound.playAnnouncerSting('victory');
      this.announcer.announceOne({
        id: 'match_win',
        text: AZ.match.winnersStamp,
        voiceKey: 'victory',
        priority: 110,
      });
    } else if (outcome === 'bravo') {
      this.sound.playAnnouncerSting('defeat');
      this.announcer.announceOne({
        id: 'match_loss',
        text: AZ.match.losersStamp,
        voiceKey: 'defeat',
        priority: 110,
      });
    } else {
      this.sound.playAnnouncerSting('ready');
      this.announcer.announceOne({
        id: 'match_draw',
        text: AZ.match.drawStamp,
        voiceKey: 'draw',
        priority: 110,
      });
    }

    this.profile.matchesPlayed += 1;
    this.profile.points = (this.profile.points ?? 500) + (won ? 250 : 120);
    let missionWinXp = 0;
    if (won) {
      this.profile.matchesWon += 1;
      missionWinXp = advanceMissionProgress(this.profile, { kind: 'match_win' }).xpEarned;
    }
    this.grantPlayerXp(bonusXp + missionWinXp);
    this.hud.refreshProfileUi(this.profile);

    const scores = this.match.getScores();
    const kState = this.killTracker.getState();

    this.hud.showEndScreen({
      outcome,
      reason: this.match.getEndReason(),
      alphaScore: scores.alpha,
      bravoScore: scores.bravo,
      board: this.match.getScoreboard(),
      starsCollected: kState.matchTotalStars,
      killXp: kState.matchKillXp,
      bonusXp,
      totalXpEarned: kState.matchKillXp + bonusXp,
      rankProgress: getRankProgress(this.profile.totalXp),
      bestStreak: kState.bestStreak,
    });
  }

  private readonly loop = (timestamp: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const frameDt = Math.min(PLAYER_CONFIG.maxFrameDelta, Math.max(0.0001, rawDt));
    this.lastFrameMs = rawDt * 1000;
    const instFps = rawDt > 0.0001 ? 1 / rawDt : 60;
    this.fpsSmoothed = THREE.MathUtils.lerp(this.fpsSmoothed, Math.min(240, instFps), 0.1);

    this.announcer.update();

    if (this.player && this.botManager && this.tracerPool && this.viewmodel && this.grenades) {
      // Decay transient world-space muzzle bounce light cleanly
      if (this.worldMuzzleLight.intensity > 0) {
        this.worldMuzzleLight.intensity *= Math.exp(-34 * frameDt);
        if (this.worldMuzzleLight.intensity < 0.02) {
          this.worldMuzzleLight.intensity = 0;
        }
      }

      // Handle cinematic 0.8 s 0.35x slow-motion on final kill
      let simDt = frameDt;
      if (this.finalKillSlowmoRemaining > 0) {
        this.finalKillSlowmoRemaining -= frameDt;
        simDt = frameDt * FINAL_KILL_SLOWMO.timeScale;
        this.tracerPool.update(simDt, (pos) => this.sound.playShellClink(pos));
        this.mapResult?.updateVisuals(simDt);
        if (this.finalKillSlowmoRemaining <= 0) {
          this.finalizeMatchEnd();
        }
      } else if (this.poliqonActive) {
        this.mapResult?.updateVisuals(frameDt);
        if (!this.paused) {
          this.handleActiveInput(frameDt);
          this.accumulator += frameDt;
          const fixedDt = PLAYER_CONFIG.fixedTimeStep;
          while (this.accumulator >= fixedDt) {
            this.fixedStep(fixedDt);
            this.accumulator -= fixedDt;
          }
          this.updateFootstepsAndHeartbeat(frameDt, 100);
        } else {
          // Advance only weapon timers (draw/reload/inspect/bolt/melee/throw) while pointer is unlocked
          this.weapons.update({
            dt: frameDt,
            fireHeld: false,
            firePressed: false,
            reloadPressed: false,
            inspectPressed: false,
            adsPressed: false,
            wheelDelta: 0,
            shiftHeld: false,
            moveSpeed: 0,
            grounded: true,
          });
        }
        this.updateMedkitTimer(frameDt);
        // Respawn knocked-down Poliqon targets smoothly
        for (const entry of this.poliqonTargets) {
          if (!entry.bot.alive) {
            entry.respawn -= frameDt;
            if (entry.respawn <= 0) {
              entry.bot.resetAtSpawn(entry.home, [-24.5, 0, -18.0]);
              entry.bot.spawnProtectionTimer = 0;
            }
          }
          entry.bot.updateVisuals(frameDt, 0);
        }
        // Auto-refill grenade inside Poliqon
        if (this.weapons.getGrenadesRemaining() <= 0) {
          this.poliqonGrenadeRefill += frameDt;
          if (this.poliqonGrenadeRefill >= 1.6) {
            this.poliqonGrenadeRefill = 0;
            this.weapons.refillPoliqonAmmo();
          }
        }
        if (this.mapResult) {
          const explosions = this.grenades.update(frameDt, this.mapResult.wallRaycastMeshes);
          for (const exp of explosions) {
            this.applyGrenadeExplosion(
              exp.position,
              exp.ownerId,
              exp.ownerName,
              exp.ownerTeam,
              exp.variantId,
            );
          }
        }
        this.tracerPool.update(frameDt, (pos) => this.sound.playShellClink(pos));
      } else if (this.match.getPhase() === 'playing' && !this.paused) {
        this.mapResult?.updateVisuals(frameDt);
        const matchEv = this.match.update(frameDt);
        if (matchEv.matchJustEnded) {
          this.triggerMatchEndSequence();
        } else {
          if (matchEv.shouldRespawnPlayer) {
            this.respawnPlayerSafely();
          }

          const pState = this.match.getPlayerState();
          if (pState.alive) {
            this.handleActiveInput(frameDt);
            this.accumulator += frameDt;
            const fixedDt = PLAYER_CONFIG.fixedTimeStep;
            while (this.accumulator >= fixedDt) {
              this.fixedStep(fixedDt);
              this.accumulator -= fixedDt;
            }
            this.updateFootstepsAndHeartbeat(frameDt, pState.hp);
            this.updateMedkitTimer(frameDt);
          }

          this.botManager.update(frameDt, {
            position: this.player.getFeetPosition(),
            yaw: this.player.getYaw(),
            alive: this.match.getPlayerState().alive,
            protected: this.match.getPlayerState().protectionTimer > 0,
          });

          if (this.mapResult) {
            const explosions = this.grenades.update(frameDt, this.mapResult.wallRaycastMeshes);
            for (const exp of explosions) {
              this.applyGrenadeExplosion(
                exp.position,
                exp.ownerId,
                exp.ownerName,
                exp.ownerTeam,
                exp.variantId,
              );
            }
          }

          this.tracerPool.update(frameDt, (pos) => this.sound.playShellClink(pos));
          for (let i = this.damageIndicators.length - 1; i >= 0; i--) {
            this.damageIndicators[i].age += frameDt;
            if (this.damageIndicators[i].age >= this.damageIndicators[i].maxAge) {
              this.damageIndicators.splice(i, 1);
            }
          }
        }
      } else {
        this.mapResult?.updateVisuals(frameDt * 0.4);
      }

      if (this.match.getPhase() === 'setup' && !this.poliqonActive) {
        // Gentle scenic orbit around the sunlit DUZ ZAVODU operator showcase on west perch (y=3.0)
        this.lobbyOrbitAngle += frameDt * 0.22;
        const cx = -29;
        const cz = -18.5;
        this.worldCamera.position.set(
          cx + Math.cos(this.lobbyOrbitAngle) * 3.45,
          4.35,
          cz + Math.sin(this.lobbyOrbitAngle) * 3.45,
        );
        this.worldCamera.lookAt(cx, 3.92, cz);
        if (this.playerAvatar) this.playerAvatar.root.visible = false;
        if (this.lobbyHero) {
          this.lobbyHero.root.visible = !this.showcaseState.active;
          this.lobbyHero.root.rotation.y = Math.PI / 2 - this.lobbyOrbitAngle + 0.32;
          this.lobbyHero.update(frameDt);
        }
      } else {
        const sway = this.weapons.getScopeSway();
        const swayScale = this.settings.reduceShake ? 0.35 : 1.0;
        this.player.syncCamera(
          this.worldCamera,
          sway.yawRad * swayScale,
          sway.pitchRad * swayScale,
          this.settings.reduceShake,
        );

        const pAliveForCam = this.poliqonActive ? true : this.match.getPlayerState().alive;
        if (!pAliveForCam && !this.poliqonActive && this.match.getPhase() === 'playing') {
          this.playerDeathAnimTime += frameDt;
          const feet = this.player.getFeetPosition();
          const t = Math.min(1, this.playerDeathAnimTime / 0.85);
          const fallEase = t * t * (3 - 2 * t);
          const bounce =
            t > 0.55 ? Math.sin(((t - 0.55) / 0.45) * Math.PI) * 0.09 : 0;
          const shakeScale = this.settings.reduceShake ? 0.35 : 1.0;
          this.worldCamera.position.set(
            feet.x,
            feet.y + THREE.MathUtils.lerp(this.playerDeathStartEyeY, 0.24, fallEase) + bounce,
            feet.z,
          );
          this.worldCamera.rotation.order = 'YXZ';
          this.worldCamera.rotation.z = this.playerDeathRollSign * 0.52 * fallEase * shakeScale;
          this.worldCamera.rotation.x = THREE.MathUtils.lerp(
            this.player.getPitch(),
            0.24,
            fallEase,
          );
          if (this.playerDeathActive) {
            const dx = this.playerDeathAttackerPos.x - feet.x;
            const dz = this.playerDeathAttackerPos.z - feet.z;
            if (Math.hypot(dx, dz) > 0.1) {
              const targetYaw = Math.atan2(-dx, -dz);
              let dYaw = targetYaw - this.player.getYaw();
              while (dYaw > Math.PI) dYaw -= Math.PI * 2;
              while (dYaw < -Math.PI) dYaw += Math.PI * 2;
              this.worldCamera.rotation.y = this.player.getYaw() + dYaw * fallEase * 0.55;
            }
          }
        }
        if (this.cameraMode !== 'first' && pAliveForCam && this.playerAvatar) {
          const feet = this.player.getFeetPosition();
          const yaw = this.player.getYaw();
          const pitch = this.player.getPitch();

          // Align avatar (+Z forward) with PlayerController forward (-sin(yaw), -cos(yaw))
          this.playerAvatar.root.visible = true;
          this.playerAvatar.root.position.copy(feet);
          this.playerAvatar.root.rotation.y = yaw + Math.PI;
          this.playerAvatar.setLocomotion(
            this.player.getHorizontalSpeed(),
            this.player.isCrouching(),
            frameDt,
            !this.player.isGrounded(),
          );
          this.playerAvatar.update(frameDt);

          const fx = -Math.sin(yaw);
          const fz = -Math.cos(yaw);
          const rx = Math.cos(yaw);
          const rz = -Math.sin(yaw);
          const isBirdsEye = this.cameraMode === 'birdseye';
          const targetY = feet.y + (isBirdsEye ? 0.95 : 1.38);
          this.tmpCamTarget.set(feet.x, targetY, feet.z);

          if (isBirdsEye) {
            const dist = THREE.MathUtils.clamp(7.4 + this.cameraZoomOffset * 1.4, 4.2, 12.5);
            const elevPitch = THREE.MathUtils.clamp(0.92 - pitch * 0.45, 0.52, 1.32);
            const horiz = dist * Math.cos(elevPitch);
            this.tmpCamDesired.set(
              this.tmpCamTarget.x - fx * horiz,
              this.tmpCamTarget.y + dist * Math.sin(elevPitch),
              this.tmpCamTarget.z - fz * horiz,
            );
          } else {
            const dist = THREE.MathUtils.clamp(3.15 + this.cameraZoomOffset, 1.8, 5.2);
            const elevPitch = THREE.MathUtils.clamp(0.24 - pitch * 0.65, -0.25, 0.85);
            const horiz = dist * Math.cos(elevPitch);
            this.tmpCamTarget.x += rx * 0.36;
            this.tmpCamTarget.z += rz * 0.36;
            this.tmpCamDesired.set(
              this.tmpCamTarget.x - fx * horiz + rx * 0.18,
              this.tmpCamTarget.y + dist * Math.sin(elevPitch) + 0.32,
              this.tmpCamTarget.z - fz * horiz + rz * 0.18,
            );
          }

          // Clamp camera inside map walls/ceilings so it never clips
          if (this.mapResult) {
            this.tmpCamDir.subVectors(this.tmpCamDesired, this.tmpCamTarget);
            const maxDist = this.tmpCamDir.length();
            if (maxDist > 0.05) {
              this.tmpCamDir.divideScalar(maxDist);
              this.raycaster.set(this.tmpCamTarget, this.tmpCamDir);
              this.raycaster.near = 0.25;
              this.raycaster.far = maxDist;
              this.tmpCamHits.length = 0;
              this.raycaster.intersectObjects(
                this.mapResult.wallRaycastMeshes,
                false,
                this.tmpCamHits,
              );
              if (this.tmpCamHits.length > 0) {
                const safeDist = Math.max(0.9, this.tmpCamHits[0].distance - 0.28);
                this.tmpCamDesired
                  .copy(this.tmpCamTarget)
                  .addScaledVector(this.tmpCamDir, safeDist);
              }
            }
          }

          this.worldCamera.position.copy(this.tmpCamDesired);
          this.worldCamera.lookAt(this.tmpCamTarget);
        } else if (this.playerAvatar) {
          this.playerAvatar.root.visible = false;
        }
      }

      // Update Web Audio 3D listener
      this.worldCamera.getWorldDirection(this.tmpForward);
      this.sound.updateListener(this.worldCamera.position, this.tmpForward, this.tmpUp);

      const zoom = this.weapons.getActiveZoom();
      this.killFovPulse *= Math.exp(-14 * frameDt);
      if (this.killFovPulse < 0.01) this.killFovPulse = 0;
      this.shotFovKick *= Math.exp(-26 * frameDt);
      if (this.shotFovKick < 0.01) this.shotFovKick = 0;

      const sprinting =
        this.player.isGrounded() &&
        !this.player.isCrouching() &&
        !this.player.isSilentWalking() &&
        !this.weapons.isAds() &&
        this.player.getHorizontalSpeed() > 4.8;
      const sprintBoostTarget = sprinting
        ? (this.weapons.getActiveId() === 'qarmaq' ? 5.2 : 3.4) *
          (this.settings.reduceShake ? 0.35 : 1.0)
        : 0;
      this.sprintFovBoost = THREE.MathUtils.lerp(
        this.sprintFovBoost,
        sprintBoostTarget,
        1 - Math.exp(-9 * frameDt),
      );
      if (this.sprintFovBoost < 0.01 && sprintBoostTarget === 0) this.sprintFovBoost = 0;

      const targetFov =
        this.settings.fov / zoom + this.killFovPulse + this.shotFovKick + this.sprintFovBoost;
      const fovLerp = 1 - Math.exp(-18 * frameDt);
      this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, fovLerp);
      if (Math.abs(this.worldCamera.fov - this.currentFov) > 0.02) {
        this.worldCamera.fov = this.currentFov;
        this.worldCamera.updateProjectionMatrix();
      }

      const pAlive = this.poliqonActive ? true : this.match.getPlayerState().alive;
      if (this.showcaseState.active) {
        this.laserDotMesh.visible = false;
        if (this.showcaseState.mode === 'character' && this.heroShowcase) {
          this.heroShowcase.update(
            frameDt,
            this.showcaseState.yaw,
            this.showcaseState.pitch,
            this.showcaseState.zoom,
          );
        } else {
          this.viewmodel.renderShowcase(
            frameDt,
            this.showcaseState.weaponId,
            this.showcaseState.yaw,
            this.showcaseState.pitch,
            this.showcaseState.zoom,
          );
        }
      } else {
        const activeWpn = this.weapons.getActiveId();
        const isReflexZoom =
          (activeWpn === 'qargi' || (activeWpn === 'burulgan' && !this.weapons.isBurulganDual())) &&
          (this.weapons.isAds() || (this.debugReflexPreview && activeWpn === 'qargi'));
        const hideForScope =
          (!this.poliqonActive && this.match.getPhase() === 'setup') ||
          !pAlive ||
          this.cameraMode !== 'first' ||
          isReflexZoom ||
          (this.weapons.isSniperScoped() && this.worldCamera.fov < this.settings.fov * 0.45);
        const animState = this.weapons.getAnimState();
        this.viewmodel.update(
          simDt,
          activeWpn,
          animState,
          this.weapons.getAnimProgress(),
          this.weapons.isAds() || (this.debugReflexPreview && activeWpn === 'qargi'),
          hideForScope,
          this.player.getHorizontalSpeed(),
          this.player.isGrounded(),
          {
            isReloadEmpty: this.weapons.isReloadEmpty(),
            isSlideLocked: this.weapons.isSlideLockedBack(),
            isCrouching: this.player.isCrouching(),
            isSilent: this.player.isSilentWalking(),
            strafeTiltRad: this.player.getStrafeTiltRad(),
            landDipOffset: this.player.getLandDipOffset(),
          },
        );
        if (
          this.weapons.getActiveId() === 'qargi' &&
          !hideForScope &&
          !this.debugReflexPreview &&
          !this.settings.reduceFlash &&
          animState !== 'reload' &&
          animState !== 'draw' &&
          animState !== 'inspect' &&
          this.mapResult
        ) {
          this.updateQargiLaserDot();
        } else {
          this.laserDotMesh.visible = false;
        }
      }

      this.updateHud(frameDt);
      this.renderFrame();
      this.input.endFrame();
    }
  };

  private updateQargiLaserDot(): void {
    if (!this.mapResult || !this.viewmodel) {
      this.laserDotMesh.visible = false;
      return;
    }

    this.raycaster.set(this.worldCamera.position, this.tmpForward);
    this.raycaster.near = 0.25;
    this.raycaster.far = 85;
    this.tmpLaserHits.length = 0;
    this.raycaster.intersectObjects(this.mapResult.wallRaycastMeshes, false, this.tmpLaserHits);
    let bestHit: THREE.Intersection | null =
      this.tmpLaserHits.length > 0 ? this.tmpLaserHits[0] : null;

    if (this.poliqonActive || this.match.getPhase() === 'playing') {
      this.tmpLaserHits.length = 0;
      this.raycaster.intersectObjects(this.getActiveHitMeshes(), false, this.tmpLaserHits);
      for (const h of this.tmpLaserHits) {
        const data = h.object.userData as { targetId?: string };
        const bot = data.targetId ? this.getTargetBotById(data.targetId) : undefined;
        if (bot && !bot.alive) continue;
        if (!bestHit || h.distance < bestHit.distance) {
          bestHit = h;
        }
        break;
      }
    }

    if (bestHit) {
      this.tmpLaserHit.copy(bestHit.point).addScaledVector(this.tmpForward, -0.03);
      this.laserDotMesh.position.copy(this.tmpLaserHit);
      this.laserDotMesh.scale.setScalar(
        Math.max(0.75, Math.min(2.8, bestHit.distance * 0.085)),
      );
      this.laserDotMesh.visible = true;
      this.viewmodel.updateLaserAim(bestHit.distance);
    } else {
      this.laserDotMesh.visible = false;
      this.viewmodel.updateLaserAim(6.5);
    }
  }

  private updateFootstepsAndHeartbeat(dt: number, hp: number): void {
    if (!this.player) return;

    const landedImpact = this.player.consumeJustLandedImpact();
    if (landedImpact > 0) {
      const feet = this.player.getFeetPosition();
      const surface = getSurfaceUnderPosition(feet.x, feet.y, feet.z);
      const gain = Math.min(1.35, 0.65 + landedImpact * 0.08);
      this.sound.playFootstep(surface, null, gain);
      if (this.tracerPool && getRealismStageFlags(this.basamak).particles) {
        this.tmpPoint.set(feet.x, feet.y + 0.04, feet.z);
        this.tracerPool.spawnSurfaceImpact(this.tmpPoint, this.tmpUp, surface, false);
      }
    }

    const speed = this.player.getHorizontalSpeed();
    if (this.player.isGrounded() && speed > 0.85) {
      this.stepDistAccum += speed * dt;
      const stride = this.player.isCrouching()
        ? FOOTSTEP_CONFIG.stepDistanceCrouch
        : FOOTSTEP_CONFIG.stepDistanceWalk;
      if (this.stepDistAccum >= stride) {
        this.stepDistAccum -= stride;
        const feet = this.player.getFeetPosition();
        const surface = getSurfaceUnderPosition(feet.x, feet.y, feet.z);
        const gain = this.player.isSilentWalking()
          ? FOOTSTEP_CONFIG.silentGainScale
          : this.player.isCrouching()
            ? FOOTSTEP_CONFIG.crouchGainScale
            : 1.0;
        this.sound.playFootstep(surface, null, gain);
        if (
          surface === 'salt' &&
          this.tracerPool &&
          getRealismStageFlags(this.basamak).particles
        ) {
          this.tmpPoint.set(feet.x, feet.y + 0.04, feet.z);
          this.tracerPool.spawnSurfaceImpact(this.tmpPoint, this.tmpUp, 'salt', false);
        }
      }
    }

    if (hp <= HEARTBEAT_CONFIG.hpThreshold && hp > 0) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        this.sound.playHeartbeat();
        const ratio = hp / HEARTBEAT_CONFIG.hpThreshold;
        this.heartbeatTimer =
          HEARTBEAT_CONFIG.minIntervalSec +
          ratio * (HEARTBEAT_CONFIG.maxIntervalSec - HEARTBEAT_CONFIG.minIntervalSec);
      }
    } else {
      this.heartbeatTimer = 0;
    }
  }

  private triggerPlayerDeathCamera(attackerPos?: THREE.Vector3): void {
    this.playerDeathActive = true;
    this.playerDeathAnimTime = 0;
    this.playerDeathRollSign = Math.random() < 0.5 ? -1 : 1;
    this.playerDeathStartEyeY = this.player?.isCrouching() ? 1.0 : 1.6;
    if (attackerPos) {
      this.playerDeathAttackerPos.copy(attackerPos);
    } else if (this.player) {
      this.playerDeathAttackerPos.copy(this.player.getFeetPosition());
    }
  }

  private respawnPlayerSafely(): void {
    if (!this.player || !this.botManager) return;
    const actors: SpawnActorSnapshot[] = this.botManager.getBots().map((b) => ({
      id: b.id,
      team: b.team,
      position: [b.root.position.x, b.root.position.y, b.root.position.z],
      alive: b.alive,
    }));
    const sel = selectSafeSpawnPoint('alpha', DUZ_ZAVODU_MAP, actors);
    this.player.respawn(sel.position, sel.lookAt);
    this.playerDeathActive = false;
    this.playerDeathAnimTime = 0;
    this.shotFovKick = 0;
    this.sprintFovBoost = 0;
    this.medkitsRemaining = this.medkitMaxPerLife;
    this.medkitHealTimer = 0;
    this.match.respawnPlayer();
    this.weapons.resetForRespawn(this.match.getSetup().primaryWeapon);
    this.viewmodel?.setBurulganDual(false);
    this.hud.setBurulganDual(false);
  }

  private handleActiveInput(dt: number): void {
    if (!this.player || !this.grenades || !this.botManager) return;
    const kb = this.settings.keybinds;

    if (this.poliqonActive && this.input.consumeKeyPress('KeyB')) {
      this.input.exitPointerLock();
      return;
    }

    if (this.input.consumeKeyPress('Digit1')) this.switchWeaponSlot('qargi');
    if (this.input.consumeKeyPress('Digit2')) this.switchWeaponSlot('leylek');
    if (this.input.consumeKeyPress('Digit3')) this.switchWeaponSlot('burulgan');
    if (this.input.consumeKeyPress('Digit4')) this.switchWeaponSlot('caxmaq');
    if (this.input.consumeKeyPress('Digit5')) this.switchWeaponSlot('qarmaq');
    if (this.input.consumeKeyPress('Digit6')) this.switchWeaponSlot('qumbara');
    if (this.input.consumeKeyPress('Digit7')) this.triggerMedkitHeal();
    if (this.input.consumeKeyPress('Digit8')) this.switchWeaponSlot('awm');
    if (this.input.consumeKeyPress(kb.lastWeapon) && this.weapons.switchToLast()) {
      this.sound.playQuickSwitchClick();
    }
    if (this.input.consumeKeyPress('KeyV')) {
      if (this.weapons.getActiveId() === 'qumbara') {
        this.cycleGrenadeVariant();
      } else {
        this.toggleBurulganDual(false);
      }
    }
    if (this.input.consumeKeyPress('KeyT')) this.cycleCameraMode();

    const wheelRaw = this.input.consumeWheelDelta();
    const externalZoomWheel = this.cameraMode !== 'first' && !this.weapons.isSniperScoped();
    if (externalZoomWheel && wheelRaw !== 0) {
      this.cameraZoomOffset = THREE.MathUtils.clamp(
        this.cameraZoomOffset + Math.sign(wheelRaw) * 0.45,
        -1.2,
        2.8,
      );
    }

    if (this.input.consumeKeyPress(kb.grenade) && this.weapons.tryThrowGrenade()) {
      this.launchPlayerGrenade();
    }

    const delta = this.input.consumeMouseDelta();
    this.viewmodel?.addLookDelta(delta.x, delta.y);
    this.player.applyLook(
      { deltaX: delta.x, deltaY: delta.y },
      this.settings,
      this.weapons.getActiveId() === 'leylek' || this.weapons.getActiveId() === 'awm',
      this.weapons.getActiveZoom(),
    );

    const reloadPressed = this.input.consumeKeyPress(kb.reload);
    const firePressed = this.input.consumeMouseButtonPress(0);
    const prevReloadTimer = this.weapons.getActiveState().reloadTimer;
    const prevMag = this.weapons.getActiveState().magAmmo;

    const shot = this.weapons.update({
      dt,
      fireHeld: this.input.isMouseButtonDown(0),
      firePressed,
      reloadPressed,
      inspectPressed: this.input.consumeKeyPress(kb.inspect),
      adsPressed: this.input.consumeMouseButtonPress(2),
      wheelDelta: externalZoomWheel ? 0 : wheelRaw,
      shiftHeld: this.input.isKeyDown(kb.silent) || this.input.isKeyDown('ShiftRight'),
      moveSpeed: this.player.getHorizontalSpeed(),
      grounded: this.player.isGrounded(),
    });

    const stAfter = this.weapons.getActiveState();
    if (prevReloadTimer <= 0 && stAfter.reloadTimer > 0) {
      this.sound.playReload(this.weapons.getActiveId(), this.weapons.isReloadEmpty());
    } else if (firePressed && !shot && prevMag === 0 && this.weapons.getActiveConfig().fireMode !== 'melee') {
      this.sound.playEmptyClick();
    }

    if (shot) {
      this.match.clearPlayerSpawnProtection();
      if (shot.isThrow) {
        this.launchPlayerGrenade();
      } else if (shot.isMelee) {
        this.viewmodel?.setMeleeVariant(shot.meleeVariant ?? 'light_left');
        this.sound.playKukriSlash(Boolean(shot.isHeavyMelee));
        this.performMeleeSwing(shot);
      } else {
        this.fireShot(shot);
      }
    }
  }

  private launchPlayerGrenade(): void {
    if (!this.grenades || !this.botManager) return;
    this.match.clearPlayerSpawnProtection();
    this.sound.playWeaponFire('qumbara', null);
    this.computePlayerAimRay(this.tmpAimOrigin, this.tmpAimDir);
    this.tmpForward.copy(this.tmpAimDir);
    this.tmpGrenadeOrigin
      .copy(this.tmpAimOrigin)
      .addScaledVector(this.tmpForward, 0.7);
    this.tmpGrenadeOrigin.y -= 0.12;
    this.grenades.throwGrenade(
      this.tmpGrenadeOrigin,
      this.tmpForward,
      PLAYER_ID,
      AZ.playerCallsign,
      'alpha',
      this.getSelectedGrenadeId(),
    );
    if (!this.poliqonActive) {
      this.botManager.notifyGunshot(this.tmpGrenadeOrigin, 'alpha');
    }
  }

  private fixedStep(dt: number): void {
    if (!this.player) return;
    const kb = this.settings.keybinds;
    const forward =
      (this.input.isKeyDown(kb.forward) ? 1 : 0) - (this.input.isKeyDown(kb.backward) ? 1 : 0);
    const right =
      (this.input.isKeyDown(kb.right) ? 1 : 0) - (this.input.isKeyDown(kb.left) ? 1 : 0);

    this.player.fixedUpdate(dt, {
      forward,
      right,
      jumpPressed: this.input.consumeKeyPress(kb.jump),
      crouchHeld: this.input.isKeyDown(kb.crouch),
      shiftHeld: this.input.isKeyDown(kb.silent) || this.input.isKeyDown('ShiftRight'),
      isSniperScoped: this.weapons.isSniperScoped(),
      isAds: this.weapons.isAds(),
      activeZoom: this.weapons.getActiveZoom(),
      weaponSpeedMultiplier:
        (this.weapons.getActiveConfig().moveSpeedMultiplier ?? 1.0) * this.activeMoveSpeedMult,
    });
  }

  private performMeleeSwing(shot: ShotEvent): void {
    if (!this.player || !this.botManager || !this.tracerPool) return;
    const cfg = WEAPONS.qarmaq;
    const isHeavy = Boolean(shot.isHeavyMelee);
    const variant = shot.meleeVariant ?? 'light_left';
    this.computePlayerAimRay(this.tmpAimOrigin, this.tmpAimDir);
    this.tmpForward.copy(this.tmpAimDir);

    // Directional camera slash impulse & grounded forward lunge
    if (isHeavy) {
      this.player.addCameraKick(-1.35, -0.45, this.settings.reduceShake);
      this.player.addCameraRollKick(3.6, this.settings.reduceShake);
      this.player.applyMeleeLunge(this.tmpForward, 2.7);
    } else if (variant === 'light_right') {
      this.player.addCameraKick(-0.35, 0.75, this.settings.reduceShake);
      this.player.addCameraRollKick(-2.2, this.settings.reduceShake);
      this.player.applyMeleeLunge(this.tmpForward, 1.5);
    } else {
      this.player.addCameraKick(-0.35, -0.75, this.settings.reduceShake);
      this.player.addCameraRollKick(2.2, this.settings.reduceShake);
      this.player.applyMeleeLunge(this.tmpForward, 1.5);
    }

    const maxRange = isHeavy ? (cfg.heavyRange ?? cfg.range) : cfg.range;
    const yawOffsets = [0, -0.0785, 0.0785]; // 0°, -4.5°, +4.5° horizontal cone sweep
    const wallMeshes = this.mapResult?.wallRaycastMeshes ?? [];
    const hitMeshes = this.getActiveHitMeshes();

    let bestHit: THREE.Intersection | null = null;
    let bestBot: ReturnType<Game['getTargetBotById']> | null = null;
    let bestZone: 'head' | 'body' | 'leg' = 'body';
    let centerWallHit: THREE.Intersection | null = null;

    for (let rIdx = 0; rIdx < yawOffsets.length; rIdx++) {
      const ang = yawOffsets[rIdx];
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      this.tmpRayDir
        .set(
          this.tmpForward.x * cosA - this.tmpForward.z * sinA,
          this.tmpForward.y,
          this.tmpForward.x * sinA + this.tmpForward.z * cosA,
        )
        .normalize();

      this.raycaster.set(this.tmpAimOrigin, this.tmpRayDir);
      this.raycaster.near = 0.05;
      this.raycaster.far = maxRange;

      let wallDist = Infinity;
      if (wallMeshes.length > 0) {
        const wHits = this.raycaster.intersectObjects(wallMeshes, false);
        if (wHits.length > 0) {
          wallDist = wHits[0].distance;
          if (rIdx === 0) centerWallHit = wHits[0];
        }
      }

      const hits = this.raycaster.intersectObjects(hitMeshes, false);
      for (const h of hits) {
        if (h.distance > wallDist) break; // Never slash through walls
        const data = h.object.userData as { targetId: string; zone: 'head' | 'body' | 'leg' };
        const cand = this.getTargetBotById(data.targetId);
        if (!cand || !cand.alive || cand.team === 'alpha') continue;
        if (!bestHit || h.distance < bestHit.distance) {
          bestHit = h;
          bestBot = cand;
          bestZone = data.zone;
        }
        break;
      }
    }

    if (!bestHit || !bestBot) {
      // Wall/crate spark & tactile impact tick when blade hits world geometry
      if (centerWallHit) {
        if (centerWallHit.face) {
          this.tmpNormal
            .copy(centerWallHit.face.normal)
            .transformDirection(centerWallHit.object.matrixWorld);
        } else {
          this.tmpNormal.set(0, 1, 0);
        }
        const surface =
          (centerWallHit.object.userData as WallColliderUserData | undefined)?.surface ?? 'metal';
        this.tracerPool.spawnSurfaceImpact(centerWallHit.point, this.tmpNormal, surface, true);
        if (surface === 'metal') {
          this.sound.playHelmetDeflect();
        } else {
          this.sound.playHitTick(false, false);
        }
      }
      return;
    }

    const victimFwd = bestBot.getForward(this.tmpVec);
    this.tmpAttackDir.set(this.tmpForward.x, 0, this.tmpForward.z).normalize();
    const isBackstab = this.tmpAttackDir.dot(victimFwd) > (cfg.backstabDotThreshold ?? 0.35);
    const baseDamage = isHeavy ? (cfg.heavyDamage ?? cfg.damage) : cfg.damage;
    const backstabDamage = isHeavy
      ? (cfg.heavyBackstabDamage ?? cfg.backstabDamage ?? baseDamage)
      : (cfg.backstabDamage ?? baseDamage);
    const damage = isBackstab ? backstabDamage : baseDamage;

    const res = this.applyDamageToTarget(
      bestBot.id,
      damage,
      isBackstab ? 'head' : bestZone,
      this.player.getFeetPosition(),
    );
    if (!res.applied) return;

    if (bestHit.face) {
      this.tmpNormal.copy(bestHit.face.normal).transformDirection(bestHit.object.matrixWorld);
    } else {
      this.tmpNormal.copy(this.tmpForward).negate();
    }
    this.sound.playHitTick(isBackstab, res.killed);
    this.tracerPool.spawnSurfaceImpact(bestHit.point, this.tmpUp, 'metal', false);
    this.tracerPool.spawnBodyImpactBurst(bestHit.point, this.tmpNormal, isBackstab);
    this.hud.triggerHitMarker(res.killed ? 'kill' : isBackstab ? 'head' : 'body');
    this.hud.showHitToast(null, damage, isBackstab ? AZ.match.backstab : null, res.killed);
    this.lastHitSummary = `${AZ.weapons.qarmaq.name} -${damage}${isBackstab ? ' ★' : ''}`;

    if (res.killed) {
      bestBot.triggerDeath(isBackstab || bestZone === 'head', isHeavy, this.player.getFeetPosition());
      this.handlePlayerKill(bestBot.id, res.botName, res.botTeam, 'qarmaq', false);
    }
  }

  private fireShot(shot: ShotEvent): void {
    if (!this.player || !this.mapResult || !this.botManager || !this.tracerPool || !this.viewmodel) {
      return;
    }

    const shotId = this.nextShotId++;
    const cfg = this.weapons.getActiveConfig();
    const isSniper = shot.weaponId === 'leylek' || shot.weaponId === 'awm';
    const isSmg = shot.weaponId === 'burulgan';
    this.viewmodel.triggerFire(shot.weaponId, shot.dualHand);
    this.sound.playWeaponFire(shot.weaponId, null);
    const shakeScale = this.settings.reduceShake ? 0.3 : 1.0;
    this.shotFovKick = Math.min(
      3.4,
      this.shotFovKick + (isSniper ? 2.6 : shot.weaponId === 'caxmaq' ? 1.1 : 0.6) * shakeScale,
    );
    if (isSniper) {
      this.player.addCameraRollKick(
        (Math.random() < 0.5 ? -1 : 1) * 1.1,
        this.settings.reduceShake,
      );
    } else if (shot.weaponId === 'caxmaq') {
      this.player.addCameraRollKick(
        (Math.random() < 0.5 ? -1 : 1) * 0.45,
        this.settings.reduceShake,
      );
    }
    const isReflexShot =
      shot.weaponId === 'qargi' || (shot.weaponId === 'burulgan' && !this.weapons.isBurulganDual());
    if (isReflexShot && (this.weapons.isAds() || this.debugReflexPreview)) {
      this.hud.triggerAdsMuzzleGlow(this.viewmodel.getActiveMuzzleTintHex());
    }

    if (cfg.loudness) {
      this.botManager.notifyGunshot(this.worldCamera.position, 'alpha');
    }

    this.computePlayerAimRay(this.tmpAimOrigin, this.tmpAimDir);
    this.tmpForward.copy(this.tmpAimDir);
    this.tmpRight.crossVectors(this.tmpForward, this.tmpUp).normalize();
    const dirObj = computeSpreadDirection(this.tmpForward, shot.spreadDeg);
    this.tmpRayDir.set(dirObj.x, dirObj.y, dirObj.z);

    this.raycaster.set(this.tmpAimOrigin, this.tmpRayDir);
    this.raycaster.near = 0.05;
    this.raycaster.far = cfg.range;

    const wallHitsRaw = this.raycaster.intersectObjects(this.mapResult.wallRaycastMeshes, false);
    let botHitsRaw = this.raycaster.intersectObjects(this.getActiveHitMeshes(), false);
    let usedMicroCone = false;

    if (botHitsRaw.length === 0) {
      // Real-FPS 4-direction micro-cone forgiveness sweep (±0.42°), strictly blocked by walls
      const wallDist = wallHitsRaw.length > 0 ? wallHitsRaw[0].distance : cfg.range;
      const offsetRad = THREE.MathUtils.degToRad(0.42);
      const upVec = new THREE.Vector3().crossVectors(this.tmpRight, this.tmpRayDir).normalize();
      const offsets: readonly [number, number][] = [
        [offsetRad, 0],
        [-offsetRad, 0],
        [0, offsetRad],
        [0, -offsetRad],
      ];
      let bestHit: THREE.Intersection | null = null;
      const probeDir = new THREE.Vector3();
      for (const [ox, oy] of offsets) {
        probeDir
          .copy(this.tmpRayDir)
          .addScaledVector(this.tmpRight, ox)
          .addScaledVector(upVec, oy)
          .normalize();
        this.raycaster.set(this.tmpAimOrigin, probeDir);
        const coneHits = this.raycaster.intersectObjects(this.getActiveHitMeshes(), false);
        for (const ch of coneHits) {
          if (ch.distance >= wallDist) break;
          const data = ch.object.userData as { targetId: string; zone: 'head' | 'body' | 'leg' };
          const b = this.getTargetBotById(data.targetId);
          if (!b || !b.alive || b.team === 'alpha') continue;
          if (!bestHit || ch.distance < bestHit.distance) {
            bestHit = ch;
          }
          break;
        }
      }
      if (bestHit) {
        botHitsRaw = [bestHit];
        usedMicroCone = true;
      }
      // Restore raycaster to primary shot direction
      this.raycaster.set(this.tmpAimOrigin, this.tmpRayDir);
    }

    const intersections: BallisticIntersection[] = [];

    for (const h of wallHitsRaw) {
      const data = h.object.userData as WallColliderUserData;
      if (h.face) {
        this.tmpHitNormal.copy(h.face.normal).transformDirection(h.object.matrixWorld);
      } else {
        this.tmpHitNormal.set(0, 1, 0);
      }
      intersections.push({
        kind: 'wall',
        distance: h.distance,
        point: { x: h.point.x, y: h.point.y, z: h.point.z },
        normal: { x: this.tmpHitNormal.x, y: this.tmpHitNormal.y, z: this.tmpHitNormal.z },
        blockId: data.blockId,
        penetrable: data.penetrable,
        surface: data.surface,
      });
    }

    for (const h of botHitsRaw) {
      const data = h.object.userData as { targetId: string; zone: 'head' | 'body' | 'leg' };
      const bot = this.getTargetBotById(data.targetId);
      if (!bot || !bot.alive || bot.team === 'alpha') continue;
      if (h.face) {
        this.tmpHitNormal.copy(h.face.normal).transformDirection(h.object.matrixWorld);
      } else {
        this.tmpHitNormal.set(0, 1, 0);
      }
      intersections.push({
        kind: 'target',
        distance: h.distance,
        point: { x: h.point.x, y: h.point.y, z: h.point.z },
        normal: { x: this.tmpHitNormal.x, y: this.tmpHitNormal.y, z: this.tmpHitNormal.z },
        targetId: data.targetId,
        zone: usedMicroCone && data.zone === 'head' ? 'body' : data.zone,
      });
    }

    const fallbackEnd = {
      x: this.tmpAimOrigin.x + this.tmpRayDir.x * cfg.range,
      y: this.tmpAimOrigin.y + this.tmpRayDir.y * cfg.range,
      z: this.tmpAimOrigin.z + this.tmpRayDir.z * cfg.range,
    };

    const resolution = resolveBulletHits(intersections, cfg, fallbackEnd, {
      ammoDamageMult: this.activeAmmoDamageMult,
      rangeDamageBonus: this.activeRangeDamageBonus,
    });

    const muzzleWorld = this.viewmodel.getMuzzleWorldOffset(
      shot.weaponId,
      this.worldCamera,
      shot.dualHand,
    );
    const endVec = this.tmpVec.set(
      resolution.endPoint.x,
      resolution.endPoint.y,
      resolution.endPoint.z,
    );
    this.tracerPool.spawnTracer(muzzleWorld, endVec, isSniper, cfg.tracerDuration, isSmg);
    this.tracerPool.spawnMuzzleSmoke(muzzleWorld, this.tmpForward, isSniper);
    if (!this.settings.reduceFlash) {
      this.worldMuzzleLight.position.copy(muzzleWorld);
      this.worldMuzzleLight.intensity = isSniper ? 5.6 : isSmg ? 2.8 : 3.6;
    }

    const ejectSign = isSmg && shot.dualHand === 'left' ? -1 : 1;
    this.tmpEjectPos
      .copy(this.worldCamera.position)
      .addScaledVector(this.tmpForward, 0.35)
      .addScaledVector(this.tmpRight, 0.22 * ejectSign);
    this.tmpEjectPos.y -= 0.1;
    this.tmpVec.copy(this.tmpRight).multiplyScalar(ejectSign);
    this.tracerPool.spawnShellCasing(this.tmpEjectPos, this.tmpVec, this.tmpUp, isSniper, isSmg);

    if (isSniper) {
      this.tracerPool.spawnSniperDustWave(muzzleWorld, this.tmpForward);
    }

    for (const w of resolution.wallHits) {
      this.tmpPoint.set(w.point.x, w.point.y, w.point.z);
      this.tmpNormal.set(w.normal.x, w.normal.y, w.normal.z);
      this.tracerPool.spawnSurfaceImpact(this.tmpPoint, this.tmpNormal, w.surface, true);
    }

    let bestMarker: HitMarkerKind | null = null;
    for (const t of resolution.targetHits) {
      const result = this.applyDamageToTarget(
        t.targetId,
        t.damage,
        t.zone,
        this.player.getFeetPosition(),
      );
      if (result.blockedByProtection) {
        this.hud.showHitToast(t.zone, 0, AZ.match.protected, false);
        continue;
      }
      if (!result.applied) continue;

      this.tmpPoint.set(t.point.x, t.point.y, t.point.z);
      this.tmpNormal.set(t.normal.x, t.normal.y, t.normal.z);
      this.tracerPool.spawnSurfaceImpact(this.tmpPoint, this.tmpNormal, 'metal', false);
      this.tracerPool.spawnBodyImpactBurst(this.tmpPoint, this.tmpNormal, t.zone === 'head');
      this.sound.playHitTick(t.zone === 'head', result.killed);
      this.lastHitBotId = t.targetId;
      this.lastHitBotTimer = 1.25;

      if (result.killed && t.zone === 'head') {
        this.tracerPool.spawnVisorShatter(result.headWorldPos);
      }

      const marker: HitMarkerKind = result.killed
        ? 'kill'
        : t.zone === 'head'
          ? 'head'
          : 'body';
      if (
        bestMarker === null ||
        marker === 'kill' ||
        (marker === 'head' && bestMarker === 'body')
      ) {
        bestMarker = marker;
      }

      const pierced = t.piercedCount > 0;
      this.hud.showHitToast(t.zone, t.damage, pierced ? AZ.hud.pierced : null, result.killed);
      this.lastHitSummary = `${AZ.hud.hitZones[t.zone]} -${Math.round(t.damage)}${pierced ? ' · ' + AZ.hud.pierced : ''}`;

      if (result.killed) {
        this.handlePlayerKill(
          t.targetId,
          result.botName,
          result.botTeam,
          shot.weaponId,
          t.zone === 'head',
          shotId,
        );
      }
    }

    if (bestMarker) {
      this.hud.triggerHitMarker(bestMarker);
    }

    this.player.addCameraKick(
      shot.recoilPitchDeg * 0.45 + shot.cameraKickPitchDeg * 0.35,
      shot.recoilYawDeg * 0.35 + shot.cameraKickYawDeg * 0.25,
      this.settings.reduceShake,
    );
  }

  private applyGrenadeExplosion(
    position: THREE.Vector3,
    ownerId: string,
    ownerName: string,
    ownerTeam: 'alpha' | 'bravo',
    variantId: GrenadeVariantId = 'f1',
  ): void {
    if (!this.grenades || !this.botManager || !this.player || !this.tracerPool) return;
    const effect = GRENADES[variantId].effect;
    this.sound.playExplosion(position);
    this.botManager.notifyGunshot(position, ownerTeam);
    if (effect === 'frag' || effect === 'thermite') {
      this.tracerPool.spawnExplosionVfx(position);
    }

    if (this.match.getPlayerState().alive) {
      const feet = this.player.getFeetPosition();
      const blastDist = Math.hypot(
        position.x - feet.x,
        position.y - (feet.y + 1.1),
        position.z - feet.z,
      );
      if (blastDist < 14) {
        const falloff = Math.pow(1 - blastDist / 14, 1.35);
        const pitch = (2.6 + Math.random() * 1.4) * falloff;
        const yaw = (Math.random() - 0.5) * 3.8 * falloff;
        this.player?.addCameraKick(pitch, yaw, this.settings.reduceShake);
      }
    }

    let hitAny = false;
    let killedAny = false;

    const targetsList = this.poliqonActive
      ? this.poliqonTargets.map((t) => t.bot)
      : this.botManager.getBots();

    for (const bot of targetsList) {
      if (!bot.alive || bot.team === ownerTeam) continue;
      const dmg = this.grenades.computeDamageAt(
        position,
        bot.root.position,
        DUZ_ZAVODU_MAP.blocks,
      );
      if (dmg <= 0) continue;

      const res = this.applyDamageToTarget(bot.id, dmg, 'body', position);
      if (res.applied) {
        hitAny = true;
        if (res.killed) {
          killedAny = true;
          if (ownerId === PLAYER_ID) {
            this.handlePlayerKill(bot.id, res.botName, res.botTeam, 'qumbara', false);
          } else {
            this.match.recordKill(
              ownerId,
              ownerName,
              ownerTeam,
              bot.id,
              res.botName,
              res.botTeam,
              'qumbara',
              false,
            );
            if (this.match.getPhase() === 'ended') {
              this.triggerMatchEndSequence();
            }
          }
        }
      }
    }

    if (!this.poliqonActive && this.match.getPlayerState().alive) {
      const blastDmg = this.grenades.computeDamageAt(
        position,
        this.player.getFeetPosition(),
        DUZ_ZAVODU_MAP.blocks,
      );
      if (blastDmg > 0) {
        const isSelfOrFriendly = ownerTeam === 'alpha';
        if (effect === 'flash') {
          if (!isSelfOrFriendly && !this.settings.reduceFlash) {
            this.hud.triggerDamageFlash(0.95);
          }
        } else {
          const appliedRaw = isSelfOrFriendly ? Math.round(blastDmg * 0.5) : blastDmg;
          const res = this.match.applyPlayerDamage(
            appliedRaw,
            ownerId,
            ownerName,
            ownerTeam,
            'qumbara',
            false,
          );
          if (res.applied) {
            const selfDmgApplied = res.appliedDamage ?? appliedRaw;
            this.player?.addDamageFlinch(
              selfDmgApplied / 40,
              Math.random() < 0.5 ? -1 : 1,
              this.settings.reduceShake,
            );
            this.sound.playPlayerWound(selfDmgApplied >= 30);
            this.hud.triggerDamageFlash(Math.min(1, selfDmgApplied / 36));
          }
          if (res.died) {
            this.triggerPlayerDeathCamera(position);
            const death = this.killTracker.recordPlayerDeath(ownerId);
            this.hud.triggerStarShatter(death.shatteredCount);
            this.viewmodel?.triggerKillStarShatter();
          }
          if (this.match.getPhase() === 'ended') {
            this.triggerMatchEndSequence();
          }
        }
      }
    }

    if (hitAny && ownerId === PLAYER_ID) {
      this.sound.playHitTick(false, killedAny);
      this.hud.triggerHitMarker(killedAny ? 'kill' : 'body');
      this.hud.showHitToast(null, 110, AZ.match.grenade, killedAny);
    }
  }

  private mapAnnouncerStingTier(eventId: string): AnnouncerStingTier {
    switch (eventId) {
      case 'headshot':
      case 'marksman':
        return 'headshot';
      case 'double':
      case 'triple':
      case 'storm':
      case 'collateral':
        return 'multi';
      case 'streak5':
      case 'streak10':
        return 'legendary';
      case 'ready_for_war':
      case 'match_draw':
        return 'ready';
      case 'match_win':
        return 'victory';
      case 'match_loss':
        return 'defeat';
      default:
        return 'kill';
    }
  }

  private previewDebugEndScreen(outcome: 'alpha' | 'bravo' = 'alpha'): void {
    const won = outcome === 'alpha';
    const rankProgress = getRankProgress(this.profile.totalXp);
    const alphaScore = won ? 30 : 22;
    const bravoScore = won ? 21 : 30;
    const bonusXp = won ? MATCH_XP_BONUS.win : MATCH_XP_BONUS.loss;
    const killXp = won ? 1450 : 950;

    const alphaRows: ScoreboardRow[] = [
      {
        id: PLAYER_ID,
        name: this.getPlayerDisplayName(),
        team: 'alpha',
        role: 'assault',
        isPlayer: true,
        rankNumber: rankProgress.rankNumber,
        kills: won ? 12 : 8,
        deaths: won ? 4 : 7,
        alive: true,
      },
      {
        id: 'dbg_a1',
        name: 'Tural',
        team: 'alpha',
        role: 'sniper',
        isPlayer: false,
        rankNumber: 14,
        kills: won ? 7 : 5,
        deaths: 5,
        alive: true,
      },
      {
        id: 'dbg_a2',
        name: 'GALE',
        team: 'alpha',
        role: 'assault',
        isPlayer: false,
        rankNumber: 9,
        kills: won ? 5 : 4,
        deaths: 6,
        alive: true,
      },
      {
        id: 'dbg_a3',
        name: 'ROCK',
        team: 'alpha',
        role: 'assault',
        isPlayer: false,
        rankNumber: 7,
        kills: won ? 4 : 3,
        deaths: 6,
        alive: true,
      },
      {
        id: 'dbg_a4',
        name: 'WAVE',
        team: 'alpha',
        role: 'assault',
        isPlayer: false,
        rankNumber: 4,
        kills: 2,
        deaths: 6,
        alive: true,
      },
    ];

    const bravoRows: ScoreboardRow[] = [
      {
        id: 'dbg_b1',
        name: 'RUST',
        team: 'bravo',
        role: 'sniper',
        isPlayer: false,
        rankNumber: 16,
        kills: won ? 6 : 10,
        deaths: 6,
        alive: true,
      },
      {
        id: 'dbg_b2',
        name: 'ANCHOR',
        team: 'bravo',
        role: 'assault',
        isPlayer: false,
        rankNumber: 11,
        kills: won ? 5 : 7,
        deaths: 6,
        alive: true,
      },
      {
        id: 'dbg_b3',
        name: 'HELM',
        team: 'bravo',
        role: 'assault',
        isPlayer: false,
        rankNumber: 8,
        kills: won ? 4 : 6,
        deaths: 6,
        alive: true,
      },
      {
        id: 'dbg_b4',
        name: 'MIST',
        team: 'bravo',
        role: 'assault',
        isPlayer: false,
        rankNumber: 6,
        kills: won ? 3 : 4,
        deaths: 6,
        alive: true,
      },
      {
        id: 'dbg_b5',
        name: 'STORM',
        team: 'bravo',
        role: 'assault',
        isPlayer: false,
        rankNumber: 3,
        kills: 3,
        deaths: 6,
        alive: true,
      },
    ];

    const summary: MatchEndSummary = {
      outcome,
      reason: 'score',
      alphaScore,
      bravoScore,
      board: { alpha: alphaRows, bravo: bravoRows },
      starsCollected: won ? 9 : 5,
      killXp,
      bonusXp,
      totalXpEarned: killXp + bonusXp,
      rankProgress,
      bestStreak: won ? 6 : 3,
    };

    this.hud.showEndScreen(summary);
  }

  private updateHud(dt: number): void {
    if (!this.player || !this.botManager) return;
    const wCfg = this.weapons.getActiveConfig();
    const wSt = this.weapons.getActiveState();
    const effectiveMagSize = this.weapons.getEffectiveMagSize();
    const effectiveReloadTime = this.weapons.getActiveReloadDuration();
    const burulganDual = this.weapons.isBurulganDual();
    const lane = getLaneForPosition(this.player.getFeetPosition().z);
    const pState = this.match.getPlayerState();
    const scores = this.match.getScores();
    const kState = this.killTracker.getState();

    let stance: 'standing' | 'crouching' | 'silent' | 'air' = 'standing';
    if (!this.player.isGrounded()) stance = 'air';
    else if (this.player.isCrouching()) stance = 'crouching';
    else if (this.player.isSilentWalking()) stance = 'silent';

    const spreadDeg = this.weapons.getCurrentSpreadDeg(
      this.player.getHorizontalSpeed(),
      this.player.isGrounded(),
    );

    if (this.lastHitBotTimer > 0) this.lastHitBotTimer = Math.max(0, this.lastHitBotTimer - dt);
    if (this.whizCooldownTimer > 0) this.whizCooldownTimer = Math.max(0, this.whizCooldownTimer - dt);

    const effectiveAds = this.weapons.isAds() || (this.debugReflexPreview && wCfg.id === 'qargi');
    let targetedEnemy: {
      name: string;
      hp: number;
      maxHp: number;
      screenX: number;
      screenY: number;
      recentlyHit: boolean;
    } | null = null;
    const vw = this.container.clientWidth || window.innerWidth;
    const vh = this.container.clientHeight || window.innerHeight;
    if (this.debugTargetHpPreview !== null && this.debugTargetHpPreview > 0) {
      targetedEnemy = {
        name: 'Turan · Sniper',
        hp: this.debugTargetHpPreview,
        maxHp: MATCH_CONFIG.botMaxHp,
        screenX: vw * 0.5,
        screenY: vh * 0.36,
        recentlyHit: true,
      };
    } else if (this.match.getPhase() === 'playing' || this.poliqonActive) {
      const candidates: readonly BotEntity[] = this.poliqonActive
        ? this.poliqonTargets.map((t) => t.bot)
        : this.botManager.getBots();
      this.worldCamera.getWorldDirection(this.tmpForward);
      let bestBot: BotEntity | null = null;
      let bestDot = Math.cos((4.5 * Math.PI) / 180);
      for (const bot of candidates) {
        if (!bot.alive || bot.team === 'alpha') continue;
        const isLastHit = this.lastHitBotTimer > 0 && bot.id === this.lastHitBotId;
        bot.getHeadWorldPosition(this.tmpHeadVec);
        const dir = this.tmpProjVec.copy(this.tmpHeadVec).sub(this.worldCamera.position);
        const dist = dir.length();
        if (dist < 0.5 || dist > 80) continue;
        dir.divideScalar(dist);
        const dot = dir.dot(this.tmpForward);
        if (isLastHit && dot > 0.72) {
          bestBot = bot;
          break;
        }
        if (dot > bestDot) {
          bestDot = dot;
          bestBot = bot;
        }
      }
      if (bestBot) {
        bestBot.getHeadWorldPosition(this.tmpHeadVec);
        const proj = this.tmpProjVec.copy(this.tmpHeadVec).project(this.worldCamera);
        if (proj.z >= -1 && proj.z <= 1) {
          targetedEnemy = {
            name: bestBot.name,
            hp: bestBot.hp,
            maxHp: MATCH_CONFIG.botMaxHp,
            screenX: (proj.x * 0.5 + 0.5) * vw,
            screenY: (-proj.y * 0.5 + 0.5) * vh - 10,
            recentlyHit: this.lastHitBotTimer > 0 && bestBot.id === this.lastHitBotId,
          };
        }
      }
    }

    const miniEntities: MiniMapEntity[] = this.botManager.getMiniMapEntities();

    this.hud.update(dt, {
      phase: this.match.getPhase(),
      weaponId: wCfg.id,
      magAmmo: wSt.magAmmo,
      magSize: effectiveMagSize,
      burulganDual,
      reserveAmmo: wSt.reserveAmmo,
      grenades: this.weapons.getGrenadesRemaining(),
      medkitsRemaining: this.medkitsRemaining,
      medkitProgress:
        this.medkitHealTimer > 0
          ? 1 - this.medkitHealTimer / this.medkitHealDuration
          : 0,
      isReloading: wSt.reloadTimer > 0,
      reloadProgress:
        wSt.reloadTimer > 0 && effectiveReloadTime > 0
          ? 1 - wSt.reloadTimer / effectiveReloadTime
          : 0,
      isAds: effectiveAds,
      isSniperScoped: this.weapons.isSniperScoped(),
      activeZoom: this.weapons.getActiveZoom(),
      holdingBreath: this.weapons.isHoldingBreath(),
      breathRatio: this.weapons.getBreathRatio(),
      spreadDeg,
      lane,
      stance,
      hp: this.poliqonActive ? pState.maxHp : pState.hp,
      maxHp: pState.maxHp,
      alive: pState.alive,
      respawnTimer: pState.respawnTimer,
      protectionTimer: pState.protectionTimer,
      lastKillerName: pState.lastKillerName,
      lastKillerWeapon: pState.lastKillerWeapon,
      alphaScore: scores.alpha,
      bravoScore: scores.bravo,
      scoreLimit: scores.limit,
      timeRemaining: this.match.getTimeRemaining(),
      killFeed: this.poliqonActive ? this.poliqonDemoKillFeed : this.match.getKillFeed(),
      playerYaw: this.player.getYaw(),
      damageIndicators: this.damageIndicators,
      playerX: this.player.getFeetPosition().x,
      playerZ: this.player.getFeetPosition().z,
      miniMapEntities: miniEntities,
      targetedEnemy,
      scoreboardVisible: this.input.isKeyDown(this.settings.keybinds.scoreboard),
      scoreboard: this.match.getScoreboard(),
      currentStreak: kState.currentStreak,
      grandStars: kState.grandStars,
      rowIgnited: kState.rowIgnited,
    });

    if (this.hud.isDebugVisible()) {
      const p = this.player.getFeetPosition();
      const bc = this.botManager.getActiveCount();
      const rStats = this.getLastRenderStats();
      this.hud.updateDebug({
        fps: this.fpsSmoothed,
        frameMs: this.lastFrameMs,
        drawCalls: rStats.calls,
        triangles: rStats.triangles,
        x: p.x,
        y: p.y,
        z: p.z,
        speed: this.player.getSpeed(),
        stance: AZ.stances[stance],
        grounded: this.player.isGrounded(),
        weaponId: wCfg.id,
        spreadDeg,
        botsInfo: `${bc.alive}/${bc.total} · ${this.navMesh?.isReady() ? 'NM OK' : 'NO NM'}`,
        breathSec: this.weapons.getBreathSeconds(),
        lastHit: this.lastHitSummary,
      });
    }
  }

  private renderFrame(): void {
    if (this.showcaseState.active && this.showcaseState.mode === 'character' && this.heroShowcase) {
      this.heroShowcase.render(this.renderer);
      return;
    }
    if (!this.viewmodel) return;
    if (!this.postProcess?.render(performance.now() * 0.001)) {
      const prevAutoReset = this.renderer.info.autoReset;
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
      this.renderer.clear();
      this.renderer.render(this.worldScene, this.worldCamera);
      this.renderer.clearDepth();
      this.renderer.render(this.viewmodel.scene, this.viewmodel.camera);
      this.lastDirectCalls = this.renderer.info.render.calls;
      this.lastDirectTriangles = this.renderer.info.render.triangles;
      this.renderer.info.autoReset = prevAutoReset;
    }
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const aspect = w / h;
    this.worldCamera.aspect = aspect;
    this.worldCamera.updateProjectionMatrix();
    this.viewmodel?.setAspect(aspect);
    this.heroShowcase?.setAspect(aspect);
    this.renderer.setSize(w, h);
    this.postProcess?.setSize(w, h, this.renderer.getPixelRatio());
  }
}
