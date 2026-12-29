import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GRENADE_ORDER, GRENADES, type GrenadeVariantId } from '../config/grenades';
import type { WeaponSkinSpec } from '../config/ranks';
import type { WeaponId } from '../config/weapons';
import { createCollimatedReticleMaterial } from './WeaponModels';

export interface LoadedWeaponAsset {
  id: WeaponId;
  root: THREE.Group;
  magGroup: THREE.Group;
  boltGroup: THREE.Group;
  stockGroup?: THREE.Group;
  muzzlePoint: THREE.Object3D;
  laserPoint?: THREE.Object3D;
  handLSocket?: THREE.Object3D;
  handRSocket?: THREE.Object3D;
  adsSocket?: THREE.Object3D;
  applySkin: (skin: WeaponSkinSpec) => void;
  setGrenadeVariant?: (variantId: GrenadeVariantId) => void;
  dispose: () => void;
}

export interface LoadedFpsHands {
  rightHand: THREE.Object3D;
  leftHand: THREE.Object3D;
  leftHandOpen: THREE.Object3D;
  dispose: () => void;
}

interface WeaponPBRMaps {
  gunmetalAlbedo: THREE.Texture;
  gunmetalNormal: THREE.Texture;
  gunmetalRoughness: THREE.Texture;
  polymerAlbedo: THREE.Texture;
  polymerNormal: THREE.Texture;
  polymerRoughness: THREE.Texture;
}

const TEXTURE_BASE = './textures/weapons';
const MODEL_BASE = './models';

const SKIP_TEXTURE_RE = /(brass|copper|cartridge|bullet|round|honededge)/i;
const HONED_EDGE_RE = /honededge/i;
const RUBBER_PART_RE = /(rubber|buttpad|buttrib|foregrip|lenscap|dustcover|safety|gripwrap)/i;
const BORE_PART_RE = /(borerecess|bore|vent|cavity|pocket)/i;

function findNamedObject(root: THREE.Object3D, targetName: string): THREE.Object3D | null {
  const exact = root.getObjectByName(targetName);
  if (exact) return exact;
  const lower = targetName.toLowerCase();
  let match: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (!match && obj.name && obj.name.toLowerCase() === lower) {
      match = obj;
    }
  });
  return match;
}

function findNamedWithFallback(
  root: THREE.Object3D,
  targetName: string,
  fallbackNames?: readonly string[],
): THREE.Object3D | null {
  const exact = findNamedObject(root, targetName);
  if (exact) return exact;
  if (fallbackNames) {
    for (const alt of fallbackNames) {
      const hit = findNamedObject(root, alt);
      if (hit) return hit;
    }
  }
  return null;
}

function ensureGroup(
  root: THREE.Group,
  targetName: string,
  fallbackNames?: readonly string[],
): THREE.Group {
  const found = findNamedWithFallback(root, targetName, fallbackNames);
  if (!found) {
    const empty = new THREE.Group();
    empty.name = targetName;
    root.add(empty);
    return empty;
  }
  if (found instanceof THREE.Group) {
    return found;
  }
  const wrapper = new THREE.Group();
  wrapper.name = targetName;
  wrapper.position.copy(found.position);
  wrapper.rotation.copy(found.rotation);
  wrapper.scale.copy(found.scale);
  found.position.set(0, 0, 0);
  found.rotation.set(0, 0, 0);
  found.scale.set(1, 1, 1);
  if (found.parent) {
    found.parent.add(wrapper);
  } else {
    root.add(wrapper);
  }
  wrapper.add(found);
  return wrapper;
}

function ensureMuzzlePoint(root: THREE.Group): THREE.Object3D {
  const found = findNamedWithFallback(root, 'MuzzlePoint', ['Socket_Muzzle']);
  if (found) return found;
  const fallback = new THREE.Object3D();
  fallback.name = 'MuzzlePoint';
  const box = new THREE.Box3().setFromObject(root);
  fallback.position.set(0, 0.02, Math.min(-0.2, box.min.z));
  root.add(fallback);
  return fallback;
}

function meshVolume(mesh: THREE.Mesh): number {
  const geo = mesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const box = geo.boundingBox;
  if (!box) return 0;
  const sx = box.max.x - box.min.x;
  const sy = box.max.y - box.min.y;
  const sz = box.max.z - box.min.z;
  return Math.max(0, sx * sy * sz);
}

