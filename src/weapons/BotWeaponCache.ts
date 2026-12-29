import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GRENADE_ORDER, GRENADES, type GrenadeVariantId } from '../config/grenades';
import type { WeaponId } from '../config/weapons';

const MODEL_BASE = './models';

const templateCache = new Map<WeaponId, Promise<THREE.Group | null>>();

const BOT_WEAPON_SCALES: Record<WeaponId, number> = {
  qargi: 0.88,
  leylek: 0.82,
  awm: 0.88,
  burulgan: 0.9,
  caxmaq: 1.05,
  qarmaq: 0.95,
  qumbara: 1.15,
};

function loadBotWeaponTemplate(id: WeaponId): Promise<THREE.Group | null> {
  const existing = templateCache.get(id);
  if (existing) return existing;

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }

  const loader = new GLTFLoader();
  const promise = new Promise<THREE.Group | null>((resolve) => {
    loader.load(
      `${MODEL_BASE}/${id}.glb`,
      (gltf) => {
        const wrapper = new THREE.Group();
        wrapper.name = `bot-weapon-template-${id}`;
        // Our GLBs face -Z muzzle; bots face +Z forward, so rotate 180° around Y.
        gltf.scene.rotation.y = Math.PI;
        gltf.scene.scale.setScalar(BOT_WEAPON_SCALES[id]);

        gltf.scene.traverse((obj) => {
          if (obj.name.toLowerCase().includes('handsgroup')) {
            obj.visible = false;
            return;
          }
          if (!(obj instanceof THREE.Mesh)) return;
          obj.castShadow = true;
          obj.receiveShadow = true;
          obj.frustumCulled = false;

          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial) {
              const isGlass = /glass|lens|reticle|sight/i.test(`${obj.name} ${m.name}`);
              if (!isGlass) {
                m.transparent = false;
                m.opacity = 1.0;
                m.depthWrite = true;
              }
              m.envMapIntensity = 1.05;
              m.needsUpdate = true;
            }
          }
        });

        wrapper.add(gltf.scene);
        resolve(wrapper);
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
 * Loads a cached 3D GLB weapon model once and returns a lightweight cloned
 * `THREE.Group` oriented `+Z` forward for bots to hold in 3rd-person view.
 */
export async function cloneBotWeapon(
  id: WeaponId,
  grenadeVariant: GrenadeVariantId = 'f1',
): Promise<THREE.Group | null> {
  const tpl = await loadBotWeaponTemplate(id);
  if (!tpl) return null;

  const clone = tpl.clone(true);
  clone.name = `bot-weapon-${id}`;
  if (id === 'qumbara') {
    for (const vid of GRENADE_ORDER) {
      const node = clone.getObjectByName(GRENADES[vid].nodeName);
      if (node) node.visible = vid === grenadeVariant;
    }
  }
  return clone;
}
