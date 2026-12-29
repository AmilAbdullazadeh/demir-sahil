import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { GrenadeVariantId } from '../config/grenades';
import type { StarEffect, StarVariant } from '../config/killSystem';
import type { WeaponSkinSpec } from '../config/ranks';
import { WEAPON_ORDER, type WeaponId } from '../config/weapons';
import { KillStar3D } from '../vfx/KillStar3D';
import { WeaponAssetLoader, type LoadedFpsHands } from './WeaponAssetLoader';
import {
  createAwmModel,
  createBurulganModel,
  createCaxmaqModel,
  createLeylekModel,
  createQargiModel,
  createQarmaqModel,
  createQumbaraModel,
  type WeaponModelRig,
} from './WeaponModels';
import type { MeleeVariant, WeaponAnimState } from './WeaponSystem';
import {
  createViewmodelEnvMap,
  createWeaponTexturePack,
  type WeaponTexturePack,
} from './WeaponTextures';

interface Pose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

const HIP_POSES: Record<WeaponId, Pose> = {
  qargi: { x: 0.195, y: -0.152, z: -0.52, rx: 0.035, ry: 0.105, rz: 0.035 },
  leylek: { x: 0.205, y: -0.148, z: -0.44, rx: 0.035, ry: -0.055, rz: 0.04 },
  awm: { x: 0.2, y: -0.142, z: -0.45, rx: 0.032, ry: -0.05, rz: 0.036 },
  burulgan: { x: 0.19, y: -0.135, z: -0.45, rx: 0.025, ry: -0.04, rz: 0.02 },
  caxmaq: { x: 0.175, y: -0.150, z: -0.40, rx: 0.015, ry: -0.04, rz: 0.01 },
  qarmaq: { x: 0.165, y: -0.125, z: -0.41, rx: -0.02, ry: 1.08, rz: 0.06 },
  qumbara: { x: 0.16, y: -0.095, z: -0.36, rx: 0.04, ry: -0.18, rz: 0.06 },
};

const DUAL_BURULGAN_RIGHT_POSE: Pose = {
  x: 0.235,
  y: -0.125,
  z: -0.52,
  rx: 0.03,
  ry: 0.05,
  rz: -0.025,
};

const DUAL_BURULGAN_LEFT_POSE: Pose = {
  x: -0.235,
  y: -0.125,
  z: -0.52,
  rx: 0.03,
  ry: -0.05,
  rz: 0.025,
};

// Positive +2.92 rad folds burulgan StockGroup forward cleanly outside its right (+X) flank.
const FOLDED_STOCK_YAW = 2.92;

const ADS_POSES: Record<WeaponId, Pose> = {
  qargi: { x: 0.0, y: -0.115, z: -0.22, rx: 0, ry: 0, rz: 0 },
  leylek: { x: 0.0, y: -0.098, z: -0.3, rx: 0, ry: 0, rz: 0 },
  awm: { x: 0.0, y: -0.095, z: -0.3, rx: 0, ry: 0, rz: 0 },
  caxmaq: { x: 0.0, y: -0.056, z: -0.3, rx: 0, ry: 0, rz: 0 },
  qarmaq: { x: 0.23, y: -0.22, z: -0.38, rx: 0.08, ry: -0.24, rz: 0.12 },
  burulgan: { x: 0.0, y: -0.058, z: -0.28, rx: 0, ry: 0, rz: 0 },
  qumbara: { x: 0.2, y: -0.21, z: -0.36, rx: 0.04, ry: -0.15, rz: 0.08 },
};

interface SpringTuning {
  readonly zK: number;
  readonly zC: number;
  readonly pitchK: number;
  readonly pitchC: number;
  readonly yawK: number;
  readonly yawC: number;
  readonly rollK: number;
  readonly rollC: number;
}

interface ReloadIkOffset {
  readonly magX: number;
  readonly magY: number;
  readonly magZ: number;
  readonly boltX: number;
  readonly boltY: number;
  readonly boltZ: number;
}

/**
 * Lightweight zero-allocation second-order damped spring for crisp FPS recoil
 * recovery with sub-step clamping for large-dt stability.
 */
class SpringAxis {
  public pos = 0;
  public vel = 0;

  public impulse(v: number): void {
    this.vel += v;
  }

  public step(dt: number, stiffness: number, damping: number): void {
    let remaining = Math.min(Math.max(dt, 0), 0.1);
    const maxSubStep = 1 / 120;
    while (remaining > 1e-6) {
      const h = remaining > maxSubStep ? maxSubStep : remaining;
      const accel = -stiffness * this.pos - damping * this.vel;
      this.vel += accel * h;
      this.pos += this.vel * h;
      remaining -= h;
    }
    if (Math.abs(this.pos) < 1e-5 && Math.abs(this.vel) < 1e-5) {
      this.pos = 0;
      this.vel = 0;
    }
  }
}

const DEFAULT_SPRING: SpringTuning = {
  zK: 340,
  zC: 29,
  pitchK: 295,
  pitchC: 26,
  yawK: 250,
  yawC: 24,
  rollK: 285,
  rollC: 25,
};

const RECOIL_TUNING: Record<WeaponId, SpringTuning> = {
  qargi: DEFAULT_SPRING,
  leylek: {
    zK: 190,
    zC: 21,
    pitchK: 175,
    pitchC: 19,
    yawK: 140,
    yawC: 17,
    rollK: 135,
    rollC: 16,
  },
  awm: {
    zK: 215,
    zC: 22,
    pitchK: 195,
    pitchC: 20,
    yawK: 155,
    yawC: 18,
    rollK: 145,
    rollC: 17,
  },
  burulgan: {
    zK: 480,
    zC: 34,
    pitchK: 445,
    pitchC: 32,
    yawK: 395,
    yawC: 30,
    rollK: 410,
    rollC: 29,
  },
  caxmaq: {
    zK: 365,
    zC: 30,
    pitchK: 290,
    pitchC: 24,
    yawK: 300,
    yawC: 26,
    rollK: 325,
    rollC: 26,
  },
  qarmaq: DEFAULT_SPRING,
  qumbara: DEFAULT_SPRING,
};

export interface ViewmodelMotionContext {
  isReloadEmpty?: boolean;
  isSlideLocked?: boolean;
  isCrouching?: boolean;
  isSilent?: boolean;
  strafeTiltRad?: number;
  landDipOffset?: number;
}

interface HandCalib {
  readonly rightPos?: readonly [number, number, number];
  readonly rightRot?: readonly [number, number, number];
  readonly rightScale?: number;
  readonly leftPos?: readonly [number, number, number];
  readonly leftRot?: readonly [number, number, number];
  readonly leftScale?: number;
}

// Local offsets inside rightHandGroup / leftHandGroup for anatomical fps_hands.glb meshes
// (origin at palm center, fingers along -Z, forearm extending +Z).
const FPS_HAND_CALIBRATION: Record<WeaponId, HandCalib> = {
  qargi: {
    rightPos: [0.008, -0.018, 0.02],
    rightRot: [0.42, -0.06, -0.08],
    rightScale: 0.92,
    leftPos: [-0.01, -0.022, 0.026],
    leftRot: [0.18, 0.14, 1.38],
    leftScale: 0.94,
  },
  leylek: {
    rightPos: [0.008, -0.02, 0.024],
    rightRot: [0.42, -0.06, -0.08],
    rightScale: 0.94,
    leftPos: [-0.012, -0.024, 0.028],
    leftRot: [0.16, 0.12, 1.42],
    leftScale: 0.96,
  },
  awm: {
    rightPos: [0.008, -0.02, 0.024],
    rightRot: [0.42, -0.06, -0.08],
    rightScale: 0.94,
    leftPos: [-0.012, -0.024, 0.028],
    leftRot: [0.16, 0.12, 1.42],
    leftScale: 0.96,
  },
  burulgan: {
    rightPos: [0.008, -0.018, 0.018],
    rightRot: [0.42, -0.04, -0.06],
    rightScale: 0.9,
    leftPos: [-0.01, -0.02, 0.022],
    leftRot: [0.22, 0.12, 1.32],
    leftScale: 0.92,
  },
  caxmaq: {
    rightPos: [0.008, -0.014, 0.014],
    rightRot: [0.46, -0.04, -0.06],
    rightScale: 0.9,
    // Modern two-handed thumbs-forward support cup wrapped under/around right grip
    leftPos: [-0.014, -0.018, 0.028],
    leftRot: [0.22, 0.18, 0.42],
    leftScale: 0.92,
  },
  qarmaq: {
    rightPos: [0.008, -0.014, 0.016],
    rightRot: [0.48, -0.08, -0.14],
    rightScale: 0.9,
    leftPos: [-0.008, -0.01, 0.018],
    leftRot: [0.08, 0.16, 0.48],
    leftScale: 0.92,
  },
  qumbara: {
    rightPos: [0.01, -0.018, 0.014],
    rightRot: [0.44, -0.04, -0.18],
    rightScale: 0.88,
    leftPos: [-0.012, 0.006, 0.022],
    leftRot: [0.12, 0.24, 0.56],
    leftScale: 0.9,
  },
};

const RELOAD_IK_OFFSETS: Partial<Record<WeaponId, ReloadIkOffset>> = {
  // Bullpup rear magwell & left-side forward charging handle (aligned to QARĞI A3 sockets)
  qargi: {
    magX: 0.016,
    magY: -0.024,
    magZ: 0.347,
    boltX: -0.028,
    boltY: 0.128,
    boltZ: 0.06,
  },
  // Extended forward-raked stick mag & left charging knob
  burulgan: {
    magX: 0.02,
    magY: 0.0,
    magZ: 0.092,
    boltX: -0.024,
    boltY: 0.199,
    boltZ: 0.093,
  },
  // Detachable 5-round box mag & receiver charging reach
  leylek: {
    magX: 0.024,
    magY: -0.032,
    magZ: 0.25,
    boltX: 0.015,
    boltY: 0.085,
    boltZ: 0.36,
  },
  awm: {
    magX: 0.02,
    magY: -0.028,
    magZ: 0.22,
    boltX: 0.015,
    boltY: 0.082,
    boltZ: 0.3,
  },
  // Glock-18 grip magwell & rear slide serrations
  caxmaq: {
    magX: -0.006,
    magY: -0.022,
    magZ: 0.018,
    boltX: -0.012,
    boltY: 0.088,
    boltZ: 0.01,
  },
};

interface ShowcaseFraming {
  readonly centerY: number;
  readonly centerZ: number;
  readonly baseDist: number;
  readonly screenX: number;
  readonly screenY: number;
}

const SHOWCASE_FRAMING: Record<WeaponId, ShowcaseFraming> = {
  qargi: { centerY: 0.02, centerZ: -0.04, baseDist: -1.22, screenX: 0.0, screenY: 0.02 },
  leylek: { centerY: 0.02, centerZ: -0.32, baseDist: -2.05, screenX: 0.0, screenY: 0.02 },
  awm: { centerY: 0.01, centerZ: -0.14, baseDist: -2.02, screenX: 0.0, screenY: 0.02 },
  burulgan: { centerY: -0.02, centerZ: -0.06, baseDist: -1.16, screenX: 0.0, screenY: 0.02 },
  caxmaq: { centerY: -0.04, centerZ: -0.08, baseDist: -0.68, screenX: 0.0, screenY: 0.02 },
  qarmaq: { centerY: -0.02, centerZ: -0.09, baseDist: -0.92, screenX: 0.0, screenY: 0.02 },
  qumbara: { centerY: 0.0, centerZ: 0.0, baseDist: -0.55, screenX: 0.0, screenY: 0.02 },
};

const SHOWCASE_DUAL_BURULGAN_FRAMING: ShowcaseFraming = {
  centerY: -0.02,
  centerZ: -0.12,
  baseDist: -1.52,
  screenX: 0.0,
  screenY: 0.02,
};
const SHOWCASE_DUAL_HALF_SPACING = 0.24;

const FALLBACK_RELOAD_IK: ReloadIkOffset = {
  magX: 0.02,
  magY: -0.02,
  magZ: 0.14,
  boltX: -0.02,
  boltY: 0.12,
  boltZ: 0.08,
};

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/**
 * Dedicated viewmodel scene & camera rendered after clearing the depth buffer
 * so weapon geometry never clips through walls. Uses a studio PMREM environment
 * map, procedural PBR weapon textures, second-order spring-damper recoil,
 * split-hand reload and bolt IK, smooth mouse-look inertia, pendulum charm
 * physics, dynamic muzzle lighting, and full draw/fire/bolt/reload/inspect
 * animations.
 */
export class ViewmodelRig {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  private readonly textures: WeaponTexturePack;
  private readonly envMap: THREE.Texture | null;
  private readonly rigs: Record<WeaponId, WeaponModelRig>;
  private burulganDualLeft: WeaponModelRig;
  private dualLeftMagBaseY = 0;
  private dualLeftBoltBaseZ = 0;
  private dualLeftBaseRightHandPos = new THREE.Vector3();
  private dualLeftBaseRightHandRot = new THREE.Euler();
  private readonly retiredProceduralRigs: WeaponModelRig[] = [];
  private readonly assetLoader: WeaponAssetLoader | null = null;
  private readonly magBaseY: Record<WeaponId, number>;
  private readonly magBaseRotX: Record<WeaponId, number>;
  private readonly boltBaseZ: Record<WeaponId, number>;
  private readonly leftHandBasePos: Record<WeaponId, THREE.Vector3>;
  private readonly leftHandBaseRot: Record<WeaponId, THREE.Euler>;
  private readonly rightHandBasePos: Record<WeaponId, THREE.Vector3>;
  private readonly rightHandBaseRot: Record<WeaponId, THREE.Euler>;
  private readonly leftGripMeshes: Partial<Record<WeaponId, THREE.Object3D>> = {};
  private readonly leftOpenMeshes: Partial<Record<WeaponId, THREE.Object3D>> = {};
  private activeSkin: WeaponSkinSpec | null = null;
  private disposed = false;

  private burulganDual = false;
  private grenadeVariant: GrenadeVariantId = 'f1';
  private qumbaraSetVariant: ((variantId: GrenadeVariantId) => void) | null = null;
  private stockFoldBlend = 0;
  private showcaseNextDualHand: 'right' | 'left' = 'right';
  private meleeVariant: MeleeVariant = 'light_left';
  private showcaseMeleeVariant: MeleeVariant = 'light_left';
  private showcaseNextMeleeVariant: MeleeVariant = 'light_left';