function upgradeToClearcoatBody(
  src: THREE.MeshStandardMaterial,
  hasVertexColors: boolean,
): THREE.MeshPhysicalMaterial {
  if (src instanceof THREE.MeshPhysicalMaterial) {
    src.clearcoat = 0.32;
    src.clearcoatRoughness = 0.24;
    src.envMapIntensity = 1.5;
    src.vertexColors = hasVertexColors;
    src.needsUpdate = true;
    return src;
  }

  const phys = new THREE.MeshPhysicalMaterial({
    name: src.name,
    color: src.color.clone(),
    map: src.map,
    normalMap: src.normalMap,
    normalScale: src.normalScale.clone(),
    roughnessMap: src.roughnessMap,
    roughness: src.roughness,
    metalnessMap: src.metalnessMap,
    metalness: src.metalness,
    aoMap: src.aoMap,
    aoMapIntensity: src.aoMapIntensity,
    emissive: src.emissive.clone(),
    emissiveMap: src.emissiveMap,
    emissiveIntensity: src.emissiveIntensity,
    envMapIntensity: 1.5,
    transparent: src.transparent,
    opacity: src.opacity,
    alphaTest: src.alphaTest,
    side: src.side,
    depthWrite: src.depthWrite,
    depthTest: src.depthTest,
    toneMapped: src.toneMapped,
    vertexColors: hasVertexColors,
    flatShading: src.flatShading,
    fog: src.fog,
    wireframe: src.wireframe,
    clearcoat: 0.32,
    clearcoatRoughness: 0.24,
  });
  phys.needsUpdate = true;
  return phys;
}

/**
 * Loads standalone 512px PBR weapon texture maps and binary GLB weapon models,
 * wires live skin color binding for SkinBody_* / SkinAccent_* / SkinDetail_*
 * meshes (with graceful fallback for third-party CC0 GLBs), and tracks GPU
 * resources for clean disposal.
 */
export class WeaponAssetLoader {
  private readonly gltfLoader = new GLTFLoader();
  private readonly textureLoader = new THREE.TextureLoader();
  private mapsPromise: Promise<WeaponPBRMaps | null> | null = null;
  private maps: WeaponPBRMaps | null = null;
  private readonly glbBufferCache = new Map<WeaponId, Promise<ArrayBuffer>>();
  private readonly loadedAssets = new Set<LoadedWeaponAsset>();
  private loadedHands: LoadedFpsHands | null = null;
  private disposed = false;

