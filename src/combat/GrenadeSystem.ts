import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  GRENADE_ORDER,
  GRENADES,
  type GrenadeVariantId,
} from '../config/grenades';
import type { MapBlock, TeamId } from '../config/map';
import { PALETTE } from '../config/palette';
import { GRENADE_CONFIG } from '../config/weapons';
import { hasLineOfSight } from '../map/MapValidator';

interface ActiveGrenade {
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  fuse: number;
  ownerId: string;
  ownerName: string;
  ownerTeam: TeamId;
  variantId: GrenadeVariantId;
}

interface EffectPuff {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  velocity: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  startOpacity: number;
  flicker?: boolean;
}

export interface GrenadeExplosionEvent {
  position: THREE.Vector3;
  ownerId: string;
  ownerName: string;
  ownerTeam: TeamId;
  radius: number;
  maxDamage: number;
  variantId: GrenadeVariantId;
}

/**
 * Simulates thrown grenades (Qumbara) with real 3D GLB projectile models for all
 * 5 tactical variants (F1, RGD-5, M84 Flash, M18 Smoke, M14 Thermite), parabolic
 * motion, wall/floor bounces, 2.2 s fuse, variant-specific VFX, and line-of-sight
 * occluded radial damage.
 */
export class GrenadeSystem {
  private readonly active: ActiveGrenade[] = [];
  private readonly puffs: EffectPuff[] = [];
  private readonly group = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly variantTemplates = new Map<GrenadeVariantId, THREE.Object3D>();
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private readonly ownedTexs: THREE.Texture[] = [];
  private reduceFlash = false;
  private disposed = false;

