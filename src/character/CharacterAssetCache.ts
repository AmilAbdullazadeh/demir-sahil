import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CHARACTERS, type CharacterId } from '../config/characters';
import type { WeaponId } from '../config/weapons';

export interface OperatorRigBones {
  hips: THREE.Bone;
  spine: THREE.Bone;
  head: THREE.Bone;
  lUpperArm: THREE.Bone;
  lForearm: THREE.Bone;
  rUpperArm: THREE.Bone;
  rForearm: THREE.Bone;
  lThigh: THREE.Bone;
  lShin: THREE.Bone;
  rThigh: THREE.Bone;
  rShin: THREE.Bone;
  rightHandAnchor: THREE.Group;
  leftHandAnchor: THREE.Group;
  headAnchor: THREE.Group;
  height: number;
  baseHipsY: number;
}

export interface OperatorPoseParams {
  weaponId: WeaponId;
  dualWield?: boolean;
  moveSpeed: number;
  isSprinting?: boolean;
  isCrouching?: boolean;
  crouchBlend?: number;
  isAirborne?: boolean;
  landSquash?: number;
  walkPhase: number;
  idlePhase: number;
  isReloading?: boolean;
  reloadProgress?: number;
  recoilKick?: number;
  meleeProgress?: number;
  throwProgress?: number;
  alive?: boolean;
  deathProgress?: number;
  deathHeadshot?: boolean;
  deathMeleeKnockback?: boolean;
  deathFallDir?: number;
  turnBank?: number;
  hitFlinch?: number;
  hitFlinchSide?: number;
  showcasePose?: boolean;
}

export interface ClonedCharacterInstance {
  root: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
  nativeBeret: THREE.Object3D | null;
  rig: OperatorRigBones | null;
  dispose: () => void;
}

interface RigTemplateEntry {
  template: THREE.Group;
  hasRig: boolean;
}

const templateCache = new Map<CharacterId, Promise<RigTemplateEntry | null>>();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Generates an RGBA alpha-cutout canvas texture by mapping pixel luminance
 * between [lowCut, highCut] to smooth transparency (used for hair and fur cards).
 */
function createLumaCutoutTexture(
  srcTex: THREE.Texture | null,
  lowCut: number,
  highCut: number,
): THREE.CanvasTexture | null {
  if (!srcTex || typeof document === 'undefined') return null;
  const img = srcTex.image as { width?: number; height?: number } | undefined;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  if (w <= 0 || h <= 0) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(srcTex.image as CanvasImageSource, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const span = Math.max(1, highCut - lowCut);
    for (let i = 0; i < d.length; i += 4) {
      const lum = Math.max(d[i], d[i + 1], d[i + 2]);
      const a = Math.max(0, Math.min(1, (lum - lowCut) / span));
      d[i + 3] = Math.round(a * 255);
    }
    ctx.putImageData(imgData, 0, 0);
    const out = new THREE.CanvasTexture(canvas);
    out.colorSpace = THREE.SRGBColorSpace;
    out.flipY = srcTex.flipY;
    out.wrapS = srcTex.wrapS;
    out.wrapT = srcTex.wrapT;
    out.anisotropy = 4;
    out.needsUpdate = true;
    return out;
  } catch {
    return null;
  }
}

function getSourceMap(rawMat: THREE.Material): THREE.Texture | null {
  if (
    rawMat instanceof THREE.MeshBasicMaterial ||
    rawMat instanceof THREE.MeshStandardMaterial
  ) {
    return rawMat.map ?? null;
  }
  return null;
}