  public async loadFpsHands(): Promise<LoadedFpsHands | null> {
    if (this.disposed) return null;
    if (this.loadedHands) return this.loadedHands;
    try {
      const gltf = await this.gltfLoader.loadAsync(`${MODEL_BASE}/fps_hands.glb`);
      if (this.disposed) return null;

      const rightHand = findNamedObject(gltf.scene, 'FPS_Hand_Right');
      const leftHand = findNamedObject(gltf.scene, 'FPS_Hand_Left');
      const leftHandOpen = findNamedObject(gltf.scene, 'FPS_Hand_Left_Open');
      if (!rightHand || !leftHand || !leftHandOpen) return null;

      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      const texs = new Set<THREE.Texture>();
      gltf.scene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        geos.add(obj.geometry);
        obj.frustumCulled = false;
        const mList = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mList) {
          mats.add(m);
          if (m instanceof THREE.MeshStandardMaterial) {
            m.transparent = false;
            m.opacity = 1.0;
            m.depthWrite = true;
            m.side = THREE.DoubleSide;
            m.envMapIntensity = 1.45;
            m.roughness = Math.min(m.roughness, 0.78);
            for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap]) {
              if (t) texs.add(t);
            }
            m.needsUpdate = true;
          }
        }
      });

      const handle: LoadedFpsHands = {
        rightHand,
        leftHand,
        leftHandOpen,
        dispose: () => {
          for (const g of geos) g.dispose();
          for (const m of mats) m.dispose();
          for (const t of texs) t.dispose();
        },
      };
      this.loadedHands = handle;
      return handle;
    } catch {
      return null;
    }
  }

  private loadGlbBuffer(id: WeaponId): Promise<ArrayBuffer> {
    const cached = this.glbBufferCache.get(id);
    if (cached) return cached;
    const promise = fetch(`${MODEL_BASE}/${id}.glb`).then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch weapon GLB "${id}.glb": HTTP ${res.status}`);
      }
      return res.arrayBuffer();
    });
    this.glbBufferCache.set(id, promise);
    promise.catch(() => {
      if (this.glbBufferCache.get(id) === promise) {
        this.glbBufferCache.delete(id);
      }
    });
    return promise;
  }

  /**
   * Loads an independent GLB weapon instance with its own mutable `root`,
   * `magGroup`, `boltGroup`, `stockGroup`, materials, and geometries while
   * reusing the cached raw GLB ArrayBuffer to avoid duplicate network fetches.
   */
  public async loadWeaponInstance(id: WeaponId): Promise<LoadedWeaponAsset | null> {
    return this.loadWeapon(id);
  }

  private loadTexture(url: string, isSRGB: boolean): Promise<THREE.Texture> {
    return new Promise((resolve, reject) => {
      this.textureLoader.load(
        url,
        (tex) => {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.anisotropy = 4;
          tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.flipY = true;
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        reject,
      );
    });
  }

  public loadMaps(): Promise<WeaponPBRMaps | null> {
    if (this.mapsPromise) return this.mapsPromise;
    this.mapsPromise = Promise.all([
      this.loadTexture(`${TEXTURE_BASE}/gunmetal_albedo.png`, true),
      this.loadTexture(`${TEXTURE_BASE}/gunmetal_normal.png`, false),
      this.loadTexture(`${TEXTURE_BASE}/gunmetal_roughness.png`, false),
      this.loadTexture(`${TEXTURE_BASE}/polymer_albedo.png`, true),
      this.loadTexture(`${TEXTURE_BASE}/polymer_normal.png`, false),
      this.loadTexture(`${TEXTURE_BASE}/polymer_roughness.png`, false),
    ])
      .then(
        ([
          gunmetalAlbedo,
          gunmetalNormal,
          gunmetalRoughness,
          polymerAlbedo,
          polymerNormal,
          polymerRoughness,
        ]) => {
          if (this.disposed) {
            gunmetalAlbedo.dispose();
            gunmetalNormal.dispose();
            gunmetalRoughness.dispose();
            polymerAlbedo.dispose();
            polymerNormal.dispose();
            polymerRoughness.dispose();
            return null;
          }
          const pack: WeaponPBRMaps = {
            gunmetalAlbedo,
            gunmetalNormal,
            gunmetalRoughness,
            polymerAlbedo,
            polymerNormal,
            polymerRoughness,
          };
          this.maps = pack;
          return pack;
        },
      )
      .catch(() => null);
    return this.mapsPromise;
  }

  public async loadWeapon(id: WeaponId): Promise<LoadedWeaponAsset | null> {
    if (this.disposed) return null;

    const [maps, gltf] = await Promise.all([
      this.loadMaps(),
      typeof fetch === 'function'
        ? this.loadGlbBuffer(id).then((buf) => this.gltfLoader.parseAsync(buf.slice(0), ''))
        : this.gltfLoader.loadAsync(`${MODEL_BASE}/${id}.glb`),
    ]);

    const root = new THREE.Group();
    root.name = `glb-viewmodel-${id}`;
    root.add(gltf.scene);

    // Normalize oversized millimeter-scaled FBX weapon exports (e.g., qargi_a3.glb)
    gltf.scene.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(gltf.scene);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    if (Math.max(rawSize.x, rawSize.y, rawSize.z) > 5.0) {
      const normGroup = new THREE.Group();
      normGroup.name = 'NormalizedWeaponRoot';
      root.remove(gltf.scene);
      normGroup.add(gltf.scene);
      root.add(normGroup);

      const targetLen = 0.836;
      const majorSpan = Math.max(rawSize.x, rawSize.z);
      const scale = targetLen / majorSpan;
      if (rawSize.x > rawSize.z) {
        // Rotate -X muzzle -> -Z forward and +Z side rail -> -X left
        normGroup.rotation.y = -Math.PI / 2;
      }
      normGroup.scale.setScalar(scale);
      normGroup.position.set(0, -0.025, 0);

      if (id === 'qargi') {
        const ensureCalibratedSocket = (
          sockName: string,
          aliases: readonly string[],
          pos: readonly [number, number, number],
        ): void => {
          if (!findNamedWithFallback(root, sockName, aliases)) {
            const s = new THREE.Object3D();
            s.name = sockName;
            s.position.set(pos[0], pos[1], pos[2]);
            root.add(s);
          }
        };
        ensureCalibratedSocket('MuzzlePoint', ['Socket_Muzzle'], [0, 0.018, -0.458]);
        ensureCalibratedSocket('LaserPoint', ['Socket_Light'], [-0.052, 0.038, -0.387]);
        ensureCalibratedSocket('Socket_HandR', [], [0, -0.075, 0.04]);
        ensureCalibratedSocket('Socket_HandL', [], [0, -0.082, -0.212]);
      }
    }

    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const ownedTextures = new Set<THREE.Texture>();

    const bodyMats = new Set<THREE.MeshStandardMaterial>();
    const bakedPbrBodyMats = new Set<THREE.MeshStandardMaterial>();
    const accentMats = new Set<THREE.MeshStandardMaterial>();
    const detailMats = new Set<THREE.MeshStandardMaterial>();
    const fallbackCandidates: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; volume: number }[] = [];
    const enhancedMats = new Set<THREE.MeshStandardMaterial>();
    const upgradedBodyMats = new Map<string, THREE.MeshPhysicalMaterial>();
    const vertexColorVariantMats = new Map<string, THREE.MeshStandardMaterial>();
    const rawMatKeyMap = new Map<THREE.MeshStandardMaterial, number>();
    let nextRawMatId = 1;
    const getRawMatKey = (raw: THREE.MeshStandardMaterial, hasVC: boolean): string => {
      let idNum = rawMatKeyMap.get(raw);
      if (idNum === undefined) {
        idNum = nextRawMatId++;
        rawMatKeyMap.set(raw, idNum);
      }
      return `${idNum}:${hasVC ? '1' : '0'}`;
    };

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      geometries.add(obj.geometry);

      const name = obj.name || '';
      const hasVertexColors = Boolean(obj.geometry.attributes.color);
      const isGlass = name.startsWith('Glass_');
      const isEmissive = name.startsWith('Emissive_');
      const isEmissiveReticle = name.startsWith('Emissive_Reticle');
      const isEmissiveTritium = name.startsWith('Emissive_Tritium');
      const isEmissiveLaser = name.includes('LaserLens');
      const isSkinBody = name.startsWith('SkinBody_');
      const isSkinAccent = name.startsWith('SkinAccent_');
      const isSkinDetail = name.startsWith('SkinDetail_');
      const isMetalPrefix = name.startsWith('Metal_');
      const isRubberPrefix = name.startsWith('Rubber_');

      const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
      const nextMats: THREE.Material[] = [];

      for (const rawMat of matList) {
        if (isEmissiveReticle) {
          const baseMap =
            rawMat instanceof THREE.MeshStandardMaterial ||
            rawMat instanceof THREE.MeshBasicMaterial
              ? (rawMat.map ?? null)
              : null;
          let reticleHex =
            id === 'qargi' ? 0xff3535 : id === 'burulgan' ? 0xff3535 : 0x62f2df;
          if (rawMat instanceof THREE.MeshStandardMaterial) {
            const emHex = rawMat.emissive.getHex();
            const colHex = rawMat.color.getHex();
            if (emHex !== 0) reticleHex = emHex;
            else if (colHex !== 0) reticleHex = colHex;
          } else if (rawMat instanceof THREE.MeshBasicMaterial) {
            const colHex = rawMat.color.getHex();
            if (colHex !== 0) reticleHex = colHex;
          }
          const reticleMat = createCollimatedReticleMaterial(baseMap, reticleHex, 2.15);
          materials.add(rawMat);
          materials.add(reticleMat);
          nextMats.push(reticleMat);
          continue;
        }

        if (!(rawMat instanceof THREE.MeshStandardMaterial)) {
          materials.add(rawMat);
          nextMats.push(rawMat);
          continue;
        }

        let mat: THREE.MeshStandardMaterial = rawMat;
        materials.add(rawMat);

        const combinedLabel = `${name} ${rawMat.name}`;
        const isHonedEdge = HONED_EDGE_RE.test(combinedLabel);
        const hasBakedPbrMaps = Boolean(
          rawMat.map && (rawMat.roughnessMap || rawMat.metalnessMap || rawMat.normalMap),
        );

        if (hasBakedPbrMaps) {
          for (const tex of [
            rawMat.map,
            rawMat.normalMap,
            rawMat.roughnessMap,
            rawMat.metalnessMap,
            rawMat.aoMap,
            rawMat.emissiveMap,
          ]) {
            if (tex) ownedTextures.add(tex);
          }
          const isBakedGlass =
            isGlass || /(glass|lens|sight|window|optic|reticle)/i.test(combinedLabel);
          if (isBakedGlass) {
            rawMat.depthWrite = false;
            rawMat.side = THREE.DoubleSide;
            rawMat.envMapIntensity = 1.6;
            if (rawMat.emissiveMap) {
              rawMat.emissiveIntensity = Math.max(rawMat.emissiveIntensity, 1.85);
            }
          } else {
            // Single-mesh Sketchfab FBX exports often tag opaque RGB PBR materials as BLEND
            rawMat.transparent = false;
            rawMat.opacity = 1.0;
            rawMat.depthWrite = true;
            rawMat.envMapIntensity = 1.35;
            if (rawMat.emissiveMap) {
              rawMat.emissiveIntensity = Math.max(rawMat.emissiveIntensity, 1.4);
            }
            bakedPbrBodyMats.add(rawMat);
          }
          rawMat.needsUpdate = true;
          nextMats.push(rawMat);
          continue;
        }

        if (isSkinBody) {
          const variantKey = getRawMatKey(rawMat, hasVertexColors);
          let phys = upgradedBodyMats.get(variantKey);
          if (!phys) {
            phys = upgradeToClearcoatBody(
              rawMat.clone() as THREE.MeshStandardMaterial,
              hasVertexColors,
            );
            upgradedBodyMats.set(variantKey, phys);
          }
          mat = phys;
          materials.add(phys);
        } else if (
          Boolean(rawMat.vertexColors) !== hasVertexColors &&
          (isMetalPrefix || isRubberPrefix || isSkinAccent || isSkinDetail)
        ) {
          // Keep vertexColors isolated per (material, hasVertexColors) variant so AO-baked
          // meshes never corrupt sibling meshes sharing the same base GLB material.
          const variantKey = getRawMatKey(rawMat, hasVertexColors);
          let variant = vertexColorVariantMats.get(variantKey);
          if (!variant) {
            variant = rawMat.clone();
            variant.vertexColors = hasVertexColors;
            variant.needsUpdate = true;
            vertexColorVariantMats.set(variantKey, variant);
          }
          mat = variant;
          materials.add(variant);
        }
        nextMats.push(mat);

        const isBoreCavity = BORE_PART_RE.test(combinedLabel) || mat.color.getHex() <= 0x0a0b0d;
        const skipMaps =
          isGlass ||
          isEmissive ||
          isBoreCavity ||
          isHonedEdge ||
          (mat.transparent && mat.opacity < 0.9) ||
          mat.emissiveIntensity > 0.35 ||
          SKIP_TEXTURE_RE.test(combinedLabel);

        if (isEmissiveTritium) {
          if (mat.emissive.getHex() === 0 && mat.color.getHex() !== 0) {
            mat.emissive.copy(mat.color);
          }
          mat.emissiveIntensity = 1.9;
          mat.toneMapped = false;
          mat.needsUpdate = true;
        } else if (isEmissiveLaser) {
          if (mat.emissive.getHex() === 0 && mat.color.getHex() !== 0) {
            mat.emissive.copy(mat.color);
          }
          mat.emissiveIntensity = 2.6;
          mat.toneMapped = false;
          mat.needsUpdate = true;
        } else if (isGlass) {
          mat.envMapIntensity = 1.75;
        } else if (isHonedEdge) {
          mat.color.setHex(0xe2e8ee);
          mat.roughness = 0.16;
          mat.metalness = 0.94;
          mat.envMapIntensity = 1.65;
          mat.needsUpdate = true;
        } else if (isBoreCavity) {
          mat.roughness = 0.98;
          mat.metalness = 0.02;
          mat.envMapIntensity = 0.05;
          mat.needsUpdate = true;
        } else if (SKIP_TEXTURE_RE.test(combinedLabel) && !isEmissive) {
          mat.roughness = Math.min(mat.roughness, 0.24);
          mat.envMapIntensity = 1.65;
        } else if (maps && !skipMaps && !enhancedMats.has(mat)) {
          enhancedMats.add(mat);
          const isRubber = isRubberPrefix || RUBBER_PART_RE.test(combinedLabel);
          const isMetal = !isRubber && (mat.metalness >= 0.45 || isMetalPrefix);
          if (isRubber) {
            // Keep rubber authentically matte (0.92) without roughnessMap lowering effective value.
            if (!mat.normalMap) {
              mat.normalMap = maps.polymerNormal;
              mat.normalScale.set(0.95, 0.95);
            }
            mat.roughness = 0.92;
            mat.metalness = 0.04;
            mat.envMapIntensity = 0.45;
          } else if (isMetal) {
            if (!mat.map) mat.map = maps.gunmetalAlbedo;
            if (!mat.normalMap) {
              mat.normalMap = maps.gunmetalNormal;
              mat.normalScale.set(1.2, 1.2);
            }
            if (!mat.roughnessMap) {
              mat.roughnessMap = maps.gunmetalRoughness;
              // gunmetal_roughness.png averages ~0.39, so 0.88 yields ~0.34 effective parkerized steel.
              mat.roughness = isSkinBody ? 0.85 : isSkinDetail || isSkinAccent ? 0.78 : 0.88;
            }
            mat.metalness = isSkinBody ? Math.max(mat.metalness, 0.48) : Math.max(mat.metalness, 0.86);
            mat.envMapIntensity = isSkinBody ? 1.5 : 1.45;
          } else {
            if (!mat.map) mat.map = maps.polymerAlbedo;
            if (!mat.normalMap) {
              mat.normalMap = maps.polymerNormal;
              mat.normalScale.set(1.2, 1.2);
            }
            if (!mat.roughnessMap) {
              mat.roughnessMap = maps.polymerRoughness;
              // polymer_roughness.png averages ~0.62, so 0.68 yields ~0.42 satin body shell.
              mat.roughness = isSkinBody ? 0.68 : 0.82;
            }
            if (isSkinBody) {
              mat.metalness = Math.max(mat.metalness, 0.14);
              mat.envMapIntensity = 1.5;
            } else {
              mat.envMapIntensity = 1.08;
            }
          }
          mat.needsUpdate = true;
        } else if (isSkinBody && !enhancedMats.has(mat)) {
          mat.roughness = 0.42;
          mat.envMapIntensity = 1.5;
          mat.needsUpdate = true;
        } else if (isMetalPrefix && !enhancedMats.has(mat) && !SKIP_TEXTURE_RE.test(combinedLabel)) {
          mat.roughness = 0.34;
          mat.metalness = Math.max(mat.metalness, 0.86);
          mat.envMapIntensity = 1.45;
          mat.needsUpdate = true;
        }

        if (isSkinBody && !isHonedEdge) {
          bodyMats.add(mat);
        } else if (isSkinAccent && !isHonedEdge) {
          accentMats.add(mat);
        } else if (isSkinDetail && !isHonedEdge) {
          detailMats.add(mat);
        } else if (!skipMaps && mat.metalness < 0.55) {
          fallbackCandidates.push({ mesh: obj, mat, volume: meshVolume(obj) });
        }
      }

      if (Array.isArray(obj.material)) {
        obj.material = nextMats;
      } else if (obj.material !== nextMats[0]) {
        obj.material = nextMats[0];
      }
    });

    // Graceful fallback if a third-party CC0 GLB without Skin* prefixes is loaded
    if (
      bodyMats.size === 0 &&
      bakedPbrBodyMats.size === 0 &&
      accentMats.size === 0 &&
      detailMats.size === 0
    ) {
      fallbackCandidates.sort((a, b) => b.volume - a.volume);
      const count = Math.min(4, Math.max(1, Math.ceil(fallbackCandidates.length * 0.4)));
      for (let i = 0; i < Math.min(count, fallbackCandidates.length); i++) {
        bodyMats.add(fallbackCandidates[i].mat);
      }
    }

    const magGroup = ensureGroup(root, 'MagGroup', ['Magazine']);
    const boltGroup = ensureGroup(root, 'BoltGroup', ['ChargingHandle']);
    const rawStock = findNamedObject(root, 'StockGroup');
    const stockGroup = rawStock ? ensureGroup(root, 'StockGroup') : undefined;
    const muzzlePoint = ensureMuzzlePoint(root);
    const laserPoint = findNamedWithFallback(root, 'LaserPoint', ['Socket_Light']) ?? undefined;
    const handLSocket = findNamedObject(root, 'Socket_HandL') ?? undefined;
    const handRSocket = findNamedObject(root, 'Socket_HandR') ?? undefined;
    const adsSocket = findNamedObject(root, 'Socket_ADS') ?? undefined;

    const applySkin = (skin: WeaponSkinSpec): void => {
      for (const m of bodyMats) m.color.setHex(skin.bodyHex);
      for (const m of accentMats) m.color.setHex(skin.accentHex);
      for (const m of detailMats) m.color.setHex(skin.detailHex);
      for (const m of bakedPbrBodyMats) {
        if (m.name === 'AWM_ArmyGreen' && skin.id === 'duz_standart') {
          m.color.setHex(0xffffff);
        } else if (skin.id === 'duz_standart') {
          m.color.setHex(0xffffff);
        } else if (skin.id === 'taktiki_qara') {
          m.color.setHex(0x464c54);
        } else if (skin.id === 'zeytun_taktiki') {
          m.color.setHex(0x849c72);
        } else if (skin.id === 'sehra_qumu') {
          m.color.setHex(0xe0bc82);
        } else if (skin.id === 'cehrayi_taktiki') {
          m.color.setHex(0xff72b2);
        } else {
          const target = new THREE.Color(skin.bodyHex);
          const hsl = { h: 0, s: 0, l: 0 };
          target.getHSL(hsl);
          m.color.setHSL(
            hsl.h,
            Math.min(1.0, hsl.s * 1.15),
            Math.max(0.58, Math.min(0.82, 0.45 + hsl.l * 0.55)),
          );
        }
      }
    };

    let assetDisposed = false;
    let assetRef: LoadedWeaponAsset | null = null;
    const dispose = (): void => {
      if (assetDisposed) return;
      assetDisposed = true;
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of ownedTextures) t.dispose();
      if (assetRef) {
        this.loadedAssets.delete(assetRef);
      }
    };

    if (this.disposed) {
      dispose();
      return null;
    }

    let setGrenadeVariant: ((variantId: GrenadeVariantId) => void) | undefined;
    if (id === 'qumbara') {
      const variantNodes = new Map<GrenadeVariantId, THREE.Object3D>();
      for (const vid of GRENADE_ORDER) {
        const node = findNamedObject(root, GRENADES[vid].nodeName);
        if (node) {
          variantNodes.set(vid, node);
        }
      }
      if (variantNodes.size > 0) {
        setGrenadeVariant = (variantId: GrenadeVariantId) => {
          const target = variantNodes.has(variantId) ? variantId : 'f1';
          for (const [vid, node] of variantNodes.entries()) {
            node.visible = vid === target;
          }
        };
        setGrenadeVariant('f1');
      }
    }

    const asset: LoadedWeaponAsset = {
      id,
      root,
      magGroup,
      boltGroup,
      stockGroup,
      muzzlePoint,
      laserPoint,
      handLSocket,
      handRSocket,
      adsSocket,
      applySkin,
      setGrenadeVariant,
      dispose,
    };
    assetRef = asset;
    this.loadedAssets.add(asset);
    return asset;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const asset of Array.from(this.loadedAssets)) {
      asset.dispose();
    }
    this.loadedAssets.clear();
    this.glbBufferCache.clear();
    if (this.loadedHands) {
      this.loadedHands.dispose();
      this.loadedHands = null;
    }
    if (this.maps) {
      this.maps.gunmetalAlbedo.dispose();
      this.maps.gunmetalNormal.dispose();
      this.maps.gunmetalRoughness.dispose();
      this.maps.polymerAlbedo.dispose();
      this.maps.polymerNormal.dispose();
      this.maps.polymerRoughness.dispose();
      this.maps = null;
    }
  }
}
