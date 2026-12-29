import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CHARACTERS, type CharacterId } from '../config/characters';

export interface ClonedCharacterInstance {
  root: THREE.Group;
  materials: THREE.MeshStandardMaterial[];
  nativeBeret: THREE.Object3D | null;
  dispose: () => void;
}

const templateCache = new Map<CharacterId, Promise<THREE.Group | null>>();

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

  // Orient +X forward -> +Z forward and scale to 1.723 m hero height
  scene.rotation.y = -Math.PI / 2;
  scene.scale.setScalar(1.04);

  scene.traverse((obj) => {
    if (obj.name === 'noname_0_8' || obj.name === 'noname_0_12') {
      // Hide external logo patch & beret badge so only original DƏMİR SAHİL emblems render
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

function loadTemplate(id: CharacterId): Promise<THREE.Group | null> {
  const existing = templateCache.get(id);
  if (existing) return existing;

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }

  const spec = CHARACTERS[id];
  const loader = new GLTFLoader();

  const promise = new Promise<THREE.Group | null>((resolve) => {
    loader.load(
      spec.modelUrl,
      (gltf) => {
        if (id === 'ayla') {
          resolve(normalizeAylaTemplate(gltf.scene));
        } else if (id === 'tural') {
          resolve(normalizeTuralTemplate(gltf.scene));
        } else {
          resolve(normalizeNergizTemplate(gltf.scene));
        }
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

/**
 * Loads a cached operator GLB once per characterId and returns a cloned scene graph
 * with independently cloned PBR materials (sharing GPU geometry & textures).
 * Calling `dispose()` frees only the instance's cloned materials.
 */
export async function loadCharacterInstance(
  id: CharacterId,
): Promise<ClonedCharacterInstance | null> {
  const template = await loadTemplate(id);
  if (!template) return null;

  const root = template.clone(true);
  root.name = `char-instance-${id}`;
  const materials: THREE.MeshStandardMaterial[] = [];
  let nativeBeret: THREE.Object3D | null = null;

  root.traverse((obj) => {
    if (obj.userData.isNativeBeret) {
      nativeBeret = obj;
    }
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;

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
    dispose: () => {
      for (const m of materials) {
        m.dispose();
      }
      materials.length = 0;
    },
  };
}