function normalizeAylaTemplate(scene: THREE.Object3D): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.name = 'char-template-ayla';

  scene.rotation.y = -Math.PI / 2;
  scene.scale.setScalar(1.04);

  scene.traverse((obj) => {
    if (obj.name === 'noname_0_8' || obj.name === 'noname_0_12') {
      obj.visible = false;
      return;
    }
    if (obj.name === 'noname_0_11') {
      obj.userData.isNativeBeret = true;
    }
    if (!(obj instanceof THREE.Mesh)) return;

    obj.castShadow = true;
    obj.receiveShadow = true;

    const rawList = Array.isArray(obj.material) ? obj.material : [obj.material];
    const converted: THREE.MeshStandardMaterial[] = [];

    for (const rawMat of rawList) {
      const srcMap = getSourceMap(rawMat);
      let pbrMat: THREE.MeshStandardMaterial;

      if (obj.name === 'noname_0_4') {
        const cutout = createLumaCutoutTexture(srcMap, 12, 46);
        pbrMat = new THREE.MeshStandardMaterial({
          map: cutout ?? srcMap,
          color: 0xffffff,
          roughness: 0.62,
          metalness: 0.04,
          envMapIntensity: 0.58,
          side: THREE.DoubleSide,
          alphaTest: 0.28,
        });
      } else if (obj.name === 'noname_0_2') {
        const cutout = createLumaCutoutTexture(srcMap, 8, 30);
        pbrMat = new THREE.MeshStandardMaterial({
          map: cutout ?? srcMap,
          color: 0xffffff,
          roughness: 0.9,
          metalness: 0.0,
          envMapIntensity: 0.48,
          side: THREE.DoubleSide,
          alphaTest: 0.24,
        });
      } else if (obj.name === 'noname_0_1') {
        pbrMat = new THREE.MeshStandardMaterial({
          map: srcMap,
          color: 0xffffff,
          roughness: 0.58,
          metalness: 0.0,
          envMapIntensity: 0.55,
          side: THREE.DoubleSide,
        });
      } else if (obj.name === 'noname_0_11') {
        pbrMat = new THREE.MeshStandardMaterial({
          map: srcMap,
          color: 0xffffff,
          roughness: 0.88,
          metalness: 0.02,
          envMapIntensity: 0.52,
          side: THREE.DoubleSide,
        });
      } else {
        pbrMat = new THREE.MeshStandardMaterial({
          map: srcMap,
          color: 0xffffff,
          roughness: 0.78,
          metalness: 0.05,
          envMapIntensity: 0.55,
          side: THREE.DoubleSide,
        });
      }

      converted.push(pbrMat);
    }

    obj.material = Array.isArray(obj.material) ? converted : converted[0];
  });

  wrapper.add(scene);
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (Number.isFinite(box.min.y)) {
    scene.position.y = -box.min.y;
  }
  return wrapper;
}

function normalizeTuralTemplate(scene: THREE.Object3D): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.name = 'char-template-tural';

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;

    const rawList = Array.isArray(obj.material) ? obj.material : [obj.material];
    const converted: THREE.MeshStandardMaterial[] = [];

    for (const rawMat of rawList) {
      const srcMap = getSourceMap(rawMat);
      const isFace = obj.name.includes('face');
      const isFur = obj.name.includes('fur');
      const pbrMat = new THREE.MeshStandardMaterial({
        map: srcMap,
        color: 0xffffff,
        roughness: isFur ? 0.9 : isFace ? 0.68 : 0.8,
        metalness: isFur ? 0.0 : isFace ? 0.02 : 0.06,
        envMapIntensity: isFur ? 0.48 : 0.55,
        side: THREE.DoubleSide,
        ...(isFur ? { alphaTest: 0.32 } : {}),
      });
      converted.push(pbrMat);
    }

    obj.material = Array.isArray(obj.material) ? converted : converted[0];
  });

  wrapper.add(scene);
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (Number.isFinite(box.min.y)) {
    scene.position.y = -box.min.y;
  }
  return wrapper;
}

function normalizeNergizTemplate(scene: THREE.Object3D): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.name = 'char-template-nergiz';

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;

    const rawList = Array.isArray(obj.material) ? obj.material : [obj.material];
    const converted: THREE.MeshStandardMaterial[] = [];

    for (const rawMat of rawList) {
      const srcMap = getSourceMap(rawMat);
      const isFace = obj.name.includes('face');
      const isHair = obj.name.includes('hair');
      const pbrMat = new THREE.MeshStandardMaterial({
        map: srcMap,
        color: 0xffffff,
        roughness: isFace ? 0.56 : isHair ? 0.62 : 0.72,
        metalness: isFace ? 0.0 : isHair ? 0.02 : 0.06,
        envMapIntensity: 0.55,
        side: THREE.DoubleSide,
      });
      converted.push(pbrMat);
    }

    obj.material = Array.isArray(obj.material) ? converted : converted[0];
  });

  wrapper.add(scene);
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (Number.isFinite(box.min.y)) {
    scene.position.y = -box.min.y;
  }
  return wrapper;
}

// Bone indices inside our procedural 11-bone operator skeleton
const BONE_HIPS = 0;
const BONE_SPINE = 1;
const BONE_HEAD = 2;
const BONE_L_UPPER = 3;
const BONE_L_FORE = 4;
const BONE_R_UPPER = 5;
const BONE_R_FORE = 6;
const BONE_L_THIGH = 7;
const BONE_L_SHIN = 8;
const BONE_R_THIGH = 9;
const BONE_R_SHIN = 10;