  private adsBlend = 0;
  private sprintBlend = 0;
  private knifeSprintBlend = 0;
  private crouchBlend = 0;
  private recentFireTimer = 0;
  private slideKick = 0;
  private leftSlideKick = 0;
  private readonly recoilZ = new SpringAxis();
  private readonly recoilPitch = new SpringAxis();
  private readonly recoilYaw = new SpringAxis();
  private readonly recoilRoll = new SpringAxis();
  private recoilRollSign = 1;
  private muzzleFlashTimer = 0;

  private readonly leftRecoilZ = new SpringAxis();
  private readonly leftRecoilPitch = new SpringAxis();
  private readonly leftRecoilYaw = new SpringAxis();
  private readonly leftRecoilRoll = new SpringAxis();
  private leftRecoilRollSign = -1;
  private leftMuzzleFlashTimer = 0;

  private swayTime = 0;
  private currentId: WeaponId = 'qargi';
  private reduceFlash = false;

  // Mouse-look weapon inertia / lag
  private swayLagX = 0;
  private swayLagY = 0;
  private swayRoll = 0;

  // Pendulum physics for hanging golden 8-point compass charm
  private charmAngleZ = 0;
  private charmVelZ = 0;
  private charmAngleX = 0;
  private charmVelX = 0;

  // Silahxana 360° turntable showcase animation state
  private showcaseAnim: WeaponAnimState = 'idle';
  private showcaseTimer = 0;
  private showcaseDuration = 0.5;

  private readonly muzzleLight = new THREE.PointLight(0xffb85c, 0, 3.6);
  private readonly leftMuzzleLight = new THREE.PointLight(0xffb85c, 0, 3.6);
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly edgeLight: THREE.DirectionalLight;
  private readonly tmpMuzzlePos = new THREE.Vector3();
  private readonly tmpLeftMuzzlePos = new THREE.Vector3();
  private readonly tmpCenterOffset = new THREE.Vector3();
  private readonly tmpLaserStart = new THREE.Vector3();
  private readonly tmpLaserEnd = new THREE.Vector3();
  private readonly tmpLaserDir = new THREE.Vector3();
  private readonly laserUp = new THREE.Vector3(0, 1, 0);
  private readonly laserGeo: THREE.CylinderGeometry;
  private readonly laserMat: THREE.MeshBasicMaterial;
  private readonly laserBeam: THREE.Mesh;
  private readonly slashArcGeo: THREE.BufferGeometry;
  private readonly slashArcMat: THREE.MeshBasicMaterial;
  private readonly slashArcMesh: THREE.Mesh;
  private readonly slashArcSegments = 28;
  private slashArcPaintedHeavy: boolean | null = null;
  private lastLaserDist = 5.5;
  private laserAllowed = true;
  private isShowcaseLighting = false;
  private readonly killStar3D = new KillStar3D();