  private readonly bodyGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.16, 8);
  private readonly bandGeo = new THREE.CylinderGeometry(0.086, 0.086, 0.04, 8);
  private readonly blastGeo = new THREE.SphereGeometry(1, 14, 10);
  private readonly bodyMat = new THREE.MeshStandardMaterial({
    color: PALETTE.rust,
    roughness: 0.55,
    metalness: 0.45,
    flatShading: true,
  });
  private readonly bandMat = new THREE.MeshStandardMaterial({
    color: PALETTE.signalYellow,
    emissive: 0x6b4b06,
    emissiveIntensity: 0.5,
    roughness: 0.4,
    metalness: 0.25,
    flatShading: true,
  });

  private readonly stepVec = new THREE.Vector3();
  private readonly stepDir = new THREE.Vector3();
  private readonly hitNormal = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private readonly onBounce?: (worldPos: THREE.Vector3) => void,
  ) {
    this.group.name = 'grenades-layer';
    scene.add(this.group);

    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      this.loadProjectileModels();
    }
  }

  public setReduceFlash(reduce: boolean): void {
    this.reduceFlash = reduce;
  }

  private loadProjectileModels(): void {
    const loader = new GLTFLoader();
    loader.load(
      './models/qumbara.glb',
      (gltf) => {
        if (this.disposed) {
          gltf.scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry.dispose();
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const m of mats) m.dispose();
            }
          });
          return;
        }
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            this.ownedGeos.push(obj.geometry);
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              this.ownedMats.push(m);
              if (m instanceof THREE.MeshStandardMaterial) {
                for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) {
                  if (t) this.ownedTexs.push(t);
                }
              }
            }
          }
        });
        for (const vid of GRENADE_ORDER) {
          const found = gltf.scene.getObjectByName(GRENADES[vid].nodeName);
          if (found) {
            this.variantTemplates.set(vid, found);
          }
        }
      },
      undefined,
      () => {
        // Keep procedural fallback grenade projectile if GLB is unavailable
      },
    );
  }

  public throwGrenade(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    ownerId: string,
    ownerName: string,
    ownerTeam: TeamId,
    variantId: GrenadeVariantId = 'f1',
  ): void {
    const mesh = new THREE.Group();
    const tpl = this.variantTemplates.get(variantId);
    if (tpl) {
      const clone = tpl.clone(true);
      clone.position.set(0, 0, 0);
      clone.scale.setScalar(1.35);
      mesh.add(clone);
    } else {
      const body = new THREE.Mesh(this.bodyGeo, this.bodyMat);
      const band = new THREE.Mesh(this.bandGeo, this.bandMat);
      mesh.add(body, band);
    }
    mesh.position.copy(origin);
    this.group.add(mesh);

    const velocity = direction
      .clone()
      .normalize()
      .multiplyScalar(GRENADE_CONFIG.throwSpeed);
    velocity.y += GRENADE_CONFIG.upwardBoost;

    this.active.push({
      mesh,
      position: origin.clone(),
      velocity,
      fuse: GRENADE_CONFIG.fuseTime,
      ownerId,
      ownerName,
      ownerTeam,
      variantId,
    });
  }

  public update(
    dt: number,
    wallMeshes: THREE.Mesh[],
  ): GrenadeExplosionEvent[] {
    const explosions: GrenadeExplosionEvent[] = [];

    for (let i = this.active.length - 1; i >= 0; i--) {
      const g = this.active[i];
      g.fuse -= dt;

      g.velocity.y -= GRENADE_CONFIG.gravity * dt;
      this.stepVec.copy(g.velocity).multiplyScalar(dt);
      const stepLen = this.stepVec.length();

      if (stepLen > 0.0001) {
        this.stepDir.copy(this.stepVec).divideScalar(stepLen);
        this.raycaster.set(g.position, this.stepDir);
        this.raycaster.near = 0;
        this.raycaster.far = stepLen + GRENADE_CONFIG.projectileRadius;

        const hits = this.raycaster.intersectObjects(wallMeshes as THREE.Object3D[], false);
        if (hits.length > 0) {
          const hit = hits[0];
          if (hit.face) {
            this.hitNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize();
          } else {
            this.hitNormal.set(0, 1, 0);
          }

          g.position
            .copy(hit.point)
            .addScaledVector(this.hitNormal, GRENADE_CONFIG.projectileRadius + 0.01);

          const vn = g.velocity.dot(this.hitNormal);
          if (vn < 0) {
            if (Math.abs(vn) > 1.8) {
              this.onBounce?.(g.position.clone());
            }
            g.velocity.addScaledVector(
              this.hitNormal,
              -(1 + GRENADE_CONFIG.bounceRestitution) * vn,
            );
            g.velocity.multiplyScalar(
              Math.abs(this.hitNormal.y) > 0.7 ? GRENADE_CONFIG.friction : 0.85,
            );
          }
        } else {
          g.position.add(this.stepVec);
        }
      }

      if (g.position.y < GRENADE_CONFIG.projectileRadius) {
        g.position.y = GRENADE_CONFIG.projectileRadius;
        if (g.velocity.y < 0) {
          g.velocity.y = -g.velocity.y * GRENADE_CONFIG.bounceRestitution;
          g.velocity.x *= GRENADE_CONFIG.friction;
          g.velocity.z *= GRENADE_CONFIG.friction;
        }
      }

      g.mesh.position.copy(g.position);
      g.mesh.rotation.x += dt * 9;
      g.mesh.rotation.z += dt * 6;

      if (g.fuse <= 0) {
        this.group.remove(g.mesh);
        this.spawnVariantDetonationVfx(g.position, g.variantId);
        explosions.push({
          position: g.position.clone(),
          ownerId: g.ownerId,
          ownerName: g.ownerName,
          ownerTeam: g.ownerTeam,
          radius: GRENADE_CONFIG.radius,
          maxDamage: GRENADE_CONFIG.maxDamage,
          variantId: g.variantId,
        });
        this.active.splice(i, 1);
      }
    }

    // Update blast, flash, smoke, and thermite visual puffs
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const b = this.puffs[i];
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.group.remove(b.mesh);
        b.material.dispose();
        this.puffs.splice(i, 1);
        continue;
      }
      const t = b.age / b.maxAge;
      const easeOut = 1 - Math.pow(1 - t, 2);
      const scale = THREE.MathUtils.lerp(b.startScale, b.endScale, easeOut);
      b.mesh.scale.setScalar(scale);
      b.mesh.position.addScaledVector(b.velocity, dt);
      b.velocity.multiplyScalar(Math.exp(-0.85 * dt));
      const flickerMod = b.flicker ? 0.78 + Math.sin(b.age * 28 + i * 1.7) * 0.22 : 1.0;
      const fade = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
      b.material.opacity = Math.max(0, b.startOpacity * fade * flickerMod);
    }

    return explosions;
  }

  public computeDamageAt(
    blastPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    blocks: readonly MapBlock[],
  ): number {
    const dist = blastPos.distanceTo(targetPos);
    if (dist > GRENADE_CONFIG.radius) return 0;

    const from: [number, number, number] = [blastPos.x, blastPos.y + 0.2, blastPos.z];
    const to: [number, number, number] = [targetPos.x, targetPos.y + 1.0, targetPos.z];
    if (!hasLineOfSight(from, to, blocks)) return 0;

    const falloff = 1 - dist / GRENADE_CONFIG.radius;
    return Math.round(GRENADE_CONFIG.maxDamage * Math.max(0.15, falloff));
  }

  public clearAll(): void {
    for (const g of this.active) {
      this.group.remove(g.mesh);
    }
    this.active.length = 0;
    for (const b of this.puffs) {
      this.group.remove(b.mesh);
      b.material.dispose();
    }
    this.puffs.length = 0;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearAll();
    this.group.parent?.remove(this.group);
    this.bodyGeo.dispose();
    this.bandGeo.dispose();
    this.blastGeo.dispose();
    this.bodyMat.dispose();
    this.bandMat.dispose();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    for (const t of this.ownedTexs) t.dispose();
    this.ownedGeos.length = 0;
    this.ownedMats.length = 0;
    this.ownedTexs.length = 0;
    this.variantTemplates.clear();
  }

  private addPuff(
    position: THREE.Vector3,
    colorHex: number,
    startScale: number,
    endScale: number,
    startOpacity: number,
    maxAge: number,
    velocity: THREE.Vector3,
    additive = false,
    flicker = false,
  ): void {
    const material = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: startOpacity,
      depthWrite: false,
      ...(additive ? { blending: THREE.AdditiveBlending } : {}),
    });
    const mesh = new THREE.Mesh(this.blastGeo, material);
    mesh.position.copy(position);
    mesh.scale.setScalar(startScale);
    this.group.add(mesh);
    this.puffs.push({
      mesh,
      material,
      velocity,
      age: 0,
      maxAge,
      startScale,
      endScale,
      startOpacity,
      flicker,
    });
  }

  private spawnVariantDetonationVfx(position: THREE.Vector3, variantId: GrenadeVariantId): void {
    const effect = GRENADES[variantId].effect;

    if (effect === 'flash') {
      const flashAlpha = this.reduceFlash ? 0.35 : 0.88;
      this.addPuff(
        position,
        0xeaf8ff,
        0.5,
        this.reduceFlash ? 3.2 : 5.6,
        flashAlpha,
        0.48,
        new THREE.Vector3(0, 0.25, 0),
        true,
      );
      this.addPuff(
        position,
        0x80e6ff,
        0.35,
        3.8,
        flashAlpha * 0.6,
        0.62,
        new THREE.Vector3(0, 0.1, 0),
        true,
      );
      return;
    }

    if (effect === 'smoke') {
      // Lingering multi-puff tactical M18 smoke cloud (~6 seconds)
      for (let i = 0; i < 9; i++) {
        const angle = (i / 9) * Math.PI * 2;
        const rad = 0.25 + (i % 3) * 0.55;
        const origin = new THREE.Vector3(
          position.x + Math.cos(angle) * rad * 0.6,
          position.y + 0.18 + (i % 3) * 0.18,
          position.z + Math.sin(angle) * rad * 0.6,
        );
        const shade = i % 2 === 0 ? 0xcfd6d2 : 0xb2bcb6;
        this.addPuff(
          origin,
          shade,
          0.55,
          2.2 + (i % 3) * 0.45,
          0.58,
          5.2 + (i % 3) * 0.55,
          new THREE.Vector3(Math.cos(angle) * 0.65, 0.38 + (i % 2) * 0.2, Math.sin(angle) * 0.65),
        );
      }
      return;
    }

    if (effect === 'thermite') {
      // Intense M14 thermite burning core + flickering incendiary embers (~5 seconds)
      this.addPuff(
        position,
        0xfff2c2,
        0.45,
        1.8,
        this.reduceFlash ? 0.5 : 0.9,
        1.8,
        new THREE.Vector3(0, 0.18, 0),
        true,
        true,
      );
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        const origin = new THREE.Vector3(
          position.x + Math.cos(angle) * 0.55,
          position.y + 0.08,
          position.z + Math.sin(angle) * 0.55,
        );
        this.addPuff(
          origin,
          i % 2 === 0 ? 0xff6b21 : 0xffaa2e,
          0.45,
          1.35 + (i % 2) * 0.4,
          0.74,
          4.4 + (i % 3) * 0.35,
          new THREE.Vector3(Math.cos(angle) * 0.32, 0.45 + (i % 2) * 0.15, Math.sin(angle) * 0.32),
          true,
          true,
        );
      }
      return;
    }

    // Default frag explosion (F1 / RGD-5)
    this.addPuff(
      position,
      PALETTE.signalYellow,
      0.5,
      GRENADE_CONFIG.radius * 0.95,
      0.78,
      GRENADE_CONFIG.blastVisualDuration,
      new THREE.Vector3(0, 0, 0),
    );
  }
}