function computeOperatorVertexWeights(
  x: number,
  y: number,
  H: number,
  isHeadLocked: boolean,
): { i0: number; w0: number; i1: number; w1: number } {
  if (isHeadLocked) {
    return { i0: BONE_HEAD, w0: 1, i1: BONE_SPINE, w1: 0 };
  }

  const ax = Math.abs(x);
  // Head & neck zone
  if (y > 0.82 * H && ax < 0.125 * H) {
    const t = smoothstep(0.82 * H, 0.87 * H, y);
    return { i0: BONE_HEAD, w0: t, i1: BONE_SPINE, w1: 1 - t };
  }

  // Arms split cleanly outside torso shoulder line
  if (y > 0.48 * H && ax > 0.095 * H) {
    const isLeft = x >= 0;
    const upper = isLeft ? BONE_L_UPPER : BONE_R_UPPER;
    const fore = isLeft ? BONE_L_FORE : BONE_R_FORE;
    if (ax < 0.145 * H) {
      const t = smoothstep(0.095 * H, 0.145 * H, ax);
      return { i0: upper, w0: t, i1: BONE_SPINE, w1: 1 - t };
    }
    if (ax > 0.185 * H) {
      const t = smoothstep(0.185 * H, 0.245 * H, ax);
      return { i0: fore, w0: t, i1: upper, w1: 1 - t };
    }
    return { i0: upper, w0: 1, i1: BONE_SPINE, w1: 0 };
  }

  // Legs below hip joint
  if (y < 0.5 * H) {
    const isLeft = x >= 0;
    const thigh = isLeft ? BONE_L_THIGH : BONE_R_THIGH;
    const shin = isLeft ? BONE_L_SHIN : BONE_R_SHIN;
    if (y > 0.44 * H) {
      const t = smoothstep(0.44 * H, 0.5 * H, y);
      return { i0: BONE_HIPS, w0: t, i1: thigh, w1: 1 - t };
    }
    if (y < 0.28 * H) {
      const t = smoothstep(0.22 * H, 0.28 * H, y);
      return { i0: thigh, w0: t, i1: shin, w1: 1 - t };
    }
    return { i0: thigh, w0: 1, i1: BONE_HIPS, w1: 0 };
  }

  // Torso blend from hips -> spine
  const t = smoothstep(0.5 * H, 0.62 * H, y);
  return { i0: BONE_SPINE, w0: t, i1: BONE_HIPS, w1: 1 - t };
}

/**
 * Converts a normalized static character GLB wrapper into a clean 11-bone
 * articulated `SkinnedMesh` operator template (`+Z` forward, feet at `Y = 0`)
 * so every bot and player avatar can run, jump, crouch, aim, reload, and fall!
 */