  constructor(aspect: number, renderer?: THREE.WebGLRenderer) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.04, 8);
    this.scene.add(this.camera);

    this.textures = createWeaponTexturePack();
    this.envMap = renderer ? this.buildEnvironmentMap(renderer) : null;
    if (this.envMap) {
      this.scene.environment = this.envMap;
    }

    this.hemiLight = new THREE.HemisphereLight(0xf2f7fb, 0x6f6b61, 1.05);
    this.scene.add(this.hemiLight);
    this.keyLight = new THREE.DirectionalLight(0xfff4da, 2.1);
    this.keyLight.position.set(1.8, 3.2, 2.4);
    this.scene.add(this.keyLight);
    this.rimLight = new THREE.DirectionalLight(0x5ec6d4, 1.25);
    this.rimLight.position.set(-2.4, 1.4, -1.2);
    this.scene.add(this.rimLight);
    this.fillLight = new THREE.DirectionalLight(0xffebd0, 0.65);
    this.fillLight.position.set(0.6, -1.5, 2.2);
    this.scene.add(this.fillLight);
    this.edgeLight = new THREE.DirectionalLight(0xeef6ff, 0.55);
    this.edgeLight.position.set(0.2, 2.6, -2.2);
    this.scene.add(this.edgeLight);
    this.scene.add(this.muzzleLight);
    this.scene.add(this.leftMuzzleLight);
    this.scene.add(this.killStar3D.root);

    this.laserGeo = new THREE.CylinderGeometry(0.0013, 0.0013, 1, 6);
    this.laserMat = new THREE.MeshBasicMaterial({
      color: 0xff2820,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.laserBeam = new THREE.Mesh(this.laserGeo, this.laserMat);
    this.laserBeam.name = 'TacticalLaserBeam';
    this.laserBeam.visible = false;
    this.laserBeam.frustumCulled = false;
    this.scene.add(this.laserBeam);

    const { geometry: slashGeo, material: slashMat, mesh: slashMesh } = this.createSlashArcRibbon();
    this.slashArcGeo = slashGeo;
    this.slashArcMat = slashMat;
    this.slashArcMesh = slashMesh;
    this.paintSlashArcColors(false);
    this.camera.add(this.slashArcMesh);

    this.rigs = {
      qargi: createQargiModel(this.textures),
      leylek: createLeylekModel(this.textures),
      awm: createAwmModel(this.textures),
      caxmaq: createCaxmaqModel(this.textures),
      qarmaq: createQarmaqModel(this.textures),
      burulgan: createBurulganModel(this.textures),
      qumbara: createQumbaraModel(this.textures),
    };
    // Dedicated non-mirrored second SMG instance for akimbo dual-wield (never scale.x = -1).
    this.burulganDualLeft = createBurulganModel(this.textures);
    this.burulganDualLeft.root.visible = false;
    if (this.burulganDualLeft.stockGroup) {
      this.burulganDualLeft.stockGroup.rotation.y = FOLDED_STOCK_YAW;
    }
    if (this.burulganDualLeft.leftHandGroup) {
      this.burulganDualLeft.leftHandGroup.visible = false;
    }
    if (this.burulganDualLeft.charmGroup) {
      this.burulganDualLeft.charmGroup.visible = false;
    }
    this.dualLeftMagBaseY = this.burulganDualLeft.magGroup.position.y;
    this.dualLeftBoltBaseZ = this.burulganDualLeft.boltGroup.position.z;
    if (this.burulganDualLeft.rightHandGroup) {
      this.dualLeftBaseRightHandPos.copy(this.burulganDualLeft.rightHandGroup.position);
      this.dualLeftBaseRightHandRot.copy(this.burulganDualLeft.rightHandGroup.rotation);
    }
    this.magBaseY = {
      qargi: this.rigs.qargi.magGroup.position.y,
      leylek: this.rigs.leylek.magGroup.position.y,
      awm: this.rigs.awm.magGroup.position.y,
      caxmaq: this.rigs.caxmaq.magGroup.position.y,
      qarmaq: this.rigs.qarmaq.magGroup.position.y,
      burulgan: this.rigs.burulgan.magGroup.position.y,
      qumbara: this.rigs.qumbara.magGroup.position.y,
    };
    this.magBaseRotX = {
      qargi: 0.17,
      leylek: 0,
      awm: 0,
      caxmaq: 0,
      qarmaq: 0,
      burulgan: -0.19,
      qumbara: 0,
    };
    this.boltBaseZ = {
      qargi: this.rigs.qargi.boltGroup.position.z,
      leylek: this.rigs.leylek.boltGroup.position.z,
      awm: this.rigs.awm.boltGroup.position.z,
      caxmaq: this.rigs.caxmaq.boltGroup.position.z,
      qarmaq: this.rigs.qarmaq.boltGroup.position.z,
      burulgan: this.rigs.burulgan.boltGroup.position.z,
      qumbara: this.rigs.qumbara.boltGroup.position.z,
    };

    const capturePos = (hand?: THREE.Group): THREE.Vector3 =>
      hand ? hand.position.clone() : new THREE.Vector3();
    const captureRot = (hand?: THREE.Group): THREE.Euler =>
      hand ? hand.rotation.clone() : new THREE.Euler();

    this.leftHandBasePos = {
      qargi: capturePos(this.rigs.qargi.leftHandGroup),
      leylek: capturePos(this.rigs.leylek.leftHandGroup),
      awm: capturePos(this.rigs.awm.leftHandGroup),
      caxmaq: capturePos(this.rigs.caxmaq.leftHandGroup),
      qarmaq: capturePos(this.rigs.qarmaq.leftHandGroup),
      burulgan: capturePos(this.rigs.burulgan.leftHandGroup),
      qumbara: capturePos(this.rigs.qumbara.leftHandGroup),
    };
    this.leftHandBaseRot = {
      qargi: captureRot(this.rigs.qargi.leftHandGroup),
      leylek: captureRot(this.rigs.leylek.leftHandGroup),
      awm: captureRot(this.rigs.awm.leftHandGroup),
      caxmaq: captureRot(this.rigs.caxmaq.leftHandGroup),
      qarmaq: captureRot(this.rigs.qarmaq.leftHandGroup),
      burulgan: captureRot(this.rigs.burulgan.leftHandGroup),
      qumbara: captureRot(this.rigs.qumbara.leftHandGroup),
    };
    this.rightHandBasePos = {
      qargi: capturePos(this.rigs.qargi.rightHandGroup),
      leylek: capturePos(this.rigs.leylek.rightHandGroup),
      awm: capturePos(this.rigs.awm.rightHandGroup),
      caxmaq: capturePos(this.rigs.caxmaq.rightHandGroup),
      qarmaq: capturePos(this.rigs.qarmaq.rightHandGroup),
      burulgan: capturePos(this.rigs.burulgan.rightHandGroup),
      qumbara: capturePos(this.rigs.qumbara.rightHandGroup),
    };
    this.rightHandBaseRot = {
      qargi: captureRot(this.rigs.qargi.rightHandGroup),
      leylek: captureRot(this.rigs.leylek.rightHandGroup),
      awm: captureRot(this.rigs.awm.rightHandGroup),
      caxmaq: captureRot(this.rigs.caxmaq.rightHandGroup),
      qarmaq: captureRot(this.rigs.qarmaq.rightHandGroup),
      burulgan: captureRot(this.rigs.burulgan.rightHandGroup),
      qumbara: captureRot(this.rigs.qumbara.rightHandGroup),
    };

    // Position the Kukri off-hand guard cleanly at lower-left under the diagonal blade pose.
    this.leftHandBasePos.qarmaq.set(-0.2, 0.015, -0.31);
    this.leftHandBaseRot.qarmaq.set(0.22, -0.72, 0.18);
    if (this.rigs.qarmaq.leftHandGroup) {
      this.rigs.qarmaq.leftHandGroup.position.copy(this.leftHandBasePos.qarmaq);
      this.rigs.qarmaq.leftHandGroup.rotation.copy(this.leftHandBaseRot.qarmaq);
    }

    this.scene.add(this.rigs.qargi.root);
    this.rigs.qargi.root.position.set(HIP_POSES.qargi.x, HIP_POSES.qargi.y, HIP_POSES.qargi.z);
    this.rigs.qargi.root.rotation.set(HIP_POSES.qargi.rx, HIP_POSES.qargi.ry, HIP_POSES.qargi.rz);
    this.scene.add(this.rigs.leylek.root);
    this.scene.add(this.rigs.awm.root);
    this.scene.add(this.rigs.caxmaq.root);
    this.scene.add(this.rigs.qarmaq.root);
    this.scene.add(this.rigs.burulgan.root);
    this.scene.add(this.burulganDualLeft.root);
    this.scene.add(this.rigs.qumbara.root);
    this.rigs.leylek.root.visible = false;
    this.rigs.awm.root.visible = false;
    this.rigs.caxmaq.root.visible = false;
    this.rigs.qarmaq.root.visible = false;
    this.rigs.burulgan.root.visible = false;
    this.burulganDualLeft.root.visible = false;
    this.rigs.qumbara.root.visible = false;

    if (typeof window !== 'undefined') {
      this.assetLoader = new WeaponAssetLoader();
      this.loadExternalWeapons();
    }
  }

  private buildEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.Texture | null {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const rt = pmrem.fromScene(roomEnv, 0.04);
      roomEnv.dispose();
      pmrem.dispose();
      return rt.texture;
    } catch {
      return createViewmodelEnvMap(renderer);
    }
  }

  private installFpsHands(hands: LoadedFpsHands): void {
    const clearChildren = (group: THREE.Group): void => {
      for (const child of [...group.children]) {
        group.remove(child);
      }
    };

    for (const id of WEAPON_ORDER) {
      const rig = this.rigs[id];
      const calib = FPS_HAND_CALIBRATION[id];
      if (rig.rightHandGroup) {
        clearChildren(rig.rightHandGroup);
        const rh = hands.rightHand.clone(true);
        rh.position.set(...(calib.rightPos ?? [0, 0, 0]));
        rh.rotation.set(...(calib.rightRot ?? [0, 0, 0]));
        rh.scale.setScalar(calib.rightScale ?? 0.94);
        rig.rightHandGroup.add(rh);
      }
      if (rig.leftHandGroup) {
        clearChildren(rig.leftHandGroup);
        const lhGrip = hands.leftHand.clone(true);
        lhGrip.position.set(...(calib.leftPos ?? [0, 0, 0]));
        lhGrip.rotation.set(...(calib.leftRot ?? [0, 0, 0]));
        lhGrip.scale.setScalar(calib.leftScale ?? 0.94);
        rig.leftHandGroup.add(lhGrip);
        this.leftGripMeshes[id] = lhGrip;

        const lhOpen = hands.leftHandOpen.clone(true);
        lhOpen.position.set(...(calib.leftPos ?? [0, 0, 0]));
        lhOpen.rotation.set(...(calib.leftRot ?? [0, 0, 0]));
        lhOpen.scale.setScalar(calib.leftScale ?? 0.94);
        lhOpen.visible = false;
        rig.leftHandGroup.add(lhOpen);
        this.leftOpenMeshes[id] = lhOpen;
      }
    }

    // Give dual-wield left SMG a real LEFT hand on its pistol grip (never a second right hand!)
    if (this.burulganDualLeft.rightHandGroup) {
      clearChildren(this.burulganDualLeft.rightHandGroup);
      const lhDual = hands.leftHand.clone(true);
      lhDual.position.set(-0.008, -0.018, 0.018);
      lhDual.rotation.set(0.42, 0.04, 0.06);
      lhDual.scale.setScalar(0.9);
      this.burulganDualLeft.rightHandGroup.add(lhDual);
    }
  }

  private setLeftHandOpen(weaponId: WeaponId, open: boolean): void {
    const grip = this.leftGripMeshes[weaponId];
    const op = this.leftOpenMeshes[weaponId];
    if (!grip || !op) return;
    grip.visible = !open;
    op.visible = open;
  }

  private loadExternalWeapons(): void {
    const loader = this.assetLoader;
    if (!loader) return;

    loader
      .loadFpsHands()
      .then((hands) => {
        if (!hands || this.disposed) return;
        this.installFpsHands(hands);
      })
      .catch(() => {
        // Keep procedural fallback gloves if fps_hands.glb cannot be loaded.
      });

    for (const id of WEAPON_ORDER) {
      loader
        .loadWeapon(id)
        .then((loaded) => {
          if (!loaded || this.disposed) return;

          const oldRig = this.rigs[id];
          const { handsGroup, charmGroup, muzzleFlash } = oldRig;

          loaded.root.visible = oldRig.root.visible;
          loaded.root.position.copy(oldRig.root.position);
          loaded.root.rotation.copy(oldRig.root.rotation);

          loaded.root.add(handsGroup);
          if (charmGroup) {
            loaded.root.add(charmGroup);
            if (id === 'qargi' && loaded.handRSocket) {
              charmGroup.position.set(-0.029, 0.024, -0.095);
            }
          }
          loaded.muzzlePoint.add(muzzleFlash);

          if (loaded.handRSocket || loaded.handLSocket) {
            loaded.root.updateMatrixWorld(true);
            const invRoot = new THREE.Matrix4().copy(loaded.root.matrixWorld).invert();
            const sockPos = new THREE.Vector3();
            if (loaded.handRSocket && oldRig.rightHandGroup) {
              sockPos.setFromMatrixPosition(loaded.handRSocket.matrixWorld).applyMatrix4(invRoot);
              oldRig.rightHandGroup.position.set(sockPos.x + 0.012, sockPos.y - 0.002, sockPos.z + 0.004);
              this.rightHandBasePos[id].copy(oldRig.rightHandGroup.position);
            }
            if (loaded.handLSocket && oldRig.leftHandGroup) {
              sockPos.setFromMatrixPosition(loaded.handLSocket.matrixWorld).applyMatrix4(invRoot);
              oldRig.leftHandGroup.position.set(sockPos.x - 0.016, sockPos.y - 0.012, sockPos.z);
              this.leftHandBasePos[id].copy(oldRig.leftHandGroup.position);
            }
          }

          if (this.activeSkin) {
            loaded.applySkin(this.activeSkin);
          }

          this.scene.remove(oldRig.root);
          this.scene.add(loaded.root);
          this.retiredProceduralRigs.push(oldRig);

          this.magBaseY[id] = loaded.magGroup.position.y;
          this.magBaseRotX[id] = loaded.magGroup.rotation.x;
          this.boltBaseZ[id] = loaded.boltGroup.position.z;

          this.rigs[id] = {
            root: loaded.root,
            magGroup: loaded.magGroup,
            boltGroup: loaded.boltGroup,
            stockGroup: loaded.stockGroup ?? oldRig.stockGroup,
            handsGroup,
            leftHandGroup: oldRig.leftHandGroup,
            rightHandGroup: oldRig.rightHandGroup,
            charmGroup,
            muzzlePoint: loaded.muzzlePoint,
            laserPoint: loaded.laserPoint ?? oldRig.laserPoint,
            muzzleFlash,
            applySkin: loaded.applySkin,
            // Loaded GLB geometries/materials are owned and disposed by WeaponAssetLoader.
            dispose: () => {},
          };

          if (id === 'burulgan' && this.rigs.burulgan.stockGroup) {
            this.rigs.burulgan.stockGroup.rotation.y = this.stockFoldBlend * FOLDED_STOCK_YAW;
          }
          if (id === 'qumbara' && loaded.setGrenadeVariant) {
            this.qumbaraSetVariant = loaded.setGrenadeVariant;
            this.qumbaraSetVariant(this.grenadeVariant);
          }
        })
        .catch(() => {
          // Keep the synchronous procedural rig active if the GLB cannot be fetched.
        });
    }

    // Load a fully independent non-mirrored GLB instance for dual-wield left SMG.
    loader
      .loadWeaponInstance('burulgan')
      .then((loaded) => {
        if (!loaded || this.disposed) return;

        const oldLeft = this.burulganDualLeft;
        const { handsGroup, leftHandGroup, rightHandGroup, muzzleFlash } = oldLeft;

        loaded.root.visible = oldLeft.root.visible;
        loaded.root.position.copy(oldLeft.root.position);
        loaded.root.rotation.copy(oldLeft.root.rotation);

        loaded.root.add(handsGroup);
        loaded.muzzlePoint.add(muzzleFlash);
        if (loaded.handRSocket && rightHandGroup) {
          loaded.root.updateMatrixWorld(true);
          const invRoot = new THREE.Matrix4().copy(loaded.root.matrixWorld).invert();
          const sockPos = new THREE.Vector3()
            .setFromMatrixPosition(loaded.handRSocket.matrixWorld)
            .applyMatrix4(invRoot);
          rightHandGroup.position.set(sockPos.x + 0.012, sockPos.y - 0.002, sockPos.z + 0.004);
          this.dualLeftBaseRightHandPos.copy(rightHandGroup.position);
        }
        if (leftHandGroup) leftHandGroup.visible = false;
        if (rightHandGroup) rightHandGroup.visible = true;
        if (loaded.stockGroup) {
          loaded.stockGroup.rotation.y = FOLDED_STOCK_YAW;
        }

        if (this.activeSkin) {
          loaded.applySkin(this.activeSkin);
        }

        this.scene.remove(oldLeft.root);
        this.scene.add(loaded.root);
        this.retiredProceduralRigs.push(oldLeft);

        this.dualLeftMagBaseY = loaded.magGroup.position.y;
        this.dualLeftBoltBaseZ = loaded.boltGroup.position.z;

        this.burulganDualLeft = {
          root: loaded.root,
          magGroup: loaded.magGroup,
          boltGroup: loaded.boltGroup,
          stockGroup: loaded.stockGroup ?? oldLeft.stockGroup,
          handsGroup,
          leftHandGroup,
          rightHandGroup,
          charmGroup: null,
          muzzlePoint: loaded.muzzlePoint,
          muzzleFlash,
          applySkin: loaded.applySkin,
          // Loaded GLB geometries/materials are owned and disposed by WeaponAssetLoader.
          dispose: () => {},
        };
      })
      .catch(() => {
        // Keep the synchronous procedural dual-left rig active if the GLB cannot be fetched.
      });
  }

  public setBurulganDual(dual: boolean): void {
    this.burulganDual = dual;
    this.showcaseNextDualHand = 'right';
    if (!dual) {
      this.burulganDualLeft.root.visible = false;
      this.burulganDualLeft.muzzleFlash.visible = false;
      this.leftMuzzleFlashTimer = 0;
      this.leftMuzzleLight.intensity = 0;
      if (this.rigs.burulgan.leftHandGroup) {
        this.rigs.burulgan.leftHandGroup.visible = true;
      }
      if (this.rigs.burulgan.rightHandGroup) {
        this.rigs.burulgan.rightHandGroup.visible = true;
      }
    } else if (this.currentId === 'burulgan') {
      if (this.rigs.burulgan.leftHandGroup) {
        this.rigs.burulgan.leftHandGroup.visible = false;
      }
      if (this.rigs.burulgan.rightHandGroup) {
        this.rigs.burulgan.rightHandGroup.visible = true;
      }
      if (this.burulganDualLeft.leftHandGroup) {
        this.burulganDualLeft.leftHandGroup.visible = false;
      }
      if (this.burulganDualLeft.rightHandGroup) {
        this.burulganDualLeft.rightHandGroup.visible = true;
      }
    }
  }

  public isBurulganDual(): boolean {
    return this.burulganDual;
  }

  public setGrenadeVariant(id: GrenadeVariantId): void {
    this.grenadeVariant = id;
    this.qumbaraSetVariant?.(id);
  }

  public getGrenadeVariant(): GrenadeVariantId {
    return this.grenadeVariant;
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public applySkin(skin: WeaponSkinSpec): void {
    this.activeSkin = skin;
    this.rigs.qargi.applySkin(skin);
    this.rigs.leylek.applySkin(skin);
    this.rigs.awm.applySkin(skin);
    this.rigs.caxmaq.applySkin(skin);
    this.rigs.qarmaq.applySkin(skin);
    this.rigs.burulgan.applySkin(skin);
    this.burulganDualLeft.applySkin(skin);
    this.rigs.qumbara.applySkin(skin);
  }

  public setReduceFlash(reduce: boolean): void {
    this.reduceFlash = reduce;
    this.killStar3D.setReduceFlash(reduce);
    if (reduce) {
      this.muzzleLight.intensity = 0;
      this.leftMuzzleLight.intensity = 0;
      this.rigs[this.currentId].muzzleFlash.visible = false;
      this.burulganDualLeft.muzzleFlash.visible = false;
      this.laserMat.opacity = 0.25;
    } else {
      this.laserMat.opacity = 0.62;
    }
  }

  /**
   * Orients and stretches QARGI's HDR red tactical laser beam from its side
   * emitter diode (`LaserPoint`) straight to the viewmodel camera's forward aim
   * point `(0, 0, -clampedDist)` (clamped to `1.2..6.5 m` inside the frustum).
   */
  public updateLaserAim(worldHitDist: number): void {
    const clampedDist = Math.max(
      1.2,
      Math.min(6.5, Number.isFinite(worldHitDist) ? worldHitDist : 5.5),
    );
    this.lastLaserDist = clampedDist;

    const adsFade = 1 - smoothstep01(this.adsBlend / 0.85);
    if (
      this.currentId !== 'qargi' ||
      !this.laserAllowed ||
      this.isShowcaseLighting ||
      adsFade <= 0.01
    ) {
      this.laserBeam.visible = false;
      return;
    }

    const rig = this.rigs.qargi;
    const lp = rig.laserPoint;
    if (!lp || !rig.root.visible) {
      this.laserBeam.visible = false;
      return;
    }

    rig.root.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);

    lp.getWorldPosition(this.tmpLaserStart);
    this.tmpLaserEnd.set(0, 0, -clampedDist).applyMatrix4(this.camera.matrixWorld);
    this.tmpLaserDir.subVectors(this.tmpLaserEnd, this.tmpLaserStart);
    const len = this.tmpLaserDir.length();
    if (len < 0.05) {
      this.laserBeam.visible = false;
      return;
    }

    this.tmpLaserDir.multiplyScalar(1 / len);
    this.laserBeam.position
      .copy(this.tmpLaserStart)
      .addScaledVector(this.tmpLaserDir, len * 0.5);
    this.laserBeam.scale.set(1, len, 1);
    this.laserBeam.quaternion.setFromUnitVectors(this.laserUp, this.tmpLaserDir);
    this.laserMat.opacity = (this.reduceFlash ? 0.25 : 0.62) * adsFade;
    this.laserBeam.visible = true;
  }

  public triggerKillStar(variant: StarVariant, effect: StarEffect, headshot: boolean): void {
    this.killStar3D.trigger(variant, effect, headshot);
  }

  public triggerKillStarShatter(): void {
    this.killStar3D.triggerShatter();
  }

  public hideKillStar(): void {
    this.killStar3D.hide();
  }

  private stepRecoilSprings(dt: number, weaponId: WeaponId): void {
    const tuning = RECOIL_TUNING[weaponId];
    this.recoilZ.step(dt, tuning.zK, tuning.zC);
    this.recoilPitch.step(dt, tuning.pitchK, tuning.pitchC);
    this.recoilYaw.step(dt, tuning.yawK, tuning.yawC);
    this.recoilRoll.step(dt, tuning.rollK, tuning.rollC);

    const dualTuning = RECOIL_TUNING.burulgan;
    this.leftRecoilZ.step(dt, dualTuning.zK, dualTuning.zC);
    this.leftRecoilPitch.step(dt, dualTuning.pitchK, dualTuning.pitchC);
    this.leftRecoilYaw.step(dt, dualTuning.yawK, dualTuning.yawC);
    this.leftRecoilRoll.step(dt, dualTuning.rollK, dualTuning.rollC);
  }

  public setMeleeVariant(variant: MeleeVariant): void {
    this.meleeVariant = variant;
  }

  private createSlashArcRibbon(): {
    geometry: THREE.BufferGeometry;
    material: THREE.MeshBasicMaterial;
    mesh: THREE.Mesh;
  } {
    const segs = this.slashArcSegments;
    const vertsPerStation = 3; // 0: razor outer edge, 1: bright core spine, 2: feathered inner trail
    const vertCount = (segs + 1) * vertsPerStation;
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    const rOuter = 0.34;
    const rCenterOffset = rOuter * 0.68;
    const maxWidth = 0.088;
    const halfSpan = 1.06;

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const theta = -halfSpan + u * (halfSpan * 2);
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const taper = Math.pow(Math.sin(u * Math.PI), 0.72);
      const w = maxWidth * taper;

      const r0 = rOuter;
      const r1 = rOuter - w * 0.24;
      const r2 = rOuter - w;
      const zCurve = Math.cos(theta) * 0.048;

      const base = i * vertsPerStation * 3;
      positions[base] = sinT * r0;
      positions[base + 1] = cosT * r0 - rCenterOffset;
      positions[base + 2] = zCurve * 0.9;

      positions[base + 3] = sinT * r1;
      positions[base + 4] = cosT * r1 - rCenterOffset;
      positions[base + 5] = zCurve;

      positions[base + 6] = sinT * r2;
      positions[base + 7] = cosT * r2 - rCenterOffset;
      positions[base + 8] = zCurve * 0.55;

      if (i < segs) {
        const a = i * vertsPerStation;
        const b = (i + 1) * vertsPerStation;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
        indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);

    const material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'KukriSlashArcRibbon';
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 25;
    return { geometry, material, mesh };
  }

  private paintSlashArcColors(heavy: boolean): void {
    if (this.slashArcPaintedHeavy === heavy) return;
    this.slashArcPaintedHeavy = heavy;

    const colorAttr = this.slashArcGeo.getAttribute('color') as THREE.BufferAttribute;
    const arr = colorAttr.array as Float32Array;
    const segs = this.slashArcSegments;

    // Light: metallic silver-cyan; Heavy: molten amber-white
    const outerCol = new THREE.Color(heavy ? 0xffb347 : 0x9fe9ff);
    const coreCol = new THREE.Color(heavy ? 0xfff0c0 : 0xeef8ff);

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const env = Math.pow(Math.sin(u * Math.PI), 0.72);
      const base = i * 3 * 3;

      // Subtle leading-edge glow transitioning through bright core to transparent black trail
      arr[base] = outerCol.r * env * 0.42;
      arr[base + 1] = outerCol.g * env * 0.42;
      arr[base + 2] = outerCol.b * env * 0.42;

      arr[base + 3] = coreCol.r * env;
      arr[base + 4] = coreCol.g * env;
      arr[base + 5] = coreCol.b * env;

      arr[base + 6] = 0;
      arr[base + 7] = 0;
      arr[base + 8] = 0;
    }

    colorAttr.needsUpdate = true;
  }

  private updateSlashArc(
    weaponId: WeaponId,
    animState: WeaponAnimState,
    animProgress: number,
    variant: MeleeVariant,
  ): void {
    if (
      weaponId !== 'qarmaq' ||
      animState !== 'melee' ||
      animProgress < 0.18 ||
      animProgress > 0.62
    ) {
      this.slashArcMesh.visible = false;
      return;
    }

    const heavy = variant === 'heavy';
    this.paintSlashArcColors(heavy);

    const t = Math.max(0, Math.min(1, (animProgress - 0.18) / (0.62 - 0.18)));
    const fade = Math.sin(Math.pow(t, 0.65) * Math.PI);
    const flashScale = this.reduceFlash ? 0.35 : 1.0;
    const peakOpacity = heavy ? 0.94 : 0.78;
    this.slashArcMat.opacity = peakOpacity * fade * flashScale;

    if (heavy) {
      const pulse = 1 + Math.sin(t * Math.PI) * 0.08;
      this.slashArcMesh.position.set(
        THREE.MathUtils.lerp(0.035, -0.045, t),
        THREE.MathUtils.lerp(0.055, -0.065, t),
        -0.4,
      );
      this.slashArcMesh.rotation.set(
        0.22,
        0.16,
        THREE.MathUtils.lerp(0.95, 0.42, t),
      );
      this.slashArcMesh.scale.set(1.32 * pulse, 1.38 * pulse, 1.15);
    } else if (variant === 'light_right') {
      // Backhand lower-left -> upper-right crescent arc with opposite orientation
      this.slashArcMesh.position.set(
        THREE.MathUtils.lerp(-0.05, 0.04, t),
        THREE.MathUtils.lerp(-0.04, 0.035, t),
        -0.42,
      );
      this.slashArcMesh.rotation.set(
        -0.16,
        -0.12,
        THREE.MathUtils.lerp(Math.PI + 0.34, Math.PI + 0.84, t),
      );
      this.slashArcMesh.scale.set(1.02, 0.94, 1.0);
    } else {
      // Fast diagonal upper-right -> lower-left crescent arc
      this.slashArcMesh.position.set(
        THREE.MathUtils.lerp(0.045, -0.05, t),
        THREE.MathUtils.lerp(0.04, -0.04, t),
        -0.42,
      );
      this.slashArcMesh.rotation.set(
        0.18,
        0.14,
        THREE.MathUtils.lerp(0.84, 0.36, t),
      );
      this.slashArcMesh.scale.set(1.0, 0.92, 1.0);
    }

    this.slashArcMesh.visible = this.slashArcMat.opacity > 0.01;
  }

  private sampleLeylekBoltCycle(p: number): { rotZ: number; pullZ: number; rollRad: number } {
    // 4-stage bolt-action cycle learned from fps_animations_sniper_rifle (SRifle_Shot):
    // lift handle (+45° / 0.78 rad) -> pull back (+0.10 m) -> push forward -> lock down
    if (p < 0.2 || p > 0.86) return { rotZ: 0, pullZ: 0, rollRad: 0 };
    if (p < 0.34) {
      const t = smoothstep01((p - 0.2) / 0.14);
      return { rotZ: t * 0.78, pullZ: 0, rollRad: -t * 0.03 };
    }
    if (p < 0.52) {
      const t = smoothstep01((p - 0.34) / 0.18);
      return { rotZ: 0.78, pullZ: t * 0.1, rollRad: -0.03 - t * 0.04 };
    }
    if (p < 0.68) {
      const t = 1 - smoothstep01((p - 0.52) / 0.16);
      return { rotZ: 0.78, pullZ: t * 0.1, rollRad: -0.03 - t * 0.04 };
    }
    const t = 1 - smoothstep01((p - 0.68) / 0.18);
    return { rotZ: t * 0.78, pullZ: 0, rollRad: -t * 0.03 };
  }

  private applyKukriSlash(p: number, variant: MeleeVariant): {
    dx: number;
    dy: number;
    dz: number;
    drx: number;
    dry: number;
    drz: number;
    leftBrace: number;
  } {
    if (variant === 'light_right') {
      if (p < 0.18) {
        // Phase 1: crisp tuck lower-left coil for reverse backhand
        const w = smoothstep01(p / 0.18);
        return {
          dx: -w * 0.28,
          dy: -w * 0.16,
          dz: w * 0.05,
          drx: -w * 0.24,
          dry: w * 0.58,
          drz: w * 0.88,
          leftBrace: w * 0.72,
        };
      }
      if (p < 0.62) {
        // Phase 2: whip backhand slash upward-right across center view
        const s = smoothstep01((p - 0.18) / 0.44);
        return {
          dx: THREE.MathUtils.lerp(-0.28, 0.22, s),
          dy: THREE.MathUtils.lerp(-0.16, 0.13, s),
          dz: THREE.MathUtils.lerp(0.05, -0.15, s),
          drx: THREE.MathUtils.lerp(-0.24, 0.28, s),
          dry: THREE.MathUtils.lerp(0.58, -0.62, s),
          drz: THREE.MathUtils.lerp(0.88, -0.58, s),
          leftBrace: THREE.MathUtils.lerp(0.72, 0.96, s),
        };
      }
      // Phase 3: return cleanly to diagonal guard
      const r = 1 - smoothstep01((p - 0.62) / 0.38);
      return {
        dx: 0.22 * r,
        dy: 0.13 * r,
        dz: -0.15 * r,
        drx: 0.28 * r,
        dry: -0.62 * r,
        drz: -0.58 * r,
        leftBrace: r,
      };
    }

    if (variant === 'heavy') {
      if (p < 0.24) {
        // Phase 1: dramatic high upper-right wind-up
        const w = smoothstep01(p / 0.24);
        return {
          dx: w * 0.18,
          dy: w * 0.24,
          dz: w * 0.12,
          drx: w * 0.52,
          dry: -w * 0.56,
          drz: -w * 0.68,
          leftBrace: w * 0.85,
        };
      }
      if (p < 0.62) {
        // Phase 2: thunderous downward-diagonal power cleave across center screen
        const raw = (p - 0.24) / 0.38;
        const s = raw < 0.85 ? smoothstep01(raw / 0.85) : 1.0;
        const hang = raw >= 0.85 ? Math.sin(((raw - 0.85) / 0.15) * Math.PI) * 0.018 : 0;
        return {
          dx: THREE.MathUtils.lerp(0.18, -0.36, s),
          dy: THREE.MathUtils.lerp(0.24, -0.28, s) - hang,
          dz: THREE.MathUtils.lerp(0.12, -0.22, s),
          drx: THREE.MathUtils.lerp(0.52, -0.78, s) - hang * 2.2,
          dry: THREE.MathUtils.lerp(-0.56, 0.68, s),
          drz: THREE.MathUtils.lerp(-0.68, 1.12, s) + hang * 2.5,
          leftBrace: THREE.MathUtils.lerp(0.85, 1.25, s),
        };
      }
      // Phase 3: weighty follow-through recovery to guard
      const r = 1 - smoothstep01((p - 0.62) / 0.38);
      return {
        dx: -0.36 * r,
        dy: -0.28 * r,
        dz: -0.22 * r,
        drx: -0.78 * r,
        dry: 0.68 * r,
        drz: 1.12 * r,
        leftBrace: 1.25 * r,
      };
    }

    // Default: 'light_left' fast diagonal right -> left cross-slash
    if (p < 0.2) {
      const w = smoothstep01(p / 0.2);
      return {
        dx: w * 0.16,
        dy: w * 0.12,
        dz: w * 0.06,
        drx: w * 0.2,
        dry: -w * 0.45,
        drz: -w * 0.4,
        leftBrace: w * 0.65,
      };
    }
    if (p < 0.62) {
      const s = smoothstep01((p - 0.2) / 0.42);
      return {
        dx: THREE.MathUtils.lerp(0.16, -0.34, s),
        dy: THREE.MathUtils.lerp(0.12, -0.15, s),
        dz: THREE.MathUtils.lerp(0.06, -0.16, s),
        drx: THREE.MathUtils.lerp(0.2, -0.46, s),
        dry: THREE.MathUtils.lerp(-0.45, 0.6, s),
        drz: THREE.MathUtils.lerp(-0.4, 0.78, s),
        leftBrace: THREE.MathUtils.lerp(0.65, 1.0, s),
      };
    }
    const r = 1 - smoothstep01((p - 0.62) / 0.38);
    return {
      dx: -0.34 * r,
      dy: -0.15 * r,
      dz: -0.16 * r,
      drx: -0.46 * r,
      dry: 0.6 * r,
      drz: 0.78 * r,
      leftBrace: r,
    };
  }

  private resetHandsToBase(rig: WeaponModelRig, weaponId: WeaponId): void {
    if (rig.leftHandGroup) {
      rig.leftHandGroup.position.copy(this.leftHandBasePos[weaponId]);
      rig.leftHandGroup.rotation.copy(this.leftHandBaseRot[weaponId]);
    }
    if (rig.rightHandGroup) {
      rig.rightHandGroup.position.copy(this.rightHandBasePos[weaponId]);
      rig.rightHandGroup.rotation.copy(this.rightHandBaseRot[weaponId]);
    }
  }

  private applyReloadHandIk(
    rig: WeaponModelRig,
    weaponId: WeaponId,
    p: number,
    isEmpty: boolean,
  ): void {
    const hand = rig.leftHandGroup;
    if (!hand) return;

    const basePos = this.leftHandBasePos[weaponId];
    const baseRot = this.leftHandBaseRot[weaponId];
    const ik = RELOAD_IK_OFFSETS[weaponId] ?? FALLBACK_RELOAD_IK;
    const magDropY = rig.magGroup.position.y - this.magBaseY[weaponId];
    const boltPullZ = rig.boltGroup.position.z - this.boltBaseZ[weaponId];

    let dx = 0;
    let dy = 0;
    let dz = 0;
    let drx = 0;
    let dry = 0;
    let drz = 0;
    let openPalm = false;

    if ((weaponId === 'leylek' || weaponId === 'awm') && isEmpty) {
      // SRifle_Reload_Full: right hand holds bolt open (0..0.18), left swaps heavy box mag (0.18..0.72), right closes bolt (0.72..0.94)
      if (p < 0.18) {
        this.setLeftHandOpen(weaponId, false);
        return;
      }
      if (p < 0.3) {
        const w = smoothstep01((p - 0.18) / 0.12);
        dx = ik.magX * w;
        dy = ik.magY * w;
        dz = ik.magZ * w;
        drx = 0.22 * w;
        dry = 0.24 * w;
        drz = 0.18 * w;
        openPalm = true;
      } else if (p < 0.5) {
        const t = smoothstep01((p - 0.3) / 0.2);
        dx = ik.magX - t * 0.025;
        dy = ik.magY + magDropY * 0.92;
        dz = ik.magZ + t * 0.015;
        drx = 0.22 + t * 0.18;
        dry = 0.24 + t * 0.12;
        drz = 0.18 + t * 0.14;
      } else if (p < 0.72) {
        const t = smoothstep01((p - 0.5) / 0.22);
        const seatBump = p > 0.66 ? Math.sin(((p - 0.66) / 0.06) * Math.PI) * 0.02 : 0;
        dx = ik.magX - (1 - t) * 0.025;
        dy = ik.magY + magDropY * 0.92 + seatBump;
        dz = ik.magZ + (1 - t) * 0.015;
        drx = 0.22 + (1 - t) * 0.18;
        dry = 0.24 + (1 - t) * 0.12;
        drz = 0.18 + (1 - t) * 0.14;
        openPalm = p > 0.67;
      } else {
        const r = 1 - smoothstep01((p - 0.72) / 0.18);
        dx = ik.magX * r;
        dy = ik.magY * r;
        dz = ik.magZ * r;
        drx = 0.22 * r;
        dry = 0.24 * r;
        drz = 0.18 * r;
      }
      this.setLeftHandOpen(weaponId, openPalm);
      hand.position.set(basePos.x + dx, basePos.y + dy, basePos.z + dz);
      hand.rotation.set(baseRot.x + drx, baseRot.y + dry, baseRot.z + drz);
      return;
    }

    const magEnd = isEmpty ? 0.68 : 0.88;
    if (p < 0.18) {
      const w = smoothstep01(p / 0.18);
      dx = ik.magX * w;
      dy = ik.magY * w;
      dz = ik.magZ * w;
      drx = 0.22 * w;
      dry = 0.24 * w;
      drz = 0.18 * w;
      openPalm = p > 0.06;
    } else if (p < 0.44) {
      const t = smoothstep01((p - 0.18) / 0.26);
      dx = ik.magX - t * 0.025;
      dy = ik.magY + magDropY * 0.92;
      dz = ik.magZ + t * 0.015;
      drx = 0.22 + t * 0.2;
      dry = 0.24 + t * 0.12;
      drz = 0.18 + t * 0.16;
    } else if (p < magEnd) {
      const span = Math.max(0.05, magEnd - 0.44);
      const t = smoothstep01((p - 0.44) / span);
      const seatBump =
        p > magEnd - 0.08 ? Math.sin(((p - (magEnd - 0.08)) / 0.08) * Math.PI) * 0.018 : 0;
      dx = ik.magX - (1 - t) * 0.025;
      dy = ik.magY + magDropY * 0.92 + seatBump;
      dz = ik.magZ + (1 - t) * 0.015;
      drx = 0.22 + (1 - t) * 0.2;
      dry = 0.24 + (1 - t) * 0.12;
      drz = 0.18 + (1 - t) * 0.16;
      openPalm = p > magEnd - 0.06;
    } else if (isEmpty && (weaponId === 'qargi' || weaponId === 'burulgan' || weaponId === 'caxmaq')) {
      const localT = (p - magEnd) / (1 - magEnd);
      const slapSweep = Math.sin(Math.min(1, localT / 0.56) * Math.PI);
      const returnFade = localT > 0.62 ? 1 - smoothstep01((localT - 0.62) / 0.38) : 1;
      openPalm = localT < 0.72;
      if (weaponId === 'burulgan') {
        // Carbine-style fast left-side bolt-catch slap
        dx = (ik.boltX - 0.036 * slapSweep) * returnFade;
        dy = (ik.boltY + 0.028 * slapSweep) * returnFade;
        dz = (ik.boltZ - 0.022 * slapSweep) * returnFade;
        drx = -0.22 * slapSweep * returnFade;
        dry = 0.2 * slapSweep * returnFade;
        drz = (0.34 + 0.22 * slapSweep) * returnFade;
      } else if (weaponId === 'caxmaq') {
        // Glock-18 slingshot slide release over top rear serrations
        dx = (ik.boltX - 0.018 * slapSweep) * returnFade;
        dy = (ik.boltY + 0.014 * slapSweep) * returnFade;
        dz = (ik.boltZ + boltPullZ * 0.9) * returnFade;
        drx = -0.28 * slapSweep * returnFade;
        dry = 0.18 * slapSweep * returnFade;
        drz = 0.32 * slapSweep * returnFade;
      } else {
        // QARĞI charging-handle rack with open palm
        dx = (ik.boltX - 0.048 * slapSweep) * returnFade;
        dy = (ik.boltY + 0.062 * slapSweep) * returnFade;
        dz = (ik.boltZ - 0.065 * slapSweep) * returnFade + boltPullZ * 1.05 * slapSweep;
        drx = (-0.32 - 0.18 * slapSweep) * returnFade;
        dry = 0.16 * slapSweep * returnFade;
        drz = (0.42 + 0.24 * slapSweep) * returnFade;
      }
    } else {
      // Tactical reload: skip bolt/slide rack, return smoothly from magwell to support grip
      const r = 1 - smoothstep01((p - magEnd) / Math.max(0.01, 1 - magEnd));
      dx = ik.magX * r;
      dy = ik.magY * r;
      dz = ik.magZ * r;
      drx = 0.22 * r;
      dry = 0.24 * r;
      drz = 0.18 * r;
    }

    this.setLeftHandOpen(weaponId, openPalm);
    hand.position.set(basePos.x + dx, basePos.y + dy, basePos.z + dz);
    hand.rotation.set(baseRot.x + drx, baseRot.y + dry, baseRot.z + drz);
  }

  private applyBoltHandIk(rig: WeaponModelRig, weaponId: WeaponId, p: number, weightOverride?: number): void {
    const hand = rig.rightHandGroup;
    if (!hand || (weaponId !== 'leylek' && weaponId !== 'awm')) return;

    const basePos = this.rightHandBasePos[weaponId];
    const baseRot = this.rightHandBaseRot[weaponId];

    // Closed CheyTac bolt knob sits near (+0.088, -0.025, 0) relative to receiver BoltGroup pivot
    const rz = rig.boltGroup.rotation.z;
    const knobLocalX = 0.088 * Math.cos(rz);
    const knobLocalY = 0.088 * Math.sin(rz);
    const knobDeltaX = knobLocalX - 0.088;
    const knobDeltaY = knobLocalY;
    const boltPullZ = rig.boltGroup.position.z - this.boltBaseZ[weaponId];

    const reachX = 0.068;
    const reachY = 0.096;
    const reachZ = -0.06;

    let w = 1;
    if (weightOverride !== undefined) {
      w = weightOverride;
    } else if (p < 0.2) {
      w = smoothstep01(p / 0.2);
    } else if (p > 0.84) {
      w = 1 - smoothstep01((p - 0.84) / 0.16);
    }

    hand.position.set(
      basePos.x + (reachX + knobDeltaX * 0.92) * w,
      basePos.y + (reachY + knobDeltaY * 0.92) * w,
      basePos.z + (reachZ + boltPullZ * 0.98) * w,
    );
    hand.rotation.set(
      baseRot.x - 0.34 * w,
      baseRot.y - 0.28 * w,
      baseRot.z + (0.28 + rz * 0.42) * w,
    );
  }

  public triggerShowcaseAnim(weaponId: WeaponId, kind: 'fire' | 'reload' | 'inspect'): void {
    if (kind === 'fire') {
      if (weaponId === 'qarmaq') {
        this.showcaseMeleeVariant = this.showcaseNextMeleeVariant;
        this.showcaseNextMeleeVariant =
          this.showcaseNextMeleeVariant === 'light_left'
            ? 'light_right'
            : this.showcaseNextMeleeVariant === 'light_right'
              ? 'heavy'
              : 'light_left';
        this.showcaseAnim = 'melee';
        this.showcaseDuration = this.showcaseMeleeVariant === 'heavy' ? 0.62 : 0.45;
      } else if (weaponId === 'qumbara') {
        this.showcaseAnim = 'throw';
        this.showcaseDuration = 0.55;
      } else if (weaponId === 'leylek' || weaponId === 'awm') {
        this.triggerFire(weaponId);
        this.showcaseAnim = 'bolt';
        this.showcaseDuration = 1.1;
      } else if (weaponId === 'burulgan' && this.burulganDual) {
        const hand = this.showcaseNextDualHand;
        this.showcaseNextDualHand = hand === 'right' ? 'left' : 'right';
        this.triggerFire(weaponId, hand);
        this.showcaseAnim = 'idle';
        this.showcaseDuration = 0.2;
      } else {
        this.triggerFire(weaponId);
        this.showcaseAnim = 'idle';
        this.showcaseDuration = 0.2;
      }
      this.showcaseTimer = this.showcaseDuration;
    } else if (kind === 'reload') {
      if (weaponId === 'qarmaq' || weaponId === 'qumbara') return;
      this.showcaseAnim = 'reload';
      this.showcaseDuration = weaponId === 'leylek' || weaponId === 'awm' ? 2.4 : 1.75;
      this.showcaseTimer = this.showcaseDuration;
    } else {
      this.showcaseAnim = 'inspect';
      this.showcaseDuration = 1.5;
      this.showcaseTimer = this.showcaseDuration;
    }
  }

  private applyLightingProfile(showcase: boolean): void {
    if (this.isShowcaseLighting === showcase) return;
    this.isShowcaseLighting = showcase;
    if (showcase) {
      this.hemiLight.intensity = 1.12;
      this.keyLight.intensity = 2.35;
      this.keyLight.position.set(2.2, 3.1, 2.6);
      this.rimLight.intensity = 1.38;
      this.rimLight.position.set(-2.6, 1.8, -1.5);
      this.fillLight.intensity = 0.78;
      this.fillLight.position.set(0.9, -1.4, 2.4);
      this.edgeLight.intensity = 0.85;
    } else {
      this.hemiLight.intensity = 1.05;
      this.keyLight.intensity = 2.1;
      this.keyLight.position.set(1.8, 3.2, 2.4);
      this.rimLight.intensity = 1.25;
      this.rimLight.position.set(-2.4, 1.4, -1.2);
      this.fillLight.intensity = 0.65;
      this.fillLight.position.set(0.6, -1.5, 2.2);
      this.edgeLight.intensity = 0.55;
    }
  }

  public renderShowcase(
    dt: number,
    weaponId: WeaponId,
    yaw: number,
    pitch: number,
    zoom: number,
  ): void {
    this.applyLightingProfile(true);
    this.killStar3D.hide();
    this.laserBeam.visible = false;
    if (weaponId !== this.currentId) {
      this.rigs[this.currentId].root.visible = false;
      this.rigs[this.currentId].muzzleFlash.visible = false;
      this.burulganDualLeft.root.visible = false;
      this.burulganDualLeft.muzzleFlash.visible = false;
      this.currentId = weaponId;
    }

    const isDualBurulgan = weaponId === 'burulgan' && this.burulganDual;
    this.stockFoldBlend = isDualBurulgan ? 1 : 0;

    const rig = this.rigs[weaponId];
    rig.root.visible = true;
    rig.handsGroup.visible = false;
    if (rig.charmGroup) rig.charmGroup.visible = false;
    if (weaponId === 'burulgan' && rig.stockGroup) {
      rig.stockGroup.rotation.y = this.stockFoldBlend * FOLDED_STOCK_YAW;
    }

    if (isDualBurulgan) {
      this.burulganDualLeft.root.visible = true;
      this.burulganDualLeft.handsGroup.visible = false;
      if (this.burulganDualLeft.charmGroup) this.burulganDualLeft.charmGroup.visible = false;
      if (this.burulganDualLeft.stockGroup) {
        this.burulganDualLeft.stockGroup.rotation.y = FOLDED_STOCK_YAW;
      }
    } else {
      this.burulganDualLeft.root.visible = false;
      this.burulganDualLeft.muzzleFlash.visible = false;
    }

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      this.muzzleLight.intensity *= Math.exp(-32 * dt);
      if (this.muzzleFlashTimer <= 0) {
        rig.muzzleFlash.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }
    if (this.leftMuzzleFlashTimer > 0) {
      this.leftMuzzleFlashTimer -= dt;
      this.leftMuzzleLight.intensity *= Math.exp(-32 * dt);
      if (this.leftMuzzleFlashTimer <= 0) {
        this.burulganDualLeft.muzzleFlash.visible = false;
        this.leftMuzzleLight.intensity = 0;
      }
    }

    this.stepRecoilSprings(dt, weaponId);

    let animState: WeaponAnimState = 'idle';
    let animProgress = 0;
    if (this.showcaseTimer > 0) {
      this.showcaseTimer = Math.max(0, this.showcaseTimer - dt);
      animState = this.showcaseAnim;
      animProgress = 1 - this.showcaseTimer / Math.max(0.01, this.showcaseDuration);
      if (this.showcaseTimer <= 0) this.showcaseAnim = 'idle';
    }

    rig.magGroup.position.y = this.magBaseY[weaponId];
    rig.magGroup.rotation.x = this.magBaseRotX[weaponId];
    rig.boltGroup.position.z = this.boltBaseZ[weaponId];
    rig.boltGroup.rotation.z = 0;
    this.resetHandsToBase(rig, weaponId);

    if (isDualBurulgan) {
      this.burulganDualLeft.magGroup.position.y = this.dualLeftMagBaseY;
      this.burulganDualLeft.magGroup.rotation.x = -0.19;
      this.burulganDualLeft.boltGroup.position.z = this.dualLeftBoltBaseZ;
      this.burulganDualLeft.boltGroup.rotation.z = 0;
    }

    let extraRx = this.recoilPitch.pos;
    let extraRy = this.recoilYaw.pos;
    let extraRz = this.recoilRoll.pos;
    let extraZ = this.recoilZ.pos;
    let extraY = 0;

    // Crisp fast reciprocating slide/bolt blowback during fire showcase
    if (weaponId === 'qargi' || weaponId === 'burulgan' || weaponId === 'caxmaq') {
      const slideStroke = weaponId === 'caxmaq' ? 0.042 : weaponId === 'burulgan' ? 0.058 : 0.072;
      this.slideKick *= Math.exp(-16 * dt);
      if (this.slideKick > 0.002 && animState !== 'reload') {
        rig.boltGroup.position.z = this.boltBaseZ[weaponId] + this.slideKick * slideStroke;
      }
      if (isDualBurulgan) {
        this.leftSlideKick *= Math.exp(-16 * dt);
        if (this.leftSlideKick > 0.002 && animState !== 'reload') {
          this.burulganDualLeft.boltGroup.position.z =
            this.dualLeftBoltBaseZ + this.leftSlideKick * 0.058;
        }
      }
    }

    if (animState === 'reload') {
      const tilt = Math.sin(animProgress * Math.PI);
      extraRz += isDualBurulgan ? -tilt * 0.24 : tilt * 0.28;
      if (animProgress > 0.18 && animProgress < 0.78) {
        const magT =
          animProgress < 0.48
            ? smoothstep01((animProgress - 0.18) / 0.3)
            : 1 - smoothstep01((animProgress - 0.48) / 0.3);
        const drop = Math.max(0, magT) * 0.22;
        rig.magGroup.position.y = this.magBaseY[weaponId] - drop;
        if (isDualBurulgan) {
          this.burulganDualLeft.magGroup.position.y = this.dualLeftMagBaseY - drop;
        }
      }
      if (animProgress > 0.78 && animProgress < 0.96) {
        const boltT = Math.sin(((animProgress - 0.78) / 0.18) * Math.PI);
        rig.boltGroup.position.z = this.boltBaseZ[weaponId] + boltT * 0.09;
        if (isDualBurulgan) {
          this.burulganDualLeft.boltGroup.position.z = this.dualLeftBoltBaseZ + boltT * 0.09;
        }
      }
    } else if (animState === 'bolt' && (weaponId === 'leylek' || weaponId === 'awm')) {
      const cycleTilt = Math.sin(animProgress * Math.PI);
      extraRz += cycleTilt * 0.28;
      extraRx += cycleTilt * 0.12;
      extraY += cycleTilt * 0.032;
      const bolt = this.sampleLeylekBoltCycle(animProgress);
      rig.boltGroup.rotation.z = bolt.rotZ;
      rig.boltGroup.position.z = this.boltBaseZ[weaponId] + bolt.pullZ;
    } else if (animState === 'melee' && weaponId === 'qarmaq') {
      const slash = this.applyKukriSlash(animProgress, this.showcaseMeleeVariant);
      extraRx += slash.drx * 0.85;
      extraRy += slash.dry * 0.6;
      extraRz += slash.drz * 0.85;
    } else if (animState === 'throw' && weaponId === 'qumbara') {
      const pull = Math.min(1, animProgress * 2.5);
      rig.boltGroup.position.z = this.boltBaseZ[weaponId] + pull * 0.06;
      extraY = Math.sin(animProgress * Math.PI) * 0.08;
      extraRx -= Math.sin(animProgress * Math.PI) * 0.45;
    } else if (animState === 'inspect') {
      extraRz += Math.sin(animProgress * Math.PI) * 0.35;
      extraRx -= Math.sin(animProgress * Math.PI * 2) * 0.15;
    }

    if (isDualBurulgan) {
      const framing = SHOWCASE_DUAL_BURULGAN_FRAMING;
      const reloadTilt = animState === 'reload' ? Math.sin(animProgress * Math.PI) : 0;

      // Orbit both SMGs symmetrically around their shared showcase midpoint.
      rig.root.rotation.set(pitch + extraRx, yaw + extraRy, extraRz);
      this.tmpCenterOffset
        .set(-SHOWCASE_DUAL_HALF_SPACING, framing.centerY, framing.centerZ)
        .applyEuler(rig.root.rotation);
      rig.root.position.set(
        framing.screenX - this.tmpCenterOffset.x,
        framing.screenY + extraY - this.tmpCenterOffset.y,
        framing.baseDist * zoom + extraZ - this.tmpCenterOffset.z,
      );

      this.burulganDualLeft.root.rotation.set(
        pitch + this.leftRecoilPitch.pos,
        yaw + this.leftRecoilYaw.pos,
        this.leftRecoilRoll.pos + reloadTilt * 0.24 + (animState === 'inspect' ? Math.sin(animProgress * Math.PI) * 0.35 : 0),
      );
      this.tmpCenterOffset
        .set(SHOWCASE_DUAL_HALF_SPACING, framing.centerY, framing.centerZ)
        .applyEuler(this.burulganDualLeft.root.rotation);
      this.burulganDualLeft.root.position.set(
        framing.screenX - this.tmpCenterOffset.x,
        framing.screenY + extraY - this.tmpCenterOffset.y,
        framing.baseDist * zoom + this.leftRecoilZ.pos - this.tmpCenterOffset.z,
      );
    } else {
      const framing = SHOWCASE_FRAMING[weaponId];
      rig.root.rotation.set(pitch + extraRx, yaw + extraRy, extraRz);
      this.tmpCenterOffset.set(0, framing.centerY, framing.centerZ).applyEuler(rig.root.rotation);
      rig.root.position.set(
        framing.screenX - this.tmpCenterOffset.x,
        framing.screenY + extraY - this.tmpCenterOffset.y,
        framing.baseDist * zoom + extraZ - this.tmpCenterOffset.z,
      );
    }

    if (rig.charmGroup) {
      rig.charmGroup.rotation.z = Math.sin(performance.now() * 0.003) * 0.08;
      rig.charmGroup.rotation.x = 0;
    }
    this.updateSlashArc(weaponId, animState, animProgress, this.showcaseMeleeVariant);
  }

  /**
   * Feeds raw mouse movement deltas so the weapon exhibits crisp FPS inertia/lag
   * and the hanging compass charm swings naturally on turns.
   */
  public addLookDelta(dx: number, dy: number): void {
    const clampDx = Math.max(-45, Math.min(45, dx));
    const clampDy = Math.max(-45, Math.min(45, dy));
    this.swayLagX = Math.max(-0.03, Math.min(0.03, this.swayLagX - clampDx * 0.00055));
    this.swayLagY = Math.max(-0.022, Math.min(0.022, this.swayLagY + clampDy * 0.00042));
    this.swayRoll = Math.max(-0.075, Math.min(0.075, this.swayRoll - clampDx * 0.0014));
    this.charmVelZ += clampDx * 0.14;
    this.charmVelX -= clampDy * 0.08;
  }

  public getActiveMuzzleTintHex(): string {
    const id = this.activeSkin?.id?.toLowerCase() ?? '';
    if (id.includes('pink') || id.includes('pembe') || id.includes('neon') || id.includes('magenta')) {
      return '#c45cff';
    }
    return '#ff9a38';
  }

  private brightenMuzzleFlash(flash: THREE.Object3D): void {
    const isNeonPink = this.getActiveMuzzleTintHex() === '#c45cff';
    flash.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mat = obj.material;
      if (mat instanceof THREE.MeshBasicMaterial) {
        mat.opacity = 1.0;
        if (isNeonPink) {
          mat.color.setRGB(1.18, 0.42, 1.48);
        } else {
          mat.color.setRGB(1.28, 1.02, 0.64);
        }
      }
    });
    if (isNeonPink) {
      this.muzzleLight.color.setHex(0xc45cff);
      this.leftMuzzleLight.color.setHex(0xc45cff);
    } else {
      this.muzzleLight.color.setHex(0xffb85c);
      this.leftMuzzleLight.color.setHex(0xffb85c);
    }
  }

  public triggerFire(weaponId: WeaponId, dualHand?: 'left' | 'right'): void {
    if (weaponId === 'qarmaq' || weaponId === 'qumbara') return;

    const isDualLeft = weaponId === 'burulgan' && this.burulganDual && dualHand === 'left';
    this.recentFireTimer = 0.28;
    if (isDualLeft) {
      this.leftSlideKick = 1.0;
      this.leftRecoilRollSign = -this.leftRecoilRollSign;
      this.leftRecoilZ.impulse(1.42);
      this.leftRecoilPitch.impulse(1.02);
      this.leftRecoilYaw.impulse((Math.random() - 0.5) * 0.46);
      this.leftRecoilRoll.impulse(this.leftRecoilRollSign * 0.7);
      this.leftMuzzleFlashTimer = 0.068;
      this.leftMuzzleLight.intensity = this.reduceFlash ? 0 : 10.5;

      const leftRig = this.burulganDualLeft;
      leftRig.muzzleFlash.visible = !this.reduceFlash;
      if (!this.reduceFlash) {
        this.brightenMuzzleFlash(leftRig.muzzleFlash);
      }
      leftRig.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      const jitter = 1.65 + Math.random() * 0.45;
      leftRig.muzzleFlash.scale.set(jitter, jitter, 1.38 + Math.random() * 0.38);
      leftRig.root.updateMatrixWorld(true);
      leftRig.muzzlePoint.getWorldPosition(this.tmpLeftMuzzlePos);
      this.leftMuzzleLight.position.copy(this.tmpLeftMuzzlePos);
      return;
    }

    const isAdsTight = this.adsBlend > 0.5;
    const zScale = isAdsTight ? 0.78 : 1.0;
    const angScale = isAdsTight ? 0.58 : 1.0;
    this.recoilRollSign = -this.recoilRollSign;
    this.slideKick = 1.0;

    if (weaponId === 'leylek' || weaponId === 'awm') {
      this.recoilZ.impulse(3.35 * zScale);
      this.recoilPitch.impulse(4.05 * angScale);
      this.recoilYaw.impulse((Math.random() - 0.5) * 0.68 * angScale);
      this.recoilRoll.impulse(this.recoilRollSign * 1.2 * angScale);
      this.muzzleFlashTimer = 0.115;
      this.muzzleLight.intensity = this.reduceFlash ? 0 : 13.0;
      this.charmVelX += 16;
      this.charmVelZ += (Math.random() - 0.5) * 10;
    } else if (weaponId === 'burulgan') {
      this.recoilZ.impulse(1.42 * zScale);
      this.recoilPitch.impulse(1.02 * angScale);
      this.recoilYaw.impulse((Math.random() - 0.5) * 0.46 * angScale);
      this.recoilRoll.impulse(this.recoilRollSign * 0.7 * angScale);
      this.muzzleFlashTimer = 0.068;
      this.muzzleLight.intensity = this.reduceFlash ? 0 : 10.5;
      this.charmVelX += 6.5;
      this.charmVelZ += (Math.random() - 0.5) * 5.2;
    } else if (weaponId === 'caxmaq') {
      this.recoilZ.impulse(1.98 * zScale);
      this.recoilPitch.impulse(2.85 * angScale);
      this.recoilYaw.impulse((Math.random() - 0.5) * 0.38 * angScale);
      this.recoilRoll.impulse(this.recoilRollSign * 0.76 * angScale);
      this.muzzleFlashTimer = 0.072;
      this.muzzleLight.intensity = this.reduceFlash ? 0 : 10.5;
    } else {
      this.recoilZ.impulse(2.15 * zScale);
      this.recoilPitch.impulse(1.65 * angScale);
      this.recoilYaw.impulse((Math.random() - 0.5) * 0.44 * angScale);
      this.recoilRoll.impulse(this.recoilRollSign * 0.95 * angScale);
      this.muzzleFlashTimer = 0.078;
      this.muzzleLight.intensity = this.reduceFlash ? 0 : 11.5;
      this.charmVelX += 10;
      this.charmVelZ += (Math.random() - 0.5) * 6.5;
    }

    const rig = this.rigs[weaponId];
    rig.muzzleFlash.visible = !this.reduceFlash;
    if (!this.reduceFlash) {
      this.brightenMuzzleFlash(rig.muzzleFlash);
    }
    rig.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    const isHeavyFlash = weaponId === 'leylek' || weaponId === 'awm';
    const jitter = isHeavyFlash ? 1.85 + Math.random() * 0.4 : 1.65 + Math.random() * 0.48;
    rig.muzzleFlash.scale.set(jitter, jitter, 1.38 + Math.random() * 0.38);

    rig.root.updateMatrixWorld(true);
    rig.muzzlePoint.getWorldPosition(this.tmpMuzzlePos);
    this.muzzleLight.position.copy(this.tmpMuzzlePos);
  }

  public update(
    dt: number,
    weaponId: WeaponId,
    animState: WeaponAnimState,
    animProgress: number,
    isAds: boolean,
    hideForScope: boolean,
    moveSpeed: number,
    grounded: boolean,
    motion?: ViewmodelMotionContext,
  ): void {
    this.applyLightingProfile(false);
    this.killStar3D.update(dt);
    const isReloadEmpty = Boolean(motion?.isReloadEmpty);
    const isSlideLocked = Boolean(motion?.isSlideLocked);
    const isCrouching = Boolean(motion?.isCrouching);
    const isSilent = Boolean(motion?.isSilent);
    const strafeTiltRad = motion?.strafeTiltRad ?? 0;
    const landDipOffset = motion?.landDipOffset ?? 0;

    if (this.recentFireTimer > 0) {
      this.recentFireTimer = Math.max(0, this.recentFireTimer - dt);
    }
    this.slideKick *= Math.exp(-16 * dt);
    if (this.slideKick < 0.002) this.slideKick = 0;
    this.leftSlideKick *= Math.exp(-16 * dt);
    if (this.leftSlideKick < 0.002) this.leftSlideKick = 0;
    if (weaponId !== this.currentId) {
      this.rigs[this.currentId].root.visible = false;
      this.rigs[this.currentId].muzzleFlash.visible = false;
      this.burulganDualLeft.root.visible = false;
      this.burulganDualLeft.muzzleFlash.visible = false;
      this.currentId = weaponId;
    }

    const isDualBurulgan = weaponId === 'burulgan' && this.burulganDual;
    const stockTarget = isDualBurulgan ? 1 : 0;
    const stockLerp = 1 - Math.exp(-14 * dt);
    this.stockFoldBlend = THREE.MathUtils.lerp(this.stockFoldBlend, stockTarget, stockLerp);
    if (Math.abs(stockTarget - this.stockFoldBlend) < 0.002) {
      this.stockFoldBlend = stockTarget;
    }

    const rig = this.rigs[weaponId];
    rig.root.visible = !hideForScope;
    rig.handsGroup.visible = true;
    if (rig.charmGroup) rig.charmGroup.visible = true;
    if (weaponId === 'burulgan') {
      if (rig.stockGroup) {
        rig.stockGroup.rotation.y = this.stockFoldBlend * FOLDED_STOCK_YAW;
      }
      if (rig.leftHandGroup) rig.leftHandGroup.visible = !isDualBurulgan;
      if (rig.rightHandGroup) rig.rightHandGroup.visible = true;
    }

    if (isDualBurulgan) {
      this.burulganDualLeft.root.visible = !hideForScope;
      this.burulganDualLeft.handsGroup.visible = true;
      if (this.burulganDualLeft.leftHandGroup) this.burulganDualLeft.leftHandGroup.visible = false;
      if (this.burulganDualLeft.rightHandGroup) this.burulganDualLeft.rightHandGroup.visible = true;
      if (this.burulganDualLeft.charmGroup) this.burulganDualLeft.charmGroup.visible = false;
      if (this.burulganDualLeft.stockGroup) {
        this.burulganDualLeft.stockGroup.rotation.y = FOLDED_STOCK_YAW;
      }
    } else {
      this.burulganDualLeft.root.visible = false;
      this.burulganDualLeft.muzzleFlash.visible = false;
    }

    // Update muzzle flash & dynamic light decay
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      this.muzzleLight.intensity *= Math.exp(-32 * dt);
      if (this.muzzleFlashTimer <= 0) {
        rig.muzzleFlash.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }
    if (this.leftMuzzleFlashTimer > 0) {
      this.leftMuzzleFlashTimer -= dt;
      this.leftMuzzleLight.intensity *= Math.exp(-32 * dt);
      if (this.leftMuzzleFlashTimer <= 0) {
        this.burulganDualLeft.muzzleFlash.visible = false;
        this.leftMuzzleLight.intensity = 0;
      }
    }

    // Smooth ADS interpolation (snappier ~105ms entry for QARĞI reflex optic; no ADS in dual mode)
    const adsTarget = isAds && !isDualBurulgan ? 1 : 0;
    const adsRate = weaponId === 'qargi' ? 22 : 16;
    const adsLerp = 1 - Math.exp(-adsRate * dt);
    this.adsBlend = THREE.MathUtils.lerp(this.adsBlend, adsTarget, adsLerp);

    // Hide 3D QARĞI rig once seated inside the 2D brushed-gunmetal rectangular reflex frame
    const hideForReflex =
      weaponId === 'qargi' &&
      this.adsBlend > 0.72 &&
      animState !== 'reload' &&
      animState !== 'draw';
    if (hideForReflex) {
      rig.root.visible = false;
      rig.muzzleFlash.visible = false;
    }

    // Step 2nd-order spring recoil & recover mouse-look inertia smoothly
    this.stepRecoilSprings(dt, weaponId);

    const lagDecay = Math.exp(-10 * dt);
    this.swayLagX *= lagDecay;
    this.swayLagY *= lagDecay;
    this.swayRoll *= lagDecay;

    const wantsSprint =
      grounded &&
      moveSpeed > 4.6 &&
      !isAds &&
      animState === 'idle' &&
      !isCrouching &&
      !isSilent &&
      this.recentFireTimer <= 0 &&
      weaponId !== 'qarmaq' &&
      weaponId !== 'qumbara';
    const sprintRate = wantsSprint ? 9.5 : 22;
    this.sprintBlend = THREE.MathUtils.lerp(
      this.sprintBlend,
      wantsSprint ? 1 : 0,
      1 - Math.exp(-sprintRate * dt),
    );
    if (this.sprintBlend < 0.002 && !wantsSprint) this.sprintBlend = 0;

    const wantsKnifeSprint =
      grounded &&
      weaponId === 'qarmaq' &&
      moveSpeed > 4.6 &&
      animState === 'idle' &&
      !isCrouching &&
      !isSilent;
    const knifeSprintRate = wantsKnifeSprint ? 10.5 : 20;
    this.knifeSprintBlend = THREE.MathUtils.lerp(
      this.knifeSprintBlend,
      wantsKnifeSprint ? 1 : 0,
      1 - Math.exp(-knifeSprintRate * dt),
    );
    if (this.knifeSprintBlend < 0.002 && !wantsKnifeSprint) this.knifeSprintBlend = 0;

    this.crouchBlend = THREE.MathUtils.lerp(
      this.crouchBlend,
      isCrouching && !isAds ? 1 : 0,
      1 - Math.exp(-12 * dt),
    );

    const hip = isDualBurulgan ? DUAL_BURULGAN_RIGHT_POSE : HIP_POSES[weaponId];
    const ads = isDualBurulgan ? DUAL_BURULGAN_RIGHT_POSE : ADS_POSES[weaponId];
    const inertiaScale = 1 - this.adsBlend * 0.85;
    let x = THREE.MathUtils.lerp(hip.x, ads.x, this.adsBlend) + this.swayLagX * inertiaScale;
    let y = THREE.MathUtils.lerp(hip.y, ads.y, this.adsBlend) + this.swayLagY * inertiaScale;
    let z = THREE.MathUtils.lerp(hip.z, ads.z, this.adsBlend) + this.recoilZ.pos;
    let rx = THREE.MathUtils.lerp(hip.rx, ads.rx, this.adsBlend) + this.recoilPitch.pos;
    let ry = THREE.MathUtils.lerp(hip.ry, ads.ry, this.adsBlend) + this.recoilYaw.pos;
    let rz =
      THREE.MathUtils.lerp(hip.rz, ads.rz, this.adsBlend) +
      this.swayRoll * inertiaScale +
      this.recoilRoll.pos;

    // Sprint low-ready / cradled stance learned from tactical FPS references
    if (this.sprintBlend > 0.001) {
      const sp = this.sprintBlend;
      if (weaponId === 'caxmaq') {
        y -= sp * 0.032;
        rx += sp * 0.16;
        rz -= sp * 0.14;
      } else if (weaponId === 'leylek' || weaponId === 'awm') {
        x -= sp * 0.06;
        y -= sp * 0.052;
        rx -= sp * 0.18;
        ry += sp * 0.34;
        rz -= sp * 0.22;
      } else {
        x -= sp * 0.055;
        y -= sp * 0.044;
        rx -= sp * 0.22;
        ry += sp * 0.38;
        rz -= sp * 0.28;
      }
    }

    // Athletic runner's carry when sprinting with QARMAQ kukri (left hand counter-pump runs after resetHandsToBase)
    let knifeSprintPump = 0;
    let knifeSprintPumpCos = 0;
    if (this.knifeSprintBlend > 0.001) {
      const sp = this.knifeSprintBlend;
      knifeSprintPump = Math.sin(this.swayTime * 1.15);
      knifeSprintPumpCos = Math.cos(this.swayTime * 1.15);
      x += sp * (0.042 + knifeSprintPump * 0.022);
      y += sp * (-0.044 + Math.abs(knifeSprintPumpCos) * 0.018);
      z += sp * 0.02;
      rx += sp * (-0.24 + knifeSprintPumpCos * 0.12);
      ry += sp * -0.34;
      rz += sp * (-0.38 + knifeSprintPump * 0.12);
    }

    // Crouch tactical inward cant, lateral strafe bank, and landing impact dip
    if (this.crouchBlend > 0.001) {
      rz += this.crouchBlend * 0.085;
      y -= this.crouchBlend * 0.015;
    }
    rz += strafeTiltRad * 1.35 * inertiaScale;
    y -= landDipOffset * 0.42 * inertiaScale;
    rx -= landDipOffset * 0.55 * inertiaScale;

    // Per-weapon idle breathing (calm 3s sniper rhythm) & figure-8 walk bob (FPS_Pistol_Walk)
    const walkFreq = weaponId === 'caxmaq' ? 9.6 : weaponId === 'leylek' ? 6.8 : 8.2;
    const breathFreq = weaponId === 'leylek' ? 1.05 : 1.7;
    this.swayTime += dt * (moveSpeed > 0.6 && grounded ? walkFreq : breathFreq);
    const moveRatio = grounded ? Math.min(1, moveSpeed / 6.2) : 0.15;
    const crouchSwayScale = 1 - this.crouchBlend * 0.35;
    const swayAmt = inertiaScale * crouchSwayScale * (0.0028 + moveRatio * 0.0115);
    const bobX = Math.cos(this.swayTime) * swayAmt;
    const bobY = -Math.abs(Math.sin(this.swayTime)) * swayAmt * 0.72;
    x += bobX;
    y += bobY;
    if (weaponId === 'caxmaq' && grounded && moveSpeed > 0.6) {
      rx -= Math.abs(Math.sin(this.swayTime)) * 0.016 * moveRatio * inertiaScale;
    } else if (weaponId === 'leylek' && moveSpeed <= 0.6) {
      rz += Math.sin(this.swayTime * 0.5) * 0.012 * inertiaScale;
    }

    let lx = DUAL_BURULGAN_LEFT_POSE.x + this.swayLagX * inertiaScale + bobX;
    let ly = DUAL_BURULGAN_LEFT_POSE.y + this.swayLagY * inertiaScale + bobY;
    let lz = DUAL_BURULGAN_LEFT_POSE.z + this.leftRecoilZ.pos;
    let lrx = DUAL_BURULGAN_LEFT_POSE.rx + this.leftRecoilPitch.pos;
    let lry = DUAL_BURULGAN_LEFT_POSE.ry + this.leftRecoilYaw.pos;
    let lrz =
      DUAL_BURULGAN_LEFT_POSE.rz + this.swayRoll * inertiaScale + this.leftRecoilRoll.pos;

    // Rhythmic alternating sprint sway between right and left SMGs in dual-ARI mode
    if (isDualBurulgan && grounded && moveSpeed > 2.5) {
      const sprintFactor = Math.min(1, (moveSpeed - 2.5) / 3.8);
      const stride = Math.sin(this.swayTime);
      const strideAlt = Math.sin(this.swayTime * 0.5);
      y += stride * 0.011 * sprintFactor;
      rx += strideAlt * 0.032 * sprintFactor;
      ly -= stride * 0.011 * sprintFactor;
      lrx -= strideAlt * 0.032 * sprintFactor;
    }

    // Pendulum physics for hanging compass medallion charm
    if (rig.charmGroup) {
      const targetZ = Math.cos(this.swayTime) * moveRatio * 0.18;
      this.charmVelZ += (-34 * (this.charmAngleZ - targetZ) - 5.2 * this.charmVelZ) * dt;
      this.charmVelX += (-30 * this.charmAngleX - 5.2 * this.charmVelX) * dt;
      this.charmAngleZ = Math.max(-0.85, Math.min(0.85, this.charmAngleZ + this.charmVelZ * dt));
      this.charmAngleX = Math.max(-0.75, Math.min(0.75, this.charmAngleX + this.charmVelX * dt));
      rig.charmGroup.rotation.z = this.charmAngleZ;
      rig.charmGroup.rotation.x = this.charmAngleX;
    }

    // Reset animated sub-parts and hands to their base transforms
    rig.magGroup.position.y = this.magBaseY[weaponId];
    rig.magGroup.rotation.x = this.magBaseRotX[weaponId];
    rig.boltGroup.position.z = this.boltBaseZ[weaponId];
    rig.boltGroup.rotation.z = 0;
    this.setLeftHandOpen(weaponId, false);
    this.resetHandsToBase(rig, weaponId);
    if (this.knifeSprintBlend > 0.001 && weaponId === 'qarmaq' && rig.leftHandGroup) {
      const sp = this.knifeSprintBlend;
      rig.leftHandGroup.position.x = this.leftHandBasePos.qarmaq.x - sp * knifeSprintPump * 0.032;
      rig.leftHandGroup.position.y =
        this.leftHandBasePos.qarmaq.y - sp * (0.02 - knifeSprintPumpCos * 0.024);
      rig.leftHandGroup.position.z = this.leftHandBasePos.qarmaq.z - sp * knifeSprintPump * 0.048;
    }

    if (isDualBurulgan) {
      this.burulganDualLeft.magGroup.position.y = this.dualLeftMagBaseY;
      this.burulganDualLeft.magGroup.rotation.x = -0.19;
      this.burulganDualLeft.boltGroup.position.z = this.dualLeftBoltBaseZ;
      this.burulganDualLeft.boltGroup.rotation.z = 0;
      if (this.burulganDualLeft.rightHandGroup) {
        this.burulganDualLeft.rightHandGroup.position.copy(this.dualLeftBaseRightHandPos);
        this.burulganDualLeft.rightHandGroup.rotation.copy(this.dualLeftBaseRightHandRot);
      }
    }

    // Independent fast reciprocating blowback + authentic slide/bolt lock-back on empty
    if (
      (weaponId === 'qargi' || weaponId === 'burulgan' || weaponId === 'caxmaq') &&
      animState !== 'reload'
    ) {
      const slideStroke = weaponId === 'caxmaq' ? 0.042 : weaponId === 'burulgan' ? 0.055 : 0.072;
      const locked = isSlideLocked && (weaponId === 'caxmaq' || weaponId === 'burulgan');
      const offset = locked ? slideStroke : this.slideKick * slideStroke;
      rig.boltGroup.position.z = this.boltBaseZ[weaponId] + offset;
      if (isDualBurulgan) {
        const leftOffset = locked ? 0.055 : this.leftSlideKick * 0.055;
        this.burulganDualLeft.boltGroup.position.z = this.dualLeftBoltBaseZ + leftOffset;
      }
    }

    // State-specific procedural animations
    if (animState === 'draw') {
      const clamped = Math.max(0, Math.min(1, animProgress));
      if (weaponId === 'leylek') {
        // High-angle upward-left roll/lift tilt presenting bolt handle, shroud & huge ocular bell
        const ease = 1 - Math.pow(1 - clamped, 3);
        const tiltArc = Math.sin(clamped * Math.PI);
        x -= tiltArc * 0.048;
        y -= (1 - ease) * 0.28 - tiltArc * 0.046;
        rx -= (1 - ease) * 0.42 - tiltArc * 0.16;
        ry += tiltArc * 0.11;
        rz += (1 - ease) * 0.2 + tiltArc * 0.24;
      } else if (weaponId === 'qarmaq') {
        // Crisp kukri wrist-flip spin draw snapping sharply into diagonal guard
        const ease = 1 - Math.pow(1 - clamped, 3);
        const flick = Math.sin(clamped * Math.PI);
        x -= (1 - ease) * 0.09 + flick * 0.055;
        y -= (1 - ease) * 0.28 - flick * 0.08;
        z -= flick * 0.04;
        rx -= flick * 0.45 + (1 - ease) * 0.34;
        ry -= (1 - ease) * 0.58 + flick * 0.28;
        rz += (1 - ease) * 0.95 + flick * 0.38;
      } else if (weaponId === 'qargi' || weaponId === 'burulgan') {
        // Snappier ease-out cubic draw raise for rifles and SMGs
        const fast = Math.min(1, clamped * 1.12);
        const ease = 1 - Math.pow(1 - fast, 3);
        y -= (1 - ease) * 0.32;
        rx -= (1 - ease) * 0.5;
        rz += (1 - ease) * 0.22;
        if (isDualBurulgan) {
          ly -= (1 - ease) * 0.32;
          lrx -= (1 - ease) * 0.5;
          lrz -= (1 - ease) * 0.22;
        }
      } else {
        const ease = 1 - Math.pow(1 - clamped, 3);
        y -= (1 - ease) * 0.34;
        rx -= (1 - ease) * 0.55;
        rz += (1 - ease) * 0.25;
      }
    } else if (animState === 'reload') {
      const p = animProgress;
      const tilt = Math.sin(p * Math.PI);
      const slideStroke = weaponId === 'caxmaq' ? 0.042 : weaponId === 'burulgan' ? 0.055 : 0.075;

      if (isDualBurulgan) {
        x += tilt * 0.04;
        y -= tilt * 0.11;
        rz -= tilt * 0.3;
        rx += tilt * 0.18;

        lx -= tilt * 0.04;
        ly -= tilt * 0.11;
        lrz += tilt * 0.3;
        lrx += tilt * 0.18;
      } else if (weaponId === 'caxmaq') {
        // USP / FPS_Pistol_Reload: -20° drop flick -> cant (+32° tactical / +45° empty) -> palm seat -> optional slide release
        const dropFlick = p < 0.25 ? Math.sin((p / 0.25) * Math.PI) : 0;
        const cantMax = isReloadEmpty ? 0.78 : 0.56;
        const cantWave = p < 0.72 ? smoothstep01(p / 0.22) * (1 - smoothstep01((p - 0.52) / 0.2)) : 0;
        const releaseJolt = isReloadEmpty && p > 0.74 && p < 0.9 ? Math.sin(((p - 0.74) / 0.16) * Math.PI) : 0;
        x -= tilt * 0.048;
        y -= tilt * 0.072 - releaseJolt * 0.012;
        rz += -dropFlick * 0.35 + cantWave * cantMax;
        rx += tilt * 0.14 + releaseJolt * 0.08;
      } else if (weaponId === 'qargi') {
        // Bullpup rear magwell roll (+32°), then inward cant (-41°) for charging-handle rack only when empty
        const rollWave = p < 0.68 ? Math.sin((p / 0.68) * Math.PI) : 0;
        const rackWave = isReloadEmpty && p >= 0.68 ? Math.sin(((p - 0.68) / 0.32) * Math.PI) : 0;
        x -= tilt * 0.068;
        y -= tilt * 0.088 + rackWave * 0.018;
        rz += rollWave * 0.56 - rackWave * 0.72;
        rx += tilt * 0.16 - rackWave * 0.09;
      } else if (weaponId === 'burulgan') {
        // Kriss Vector / Carbine: cant for stick mag swap -> snappy bolt-catch slap when empty
        const slapJolt = isReloadEmpty && p > 0.72 && p < 0.9 ? Math.sin(((p - 0.72) / 0.18) * Math.PI) : 0;
        x -= tilt * 0.045;
        y -= tilt * 0.078 - slapJolt * 0.016;
        rz += tilt * 0.38 - slapJolt * 0.16;
        rx += tilt * 0.12 - slapJolt * 0.06;
      } else if (weaponId === 'leylek' || weaponId === 'awm') {
        // Heavy sniper: authentic side-tilt (sniper_animation.glb ~31 deg) with heavy mag-seat inertia heave
        const seatHeave = p > 0.62 && p < 0.76 ? Math.sin(((p - 0.62) / 0.14) * Math.PI) : 0;
        x -= tilt * 0.042;
        y += tilt * 0.024 + seatHeave * 0.024;
        rz += tilt * (weaponId === 'awm' ? 0.54 : 0.28);
        rx += tilt * 0.14;
      }

      // Magazine drop & re-seat choreography (real separated MagGroup!)
      const magStart = (weaponId === 'leylek' || weaponId === 'awm') && isReloadEmpty ? 0.22 : 0.16;
      const magMid = (weaponId === 'leylek' || weaponId === 'awm') && isReloadEmpty ? 0.48 : 0.44;
      const magEnd = isReloadEmpty ? 0.68 : 0.88;
      if (p > magStart && p < magEnd) {
        const magT =
          p < magMid
            ? smoothstep01((p - magStart) / (magMid - magStart))
            : 1 - smoothstep01((p - magMid) / (magEnd - magMid));
        const dropAmt =
          weaponId === 'caxmaq' ? 0.17 : weaponId === 'leylek' || weaponId === 'awm' ? 0.24 : 0.22;
        const drop = Math.max(0, magT) * dropAmt;
        rig.magGroup.position.y = this.magBaseY[weaponId] - drop;
        rig.magGroup.rotation.x = this.magBaseRotX[weaponId] - Math.max(0, magT) * (weaponId === 'caxmaq' ? 0.12 : 0.26);
        if (isDualBurulgan) {
          this.burulganDualLeft.magGroup.position.y = this.dualLeftMagBaseY - drop;
          this.burulganDualLeft.magGroup.rotation.x = -0.19 - Math.max(0, magT) * 0.26;
        }
      }

      // Slide/bolt mechanics during empty reload
      if (isReloadEmpty) {
        if (weaponId === 'leylek' || weaponId === 'awm') {
          // Open bolt -> keep visibly open during mag swap -> push forward & lock closed
          if (p < 0.18) {
            const t = smoothstep01(p / 0.18);
            rig.boltGroup.rotation.z = Math.min(1, t * 2) * 0.78;
            rig.boltGroup.position.z = this.boltBaseZ[weaponId] + Math.max(0, t * 2 - 1) * 0.1;
            this.applyBoltHandIk(rig, weaponId, p, Math.min(1, p / 0.1));
          } else if (p < 0.72) {
            rig.boltGroup.rotation.z = 0.78;
            rig.boltGroup.position.z = this.boltBaseZ[weaponId] + 0.1;
          } else if (p < 0.92) {
            const t = 1 - smoothstep01((p - 0.72) / 0.2);
            rig.boltGroup.rotation.z = Math.min(1, t * 2) * 0.78;
            rig.boltGroup.position.z = this.boltBaseZ[weaponId] + Math.max(0, t * 2 - 1) * 0.1;
            this.applyBoltHandIk(rig, weaponId, p, 1);
          } else {
            this.applyBoltHandIk(rig, weaponId, p, 1 - smoothstep01((p - 0.92) / 0.08));
          }
        } else if (weaponId === 'caxmaq' || weaponId === 'burulgan') {
          // Slide/bolt starts locked back and slams forward cleanly at 0.78
          const releaseT = p < 0.78 ? 1 : 1 - smoothstep01((p - 0.78) / 0.08);
          rig.boltGroup.position.z = this.boltBaseZ[weaponId] + releaseT * slideStroke;
          if (isDualBurulgan) {
            this.burulganDualLeft.boltGroup.position.z = this.dualLeftBoltBaseZ + releaseT * 0.055;
          }
        } else if (weaponId === 'qargi' && p > 0.72 && p < 0.96) {
          const boltT = Math.sin(((p - 0.72) / 0.24) * Math.PI);
          rig.boltGroup.position.z = this.boltBaseZ[weaponId] + boltT * 0.075;
        }
      }

      if (!isDualBurulgan) {
        this.applyReloadHandIk(rig, weaponId, p, isReloadEmpty);
      }
    } else if (animState === 'bolt' && (weaponId === 'leylek' || weaponId === 'awm')) {
      const p = animProgress;
      const cycleTilt = Math.sin(p * Math.PI);
      const bolt = this.sampleLeylekBoltCycle(p);
      x -= cycleTilt * 0.032;
      y += cycleTilt * 0.034;
      rz += cycleTilt * 0.26 + bolt.rollRad;
      rx += cycleTilt * 0.12;
      ry += cycleTilt * 0.08;
      rig.boltGroup.rotation.z = bolt.rotZ;
      rig.boltGroup.position.z = this.boltBaseZ[weaponId] + bolt.pullZ;
      this.applyBoltHandIk(rig, weaponId, p);
    } else if (animState === 'melee' && weaponId === 'qarmaq') {
      const slash = this.applyKukriSlash(animProgress, this.meleeVariant);
      x += slash.dx;
      y += slash.dy;
      z += slash.dz;
      rx += slash.drx;
      ry += slash.dry;
      rz += slash.drz;
      if (rig.leftHandGroup) {
        rig.leftHandGroup.position.x = this.leftHandBasePos.qarmaq.x - slash.leftBrace * 0.05;
        rig.leftHandGroup.position.y = this.leftHandBasePos.qarmaq.y - slash.leftBrace * 0.04;
        rig.leftHandGroup.position.z = this.leftHandBasePos.qarmaq.z + slash.leftBrace * 0.04;
      }
    } else if (animState === 'throw' && weaponId === 'qumbara') {
      const p = animProgress;
      if (p < 0.38) {
        // Left open hand reaches to pull grenade pin
        const t = smoothstep01(p / 0.38);
        rig.boltGroup.position.z = this.boltBaseZ[weaponId] + t * 0.08;
        y += t * 0.05;
        z += t * 0.08;
        rx += t * 0.32;
        if (rig.leftHandGroup) {
          this.setLeftHandOpen(weaponId, true);
          rig.leftHandGroup.position.set(
            this.leftHandBasePos.qumbara.x + t * 0.05,
            this.leftHandBasePos.qumbara.y + t * 0.04,
            this.leftHandBasePos.qumbara.z - t * 0.02,
          );
        }
      } else if (p < 0.55) {
        // Yank pin outward
        const t = smoothstep01((p - 0.38) / 0.17);
        y += 0.05 - t * 0.04;
        z += 0.08 - t * 0.06;
        rx += 0.32 - t * 0.25;
        if (rig.leftHandGroup) {
          this.setLeftHandOpen(weaponId, true);
          rig.leftHandGroup.position.set(
            this.leftHandBasePos.qumbara.x + 0.05 - t * 0.14,
            this.leftHandBasePos.qumbara.y + 0.04 - t * 0.06,
            this.leftHandBasePos.qumbara.z - 0.02 + t * 0.06,
          );
        }
      } else {
        // Forward whip throw release
        const t = (p - 0.55) / 0.45;
        y -= Math.sin(t * Math.PI) * 0.14;
        z -= Math.sin(t * Math.PI) * 0.24;
        rx -= Math.sin(t * Math.PI) * 0.9;
      }
    } else if (animState === 'inspect') {
      const p = animProgress;
      const curve = Math.sin(p * Math.PI);
      if (isDualBurulgan) {
        x += curve * 0.04;
        y += curve * 0.04;
        ry -= Math.sin(p * Math.PI * 2) * 0.48;
        rz -= curve * 0.32;

        lx -= curve * 0.04;
        ly += curve * 0.04;
        lry += Math.sin(p * Math.PI * 2) * 0.48;
        lrz += curve * 0.32;
      } else if (weaponId === 'qarmaq') {
        // Signature kukri blade-roll & curved-edge inspection flourish
        // Keep left hand tucked cleanly below viewport so its sleeve cuff never floats in frame
        const roll = Math.sin(p * Math.PI * 2);
        x -= curve * 0.075;
        y += curve * 0.048;
        z -= curve * 0.03;
        rx += curve * 0.18 - roll * 0.12;
        ry += roll * 0.78;
        rz += curve * 0.52 + roll * 0.28;
        if (rig.leftHandGroup) {
          rig.leftHandGroup.position.set(
            this.leftHandBasePos.qarmaq.x - curve * 0.14,
            this.leftHandBasePos.qarmaq.y - curve * 0.28,
            this.leftHandBasePos.qarmaq.z + curve * 0.1,
          );
          rig.leftHandGroup.rotation.x += curve * 0.35;
        }
      } else if (weaponId === 'awm') {
        // Authentic sniper_animation.glb inspect: mag drop-check then half-bolt chamber press-check
        x -= curve * 0.08;
        y += curve * 0.048;
        rz += Math.sin(p * Math.PI) * 0.72;
        ry += Math.sin(p * Math.PI * 2) * 0.42;
        if (p > 0.18 && p < 0.52) {
          const mt = Math.sin(((p - 0.18) / 0.34) * Math.PI);
          rig.magGroup.position.y = this.magBaseY.awm - mt * 0.14;
          rig.magGroup.rotation.x = this.magBaseRotX.awm - mt * 0.28;
        }
        if (p > 0.58 && p < 0.86) {
          const bt = Math.sin(((p - 0.58) / 0.28) * Math.PI);
          rig.boltGroup.rotation.z = Math.min(1, bt * 1.6) * 0.65;
          rig.boltGroup.position.z = this.boltBaseZ.awm + bt * 0.055;
        }
      } else {
        // Two-flank showcase inspect: left flank -> right flank flip -> subtle bolt press-check
        x -= curve * 0.1;
        y += curve * 0.045;
        if (p < 0.45) {
          const t = smoothstep01(p / 0.22);
          rz += t * 0.78;
          ry += t * 0.52;
        } else if (p < 0.8) {
          const t = smoothstep01((p - 0.45) / 0.18);
          rz += THREE.MathUtils.lerp(0.78, -0.52, t);
          ry += THREE.MathUtils.lerp(0.52, -0.44, t);
          // Subtle press-check on rifles/pistol
          if (weaponId === 'qargi' || weaponId === 'burulgan' || weaponId === 'caxmaq') {
            const pc = Math.sin(Math.min(1, Math.max(0, (p - 0.56) / 0.2)) * Math.PI);
            rig.boltGroup.position.z = this.boltBaseZ[weaponId] + pc * 0.022;
          }
        } else {
          const r = 1 - smoothstep01((p - 0.8) / 0.2);
          rz -= 0.52 * r;
          ry -= 0.44 * r;
        }
        rx -= curve * 0.1;
      }
    }

    rig.root.position.set(x, y, z);
    rig.root.rotation.set(rx, ry, rz);

    if (isDualBurulgan) {
      this.burulganDualLeft.root.position.set(lx, ly, lz);
      this.burulganDualLeft.root.rotation.set(lrx, lry, lrz);
    }

    this.laserAllowed =
      weaponId === 'qargi' &&
      !hideForScope &&
      !hideForReflex &&
      this.adsBlend < 0.45 &&
      animState !== 'reload' &&
      animState !== 'draw' &&
      animState !== 'inspect';
    this.updateLaserAim(this.lastLaserDist);
    this.updateSlashArc(weaponId, animState, animProgress, this.meleeVariant);
  }

  public getMuzzleWorldOffset(
    weaponId: WeaponId,
    worldCamera: THREE.PerspectiveCamera,
    dualHand?: 'left' | 'right',
  ): THREE.Vector3 {
    const offset =
      weaponId === 'leylek' || weaponId === 'awm'
        ? new THREE.Vector3(0.165, -0.145, weaponId === 'awm' ? -1.08 : -1.14)
        : weaponId === 'burulgan' && this.burulganDual
          ? dualHand === 'left'
            ? new THREE.Vector3(-0.20, -0.115, -0.82)
            : new THREE.Vector3(0.20, -0.115, -0.82)
          : weaponId === 'burulgan'
            ? new THREE.Vector3(0.16, -0.145, -0.61)
            : weaponId === 'caxmaq'
              ? new THREE.Vector3(0.155, -0.125, -0.64)
              : new THREE.Vector3(0.15, -0.125, -0.65);
    return offset.applyQuaternion(worldCamera.quaternion).add(worldCamera.position);
  }

  public dispose(): void {
    this.disposed = true;
    this.rigs.qargi.dispose();
    this.rigs.leylek.dispose();
    this.rigs.awm.dispose();
    this.rigs.caxmaq.dispose();
    this.rigs.qarmaq.dispose();
    this.rigs.burulgan.dispose();
    this.burulganDualLeft.dispose();
    this.rigs.qumbara.dispose();
    for (const oldRig of this.retiredProceduralRigs) {
      oldRig.dispose();
    }
    this.retiredProceduralRigs.length = 0;
    this.scene.remove(this.laserBeam);
    this.laserGeo.dispose();
    this.laserMat.dispose();
    this.camera.remove(this.slashArcMesh);
    this.slashArcGeo.dispose();
    this.slashArcMat.dispose();
    this.assetLoader?.dispose();
    this.killStar3D.dispose();
    this.textures.dispose();
    this.envMap?.dispose();
  }
}