function buildArticulatedOperatorTemplate(
  wrapper: THREE.Group,
  id: CharacterId,
): RigTemplateEntry {
  wrapper.updateMatrixWorld(true);
  const fullBox = new THREE.Box3().setFromObject(wrapper);
  const H = Number.isFinite(fullBox.max.y) && fullBox.max.y > 0.5 ? fullBox.max.y : 1.75;

  const baseHipsY = 0.5 * H;
  const shoulderX = id === 'tural' ? 0.125 * H : 0.112 * H;
  const shoulderY = 0.275 * H;
  const elbowX = id === 'tural' ? 0.105 * H : 0.095 * H;
  const elbowY = -0.075 * H;
  const armFwdZ = id === 'ayla' ? 0.01 : 0.05;
  const handOffsetZ = id === 'ayla' ? 0.02 : 0.1;

  const hips = new THREE.Bone();
  hips.name = 'op_hips';
  hips.position.set(0, baseHipsY, 0);

  const spine = new THREE.Bone();
  spine.name = 'op_spine';
  spine.position.set(0, 0.02 * H, 0);
  hips.add(spine);

  const head = new THREE.Bone();
  head.name = 'op_head';
  head.position.set(0, 0.34 * H, 0);
  spine.add(head);

  const lUpperArm = new THREE.Bone();
  lUpperArm.name = 'op_l_upper';
  lUpperArm.position.set(shoulderX, shoulderY, 0);
  spine.add(lUpperArm);

  const lForearm = new THREE.Bone();
  lForearm.name = 'op_l_fore';
  lForearm.position.set(elbowX, elbowY, armFwdZ);
  lUpperArm.add(lForearm);

  const rUpperArm = new THREE.Bone();
  rUpperArm.name = 'op_r_upper';
  rUpperArm.position.set(-shoulderX, shoulderY, 0);
  spine.add(rUpperArm);

  const rForearm = new THREE.Bone();
  rForearm.name = 'op_r_fore';
  rForearm.position.set(-elbowX, elbowY, armFwdZ);
  rUpperArm.add(rForearm);

  const lThigh = new THREE.Bone();
  lThigh.name = 'op_l_thigh';
  lThigh.position.set(0.062 * H, -0.01 * H, 0);
  hips.add(lThigh);

  const lShin = new THREE.Bone();
  lShin.name = 'op_l_shin';
  lShin.position.set(0, -0.23 * H, 0);
  lThigh.add(lShin);

  const rThigh = new THREE.Bone();
  rThigh.name = 'op_r_thigh';
  rThigh.position.set(-0.062 * H, -0.01 * H, 0);
  hips.add(rThigh);

  const rShin = new THREE.Bone();
  rShin.name = 'op_r_shin';
  rShin.position.set(0, -0.23 * H, 0);
  rThigh.add(rShin);

  // Hand & head attachment anchors
  const rightHandAnchor = new THREE.Group();
  rightHandAnchor.name = 'op_r_hand_anchor';
  rightHandAnchor.position.set(-0.095 * H, -0.08 * H, handOffsetZ);
  rForearm.add(rightHandAnchor);

  const leftHandAnchor = new THREE.Group();
  leftHandAnchor.name = 'op_l_hand_anchor';
  leftHandAnchor.position.set(0.095 * H, -0.08 * H, handOffsetZ);
  lForearm.add(leftHandAnchor);

  const headAnchor = new THREE.Group();
  headAnchor.name = 'op_head_anchor';
  headAnchor.position.set(0, 0.06 * H, 0);
  head.add(headAnchor);

  const bones: THREE.Bone[] = [
    hips,
    spine,
    head,
    lUpperArm,
    lForearm,
    rUpperArm,
    rForearm,
    lThigh,
    lShin,
    rThigh,
    rShin,
  ];
  const skeleton = new THREE.Skeleton(bones);

  const riggedRoot = new THREE.Group();
  riggedRoot.name = `char-rigged-${id}`;
  riggedRoot.add(hips);
  riggedRoot.updateMatrixWorld(true);
  skeleton.calculateInverses();

  const sourceMeshes: THREE.Mesh[] = [];
  wrapper.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.visible) {
      sourceMeshes.push(obj);
    }
  });

  const tmpPos = new THREE.Vector3();
  for (const src of sourceMeshes) {
    const geo = src.geometry.clone();
    geo.applyMatrix4(src.matrixWorld);
    geo.computeVertexNormals();

    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const count = posAttr.count;
    const skinIndices = new Uint16Array(count * 4);
    const skinWeights = new Float32Array(count * 4);

    const nm = (src.name || '').toLowerCase();
    const isHeadLocked = Boolean(
      src.userData.isNativeBeret ||
        nm.includes('hair') ||
        nm.includes('fur') ||
        (nm.includes('face') && id !== 'nergiz'),
    );

    for (let i = 0; i < count; i++) {
      tmpPos.fromBufferAttribute(posAttr, i);
      // Guard NƏRGİZ's neck/upper-chest face mesh so only upper head rotates with head bone
      const lock = isHeadLocked || (nm.includes('face') && tmpPos.y > 0.85 * H);
      const { i0, w0, i1, w1 } = computeOperatorVertexWeights(tmpPos.x, tmpPos.y, H, lock);
      const sum = w0 + w1 || 1;
      const b = i * 4;
      skinIndices[b] = i0;
      skinIndices[b + 1] = i1;
      skinWeights[b] = w0 / sum;
      skinWeights[b + 1] = w1 / sum;
    }

    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    const skinned = new THREE.SkinnedMesh(geo, src.material);
    skinned.name = src.name;
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    skinned.frustumCulled = false;
    if (src.userData.isNativeBeret) {
      skinned.userData.isNativeBeret = true;
    }
    riggedRoot.add(skinned);
    skinned.bind(skeleton);
  }

  riggedRoot.userData.height = H;
  riggedRoot.userData.baseHipsY = baseHipsY;
  return { template: riggedRoot, hasRig: true };
}

function loadTemplate(id: CharacterId): Promise<RigTemplateEntry | null> {
  const existing = templateCache.get(id);
  if (existing) return existing;

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }

  const spec = CHARACTERS[id];
  const loader = new GLTFLoader();

  const promise = new Promise<RigTemplateEntry | null>((resolve) => {
    loader.load(
      spec.modelUrl,
      (gltf) => {
        const wrapper =
          id === 'ayla'
            ? normalizeAylaTemplate(gltf.scene)
            : id === 'tural'
              ? normalizeTuralTemplate(gltf.scene)
              : normalizeNergizTemplate(gltf.scene);
        resolve(buildArticulatedOperatorTemplate(wrapper, id));
      },
      undefined,
      () => {
        resolve(null);
      },
    );
  });

  templateCache.set(id, promise);
  return promise;
}

function findRigBones(root: THREE.Object3D): OperatorRigBones | null {
  const hips = root.getObjectByName('op_hips') as THREE.Bone | undefined;
  const spine = root.getObjectByName('op_spine') as THREE.Bone | undefined;
  const head = root.getObjectByName('op_head') as THREE.Bone | undefined;
  const lUpperArm = root.getObjectByName('op_l_upper') as THREE.Bone | undefined;
  const lForearm = root.getObjectByName('op_l_fore') as THREE.Bone | undefined;
  const rUpperArm = root.getObjectByName('op_r_upper') as THREE.Bone | undefined;
  const rForearm = root.getObjectByName('op_r_fore') as THREE.Bone | undefined;
  const lThigh = root.getObjectByName('op_l_thigh') as THREE.Bone | undefined;
  const lShin = root.getObjectByName('op_l_shin') as THREE.Bone | undefined;
  const rThigh = root.getObjectByName('op_r_thigh') as THREE.Bone | undefined;
  const rShin = root.getObjectByName('op_r_shin') as THREE.Bone | undefined;
  const rightHandAnchor = root.getObjectByName('op_r_hand_anchor') as THREE.Group | undefined;
  const leftHandAnchor = root.getObjectByName('op_l_hand_anchor') as THREE.Group | undefined;
  const headAnchor = root.getObjectByName('op_head_anchor') as THREE.Group | undefined;
  if (
    !hips ||
    !spine ||
    !head ||
    !lUpperArm ||
    !lForearm ||
    !rUpperArm ||
    !rForearm ||
    !lThigh ||
    !lShin ||
    !rThigh ||
    !rShin ||
    !rightHandAnchor ||
    !leftHandAnchor ||
    !headAnchor
  ) {
    return null;
  }
  const height = typeof root.userData.height === 'number' ? root.userData.height : 1.75;
  const baseHipsY =
    typeof root.userData.baseHipsY === 'number' ? root.userData.baseHipsY : 0.5 * height;
  return {
    hips,
    spine,
    head,
    lUpperArm,
    lForearm,
    rUpperArm,
    rForearm,
    lThigh,
    lShin,
    rThigh,
    rShin,
    rightHandAnchor,
    leftHandAnchor,
    headAnchor,
    height,
    baseHipsY,
  };
}

/**
 * Shared procedural combat animation solver for all 11-bone articulated GLB
 * operators (`BotEntity` allies/enemies AND `HeroOperatorModel` 3rd-person avatar).
 * Note: operator local space is `+Z` forward, `+Y` up, `+X` left, `-X` right.
 */
export function applyOperatorCombatPose(rig: OperatorRigBones, p: OperatorPoseParams): void {
  const alive = p.alive !== false;
  if (!alive) {
    const dp = Math.max(0, Math.min(1, p.deathProgress ?? 1));
    const fallDir = p.deathFallDir ?? 1;
    const isMeleeKb = Boolean(p.deathMeleeKnockback);
    const isHs = Boolean(p.deathHeadshot);

    // 3-stage articulated collapse: stagger/buckle (0..0.30) -> gravity fall (0.30..0.78) -> damped ground settle (0.78..1.0)
    const stage1 = Math.min(1, dp / 0.3);
    const stage2 = dp <= 0.3 ? 0 : Math.min(1, (dp - 0.3) / 0.48);
    const fallCurve = stage2 * stage2 * (3 - 2 * stage2);
    const settle = dp > 0.78 ? Math.sin(((dp - 0.78) / 0.22) * Math.PI) * 0.045 : 0;
    const buckle = Math.sin(stage1 * Math.PI * 0.85);
    const headSnapTarget = isHs ? -0.68 : isMeleeKb ? -0.52 : -0.25;

    const hipsDropY =
      dp < 0.3
        ? THREE.MathUtils.lerp(rig.baseHipsY, rig.baseHipsY * 0.76, stage1)
        : THREE.MathUtils.lerp(rig.baseHipsY * 0.76, 0.15, fallCurve) + settle;
    rig.hips.position.y = hipsDropY;
    rig.hips.rotation.set(
      -fallCurve * (Math.PI * 0.49) - stage1 * 0.14 + settle * 1.4,
      isMeleeKb ? fallCurve * 0.42 * fallDir : 0,
      fallCurve * (isMeleeKb ? 0.26 : 0.16) * fallDir,
    );
    rig.spine.rotation.set(
      stage1 * (isMeleeKb ? -0.24 : -0.12) * (1 - fallCurve),
      isMeleeKb ? Math.sin(stage1 * Math.PI) * 0.36 * fallDir : 0,
      0,
    );
    rig.head.rotation.set(
      THREE.MathUtils.lerp(stage1 * headSnapTarget * 0.7, headSnapTarget, fallCurve) - settle * 2.2,
      (stage1 * 0.18 + fallCurve * 0.24) * fallDir,
      0,
    );

    const legSplay = isMeleeKb ? 0.24 : 0.15;
    rig.lThigh.rotation.set(-buckle * 0.56 + fallCurve * 0.08, 0, -fallCurve * legSplay);
    rig.rThigh.rotation.set(-buckle * 0.42 + fallCurve * 0.12, 0, fallCurve * legSplay);
    rig.lShin.rotation.set(buckle * 0.96 + fallCurve * 0.18, 0, 0);
    rig.rShin.rotation.set(buckle * 0.72 + fallCurve * 0.14, 0, 0);

    rig.lUpperArm.rotation.order = 'YXZ';
    rig.rUpperArm.rotation.order = 'YXZ';
    rig.lForearm.rotation.order = 'YXZ';
    rig.rForearm.rotation.order = 'YXZ';
    const armSpread = isMeleeKb ? 0.62 : 0.42;
    rig.lUpperArm.rotation.set(-0.35 * (1 - fallCurve) - settle * 2.0, -0.15 * fallCurve, -0.25 - fallCurve * armSpread);
    rig.lForearm.rotation.set(-0.28 * (1 - fallCurve) - 0.16 * fallCurve, 0, 0);
    rig.rUpperArm.rotation.set(-0.4 * (1 - fallCurve) - settle * 2.0, 0.15 * fallCurve, 0.25 + fallCurve * armSpread);
    rig.rForearm.rotation.set(-0.24 * (1 - fallCurve) - 0.14 * fallCurve, 0, 0);
    return;
  }

  const crouch = Math.max(0, Math.min(1, p.crouchBlend ?? (p.isCrouching ? 1 : 0)));
  const airborne = Boolean(p.isAirborne);
  const landSquash = p.landSquash ?? 0;
  const speedNorm = Math.min(1, p.moveSpeed / 5.4);
  const sprint = p.isSprinting && speedNorm > 0.6 && !airborne && crouch < 0.3 ? 1 : 0;
  const breathe = Math.sin(p.idlePhase);
  const kick = p.recoilKick ?? 0;
  const reloadP = p.isReloading ? Math.max(0, Math.min(1, p.reloadProgress ?? 0)) : 0;
  const reloadWave = p.isReloading ? Math.sin(reloadP * Math.PI) : 0;
  const meleeP = p.meleeProgress ?? 0;
  const throwP = p.throwProgress ?? 0;

  // 1. Legs & hips (run / sprint / crouch / airborne jump / landing squash)
  if (airborne) {
    rig.hips.position.y = rig.baseHipsY - landSquash * 0.1;
    rig.hips.rotation.set(0.08, 0, 0);
    rig.lThigh.rotation.set(-0.55, 0, -0.05);
    rig.rThigh.rotation.set(-0.22, 0, 0.05);
    rig.lShin.rotation.set(0.95, 0, 0);
    rig.rShin.rotation.set(0.62, 0, 0);
  } else if (speedNorm > 0.06) {
    const s = Math.sin(p.walkPhase);
    const c = Math.cos(p.walkPhase);
    const stride = (0.42 + speedNorm * 0.18 + sprint * 0.18) * (1 - crouch * 0.38);
    const kneeMax = (0.72 * speedNorm + sprint * 0.34) * (1 - crouch * 0.25);
    const hipBounce = Math.abs(c) * (0.045 * speedNorm + sprint * 0.032) * (1 - crouch * 0.6);

    rig.hips.position.y = rig.baseHipsY - crouch * 0.32 - landSquash * 0.14 + hipBounce;
    rig.hips.rotation.set(0, s * (0.06 + sprint * 0.04) * speedNorm, s * 0.025 * speedNorm);

    rig.lThigh.rotation.set(-crouch * 0.92 + s * stride - landSquash * 0.25, 0, 0);
    rig.rThigh.rotation.set(-crouch * 0.92 - s * stride - landSquash * 0.25, 0, 0);
    rig.lShin.rotation.set(Math.max(0.06, crouch * 1.12 + Math.max(0, -c) * kneeMax + landSquash * 0.4), 0, 0);
    rig.rShin.rotation.set(Math.max(0.06, crouch * 1.12 + Math.max(0, c) * kneeMax + landSquash * 0.4), 0, 0);
  } else {
    rig.hips.position.y = rig.baseHipsY - crouch * 0.34 - landSquash * 0.15 + breathe * 0.004;
    rig.hips.rotation.set(0, -0.1, 0);
    rig.lThigh.rotation.set(-crouch * 0.98 - landSquash * 0.25, 0, -0.04);
    rig.rThigh.rotation.set(-crouch * 0.98 + 0.06 - landSquash * 0.25, 0, 0.04);
    rig.lShin.rotation.set(crouch * 1.18 + 0.06 + landSquash * 0.4, 0, 0);
    rig.rShin.rotation.set(crouch * 1.18 + 0.08 + landSquash * 0.4, 0, 0);
  }

  // 2. Spine & head
  const flinch = p.hitFlinch ?? 0;
  const flinchSide = p.hitFlinchSide ?? 1;
  const meleeTwist = p.weaponId === 'qarmaq' && meleeP > 0 ? Math.sin(meleeP * Math.PI) * 0.42 : 0;
  const leanFwd = 0.06 * speedNorm + sprint * 0.15 + crouch * 0.22 - kick * 0.14 - flinch * 0.22;
  const twist = speedNorm > 0.06 ? -Math.sin(p.walkPhase) * (0.1 + sprint * 0.06) * speedNorm : 0;
  const bank = p.turnBank ?? 0;
  rig.spine.rotation.set(
    leanFwd + (p.weaponId === 'qarmaq' && meleeP > 0 ? Math.sin(meleeP * Math.PI) * 0.14 : 0),
    twist + meleeTwist + (p.showcasePose ? 0.08 : 0.06),
    bank + flinch * 0.1 * flinchSide,
  );
  rig.head.rotation.set(
    -leanFwd * 0.55 - breathe * 0.015 - flinch * 0.25,
    speedNorm > 0.06 ? Math.sin(p.walkPhase) * 0.05 * speedNorm : Math.sin(p.idlePhase * 0.55) * 0.07,
    0,
  );

  // 3. Arms — always pulled cleanly out of A-pose into active weapon grips!
  // Use 'YXZ' Euler order so Z adducts down from A-pose, X pitches forward (+Z),
  // and Y yaws inward toward the chest centerline (+X is left, -X is right).
  rig.rUpperArm.rotation.order = 'YXZ';
  rig.rForearm.rotation.order = 'YXZ';
  rig.lUpperArm.rotation.order = 'YXZ';
  rig.lForearm.rotation.order = 'YXZ';

  const wid = p.weaponId;
  let rUx = -0.75;
  let rUy = 0.35;
  let rUz = 0.72; // adduct right arm down & inward toward torso
  let rFx = -0.7;
  let rFy = 0.25;
  let rFz = 0.15;

  let lUx = -0.85;
  let lUy = -0.72;
  let lUz = -0.68; // adduct left arm across chest to support forend
  let lFx = -0.55;
  let lFy = -0.45;
  let lFz = -0.15;

  if (wid === 'burulgan' && p.dualWield) {
    // Akimbo twin-SMG combat stance
    rUx = -0.95; rUy = 0.06;  rUz = 0.72;  rFx = -0.42; rFy = 0.05;  rFz = 0.1;
    lUx = -0.95; lUy = -0.06; lUz = -0.72; lFx = -0.42; lFy = -0.05; lFz = -0.1;
  } else if (wid === 'caxmaq') {
    // Two-handed tactical pistol grip converging slightly left-of-center
    rUx = -1.15; rUy = 0.28;  rUz = 0.78;  rFx = -0.3;  rFy = 0.15;  rFz = 0.1;
    lUx = -1.15; lUy = -0.42; lUz = -0.78; lFx = -0.3;  lFy = -0.25; lFz = -0.1;
  } else if (wid === 'qarmaq') {
    // Kukri guard & diagonal slash swing
    const slash = meleeP > 0 ? Math.sin(meleeP * Math.PI) : 0;
    rUx = -0.62 - slash * 0.58;
    rUy = 0.18 + slash * 0.45;
    rUz = 0.68 - slash * 0.16;
    rFx = -0.68 - slash * 0.22;
    rFy = 0.2;
    rFz = 0.12;
    lUx = -0.52; lUy = -0.35; lUz = -0.68; lFx = -0.78; lFy = -0.28; lFz = -0.12;
  } else if (wid === 'qumbara') {
    // Grenade ready / cock back & throw whip
    const wind = throwP > 0 && throwP < 0.45 ? throwP / 0.45 : 0;
    const whip = throwP >= 0.45 ? Math.sin(((throwP - 0.45) / 0.55) * Math.PI) : 0;
    rUx = -1.05 + wind * 0.48 - whip * 0.62;
    rUy = 0.15;
    rUz = 0.62;
    rFx = -0.95 + whip * 0.82;
    rFy = 0.1;
    rFz = 0.08;
    lUx = -0.72; lUy = -0.42; lUz = -0.68; lFx = -0.72; lFy = -0.28; lFz = -0.1;
  } else if (wid === 'leylek' || wid === 'awm') {
    // Heavy bolt-action rifle shouldered high
    rUx = -0.82; rUy = 0.32;  rUz = 0.74;  rFx = -0.72; rFy = 0.25;  rFz = 0.15;
    lUx = -0.98; lUy = -0.68; lUz = -0.64; lFx = -0.45; lFy = -0.42; lFz = -0.12;
  }

  // Sprint lowers weapon slightly across chest while arms pump athletically
  if (sprint && !p.isReloading) {
    const pump = Math.sin(p.walkPhase) * 0.24;
    if (wid === 'qarmaq' && meleeP <= 0) {
      // Athletic runner's counter-swinging knife sprint
      rUx += 0.22 + pump * 1.15;
      lUx += 0.18 - pump * 1.25;
      rUy += 0.24;
      lUy -= 0.14;
      rFx -= 0.22;
      lFx -= 0.28;
    } else {
      rUx += 0.32 + pump * 0.62;
      lUx += 0.24 - pump * 0.35;
      rUy += 0.3;
      lUy -= 0.1;
    }
  }

  // Reload choreography (left arm dips to magwell then racks charging handle)
  if (p.isReloading) {
    lUx += reloadWave * 0.34;
    lFx += reloadP > 0.65 ? -0.28 * reloadWave : reloadWave * 0.24;
    rUz -= reloadWave * 0.14;
    rUx += reloadWave * 0.1;
  }

  // Recoil kick
  rUx -= kick * 0.24;
  lUx -= kick * 0.16;

  rig.rUpperArm.rotation.set(rUx + breathe * 0.014, rUy, rUz);
  rig.rForearm.rotation.set(rFx, rFy, rFz);
  rig.lUpperArm.rotation.set(lUx + breathe * 0.012, lUy, lUz);
  rig.lForearm.rotation.set(lFx, lFy, lFz);
}

/**
 * Loads a cached articulated operator GLB once per characterId and returns an
 * independently rigged clone (`SkeletonUtils.clone`) with per-instance PBR
 * materials sharing GPU geometry & textures.
 */
export async function loadCharacterInstance(
  id: CharacterId,
): Promise<ClonedCharacterInstance | null> {
  const entry = await loadTemplate(id);
  if (!entry) return null;

  const root = entry.hasRig
    ? (SkeletonUtils.clone(entry.template) as THREE.Group)
    : entry.template.clone(true);
  root.name = `char-instance-${id}`;
  root.userData.height = entry.template.userData.height;
  root.userData.baseHipsY = entry.template.userData.baseHipsY;

  const materials: THREE.MeshStandardMaterial[] = [];
  let nativeBeret: THREE.Object3D | null = null;

  root.traverse((obj) => {
    if (obj.userData.isNativeBeret) {
      nativeBeret = obj;
    }
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    if (obj instanceof THREE.SkinnedMesh) {
      obj.frustumCulled = false;
    }

    if (Array.isArray(obj.material)) {
      const cloned = obj.material.map((m) => {
        if (m instanceof THREE.MeshStandardMaterial) {
          const cm = m.clone();
          materials.push(cm);
          return cm;
        }
        return m;
      });
      obj.material = cloned;
    } else if (obj.material instanceof THREE.MeshStandardMaterial) {
      const cm = obj.material.clone();
      materials.push(cm);
      obj.material = cm;
    }
  });

  return {
    root,
    materials,
    nativeBeret,
    rig: entry.hasRig ? findRigBones(root) : null,
    dispose: () => {
      for (const m of materials) {
        m.dispose();
      }
      materials.length = 0;
    },
  };
}
