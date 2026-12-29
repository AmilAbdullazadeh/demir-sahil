import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VFX_POOL_CONFIG } from '../config/effects';
import { PALETTE, SURFACE_COLORS, type SurfaceType } from '../config/palette';
import { ObjectPool, type PoolItem } from '../core/ObjectPool';
import { CombatVfxEngine } from '../vfx/CombatVfxEngine';
import { createSmokePuffTexture } from './WeaponTextures';

interface TracerItem extends PoolItem {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  baseRadius: number;
  baseOpacity: number;
}

interface ImpactParticleItem extends PoolItem {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  velocity: THREE.Vector3;
  age: number;
  maxAge: number;
  gravityScale: number;
  baseOpacity: number;
}

interface DecalItem extends PoolItem {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  baseOpacity: number;
}

interface ShellItem extends PoolItem {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
  maxAge: number;
  bounced: boolean;
}

interface SmokeItem extends PoolItem {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  velocity: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  baseOpacity: number;
}

interface DustRingItem extends PoolItem {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  baseOpacity: number;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);

// Surface tints preserve the dark central bore while coloring the bright impact rim
const DECAL_COLORS: Record<SurfaceType, number> = {
  salt: 0xe6dfd0,
  metal: 0xc8d2da,
  concrete: 0xd4cfc5,
  wood: 0xc49f78,
};

const TRACER_COLORS = {
  sniper: 0xfff6cf,
  rifle: 0xffc95c,
  smg: 0xfff0a8,
} as const;

const VISOR_SHARD_COLORS = [0xff3848, 0xffd24d, 0xfff2c2] as const;

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates a crisp 128x128 procedural bullet-hole crater CanvasTexture with:
 * - pitch-black jagged central bore hole
 * - scorched charcoal crater halo fading outward
 * - 5-7 sharp radial micro-cracks
 * - faint bright mineral/metal impact rim around the lip
 * Safe under Node/headless environments where `document` is undefined.
 */
export function createBulletHoleTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const size = 128;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const rand = seededRand(6173);
  ctx.clearRect(0, 0, size, size);

  // 1. Scorched charcoal crater halo fading smoothly to transparent outer alpha
  const halo = ctx.createRadialGradient(cx, cy, 8, cx, cy, 58);
  halo.addColorStop(0.0, 'rgba(10, 10, 12, 0.94)');
  halo.addColorStop(0.28, 'rgba(22, 20, 19, 0.80)');
  halo.addColorStop(0.54, 'rgba(42, 38, 34, 0.44)');
  halo.addColorStop(0.78, 'rgba(58, 52, 46, 0.14)');
  halo.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 58, 0, Math.PI * 2);
  ctx.fill();

  // 2. Subtle outer spall grit speckles for crisp surface breakup
  for (let i = 0; i < 28; i++) {
    const a = rand() * Math.PI * 2;
    const d = 19 + rand() * 31;
    const r = 0.9 + rand() * 2.1;
    const bright = rand() > 0.72;
    ctx.fillStyle = bright
      ? `rgba(215, 210, 198, ${0.22 + rand() * 0.25})`
      : `rgba(18, 17, 16, ${0.35 + rand() * 0.35})`;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Sharp radial micro-cracks (6 distinct fractures with faint rim highlight)
  const crackCount = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < crackCount; i++) {
    let angle = (i / crackCount) * Math.PI * 2 + (rand() - 0.5) * 0.48;
    const totalLen = 28 + rand() * 28;
    const segs = 4;
    const segLen = totalLen / segs;
    let x = cx + Math.cos(angle) * 10;
    let y = cy + Math.sin(angle) * 10;

    // Slight bright mineral edge offset beside each dark crack
    ctx.strokeStyle = 'rgba(220, 216, 206, 0.34)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x + 0.8, y + 0.8);
    let hx = x;
    let hy = y;
    const crackPts: number[] = [];
    for (let s = 0; s < segs; s++) {
      angle += (rand() - 0.5) * 0.45;
      hx += Math.cos(angle) * segLen;
      hy += Math.sin(angle) * segLen;
      crackPts.push(hx, hy);
      ctx.lineTo(hx + 0.8, hy + 0.8);
    }
    ctx.stroke();

    // Primary sharp dark fracture line
    ctx.strokeStyle = 'rgba(8, 8, 10, 0.92)';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < segs; s++) {
      const px = crackPts[s * 2];
      const py = crackPts[s * 2 + 1];
      ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Occasional fine secondary fork
    if (i % 2 === 0) {
      const fx = crackPts[2];
      const fy = crackPts[3];
      const forkAngle = angle + (rand() > 0.5 ? 0.65 : -0.65);
      const forkLen = 9 + rand() * 9;
      ctx.strokeStyle = 'rgba(12, 12, 14, 0.72)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + Math.cos(forkAngle) * forkLen, fy + Math.sin(forkAngle) * forkLen);
      ctx.stroke();
    }
  }

  // 4. Faint bright mineral/metal impact rim around the crater lip
  const rimVerts = 16;
  const rimRadii: number[] = [];
  for (let i = 0; i < rimVerts; i++) {
    rimRadii.push(15.5 + (rand() - 0.4) * 5.2);
  }
  ctx.strokeStyle = 'rgba(236, 232, 222, 0.78)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  for (let i = 0; i < rimVerts; i++) {
    const a = (i / rimVerts) * Math.PI * 2;
    const px = cx + Math.cos(a) * rimRadii[i];
    const py = cy + Math.sin(a) * rimRadii[i];
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();

  // Soft charred inner bevel separating rim from deep bore
  ctx.strokeStyle = 'rgba(28, 26, 24, 0.85)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let i = 0; i < rimVerts; i++) {
    const a = (i / rimVerts) * Math.PI * 2;
    const r = Math.max(8, rimRadii[i] - 2.6);
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.stroke();

  // 5. Pitch-black jagged central bore hole
  const boreVerts = 14;
  ctx.fillStyle = '#040405';
  ctx.beginPath();
  for (let i = 0; i < boreVerts; i++) {
    const a = (i / boreVerts) * Math.PI * 2;
    const r = 10.5 + (rand() - 0.45) * 6.2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pooled VFX system: high-visibility glowing bullet tracers (with Leylek vapor wake),
 * punchy surface impacts, crisp procedural bullet-hole crater decals, crystalline
 * crimson-gold visor energy shatter, ejecting brass shell casings, muzzle smoke puffs,
 * and Leylek dust shockwave rings.
 */
export class TracerPool {
  private readonly tracers: ObjectPool<TracerItem>;
  private readonly particles: ObjectPool<ImpactParticleItem>;
  private readonly decals: ObjectPool<DecalItem>;
  private readonly shells: ObjectPool<ShellItem>;
  private readonly smokes: ObjectPool<SmokeItem>;
  private readonly dustRings: ObjectPool<DustRingItem>;
  private readonly group = new THREE.Group();

  private readonly tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 6);
  private readonly particleGeo = new THREE.BoxGeometry(0.055, 0.055, 0.055);
  private readonly decalGeo = new THREE.PlaneGeometry(0.16, 0.16);
  private readonly shellGeo = new THREE.CylinderGeometry(0.0115, 0.0115, 0.046, 7);
  private readonly shellMat = new THREE.MeshStandardMaterial({
    color: 0xdcb45c,
    roughness: 0.24,
    metalness: 0.92,
    emissive: 0x2a1f08,
    emissiveIntensity: 0.35,
  });
  private readonly smokeTex = createSmokePuffTexture();
  private readonly bulletHoleTex = createBulletHoleTexture();
  private readonly dustRingGeo = new THREE.RingGeometry(0.14, 0.28, 16);
  private readonly shellMeshes: THREE.Mesh[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly vfxEngine: CombatVfxEngine;

  private reduceFlash = false;

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpSmokeVel = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.group.name = 'pooled-vfx';
    scene.add(this.group);
    this.vfxEngine = new CombatVfxEngine(scene);

    this.tracers = new ObjectPool<TracerItem>(
      VFX_POOL_CONFIG.tracers,
      () => {
        const material = new THREE.MeshBasicMaterial({
          color: TRACER_COLORS.rifle,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        this.ownedMaterials.push(material);
        const mesh = new THREE.Mesh(this.tracerGeo, material);
        mesh.visible = false;
        this.group.add(mesh);
        return {
          active: false,
          mesh,
          material,
          age: 0,
          maxAge: 0.14,
          baseRadius: 0.02,
          baseOpacity: 0.96,
        };
      },
      (item) => {
        item.mesh.visible = false;
      },
    );

    this.particles = new ObjectPool<ImpactParticleItem>(
      VFX_POOL_CONFIG.particles,
      () => {
        const material = new THREE.MeshBasicMaterial({
          color: PALETTE.saltWhite,
          transparent: true,
          opacity: 0.95,
        });
        this.ownedMaterials.push(material);
        const mesh = new THREE.Mesh(this.particleGeo, material);
        mesh.visible = false;
        this.group.add(mesh);
        return {
          active: false,
          mesh,
          material,
          velocity: new THREE.Vector3(),
          age: 0,
          maxAge: 0.4,
          gravityScale: 1,
          baseOpacity: 0.95,
        };
      },
      (item) => {
        item.mesh.visible = false;
      },
    );

    this.decals = new ObjectPool<DecalItem>(
      VFX_POOL_CONFIG.decals,
      () => {
        const material = new THREE.MeshBasicMaterial({
          color: 0xd4cfc5,
          map: this.bulletHoleTex,
          transparent: true,
          opacity: 0.94,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        });
        this.ownedMaterials.push(material);
        const mesh = new THREE.Mesh(this.decalGeo, material);
        mesh.visible = false;
        mesh.renderOrder = 1;
        this.group.add(mesh);
        return {
          active: false,
          mesh,
          material,
          age: 0,
          maxAge: 18,
          baseOpacity: 0.94,
        };
      },
      (item) => {
        item.mesh.visible = false;
      },
    );

    this.shells = new ObjectPool<ShellItem>(
      VFX_POOL_CONFIG.shells,
      () => {
        const mesh = new THREE.Mesh(this.shellGeo, this.shellMat);
        mesh.visible = false;
        this.group.add(mesh);
        this.shellMeshes.push(mesh);
        return {
          active: false,
          mesh,
          velocity: new THREE.Vector3(),
          spin: new THREE.Vector3(),
          age: 0,
          maxAge: 1.4,
          bounced: false,
        };
      },
      (item) => {
        item.mesh.visible = false;
      },
    );

    // Upgrade shell casings asynchronously to real 3D PBR brass meshes from shell_casing.glb
    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      const loader = new GLTFLoader();
      loader.load(
        './models/shell_casing.glb',
        (gltf) => {
          const s545 = gltf.scene.getObjectByName('Shell_545');
          if (s545 instanceof THREE.Mesh && s545.geometry) {
            const g545 = s545.geometry;
            const m545 = s545.material instanceof THREE.Material ? s545.material : this.shellMat;
            this.ownedGeometries.push(g545);
            if (m545 !== this.shellMat) this.ownedMaterials.push(m545);
            for (const mesh of this.shellMeshes) {
              mesh.geometry = g545;
              mesh.material = m545;
              mesh.scale.setScalar(1.0);
            }
          }
        },
        undefined,
        () => {
          // Keep procedural cylinder fallback silently if GLB unavailable
        },
      );
    }

    this.smokes = new ObjectPool<SmokeItem>(
      VFX_POOL_CONFIG.smoke,
      () => {
        const material = new THREE.SpriteMaterial({
          map: this.smokeTex,
          color: 0xe6e0d4,
          transparent: true,
          opacity: 0.44,
          depthWrite: false,
        });
        this.ownedMaterials.push(material);
        const sprite = new THREE.Sprite(material);
        sprite.visible = false;
        this.group.add(sprite);
        return {
          active: false,
          sprite,
          material,
          velocity: new THREE.Vector3(),
          age: 0,
          maxAge: 0.65,
          startScale: 0.22,
          endScale: 1.1,
          baseOpacity: 0.44,
        };
      },
      (item) => {
        item.sprite.visible = false;
      },
    );

    this.dustRings = new ObjectPool<DustRingItem>(
      VFX_POOL_CONFIG.dustRings,
      () => {
        const material = new THREE.MeshBasicMaterial({
          color: PALETTE.saltWhite,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        this.ownedMaterials.push(material);
        const mesh = new THREE.Mesh(this.dustRingGeo, material);
        mesh.visible = false;
        this.group.add(mesh);
        return {
          active: false,
          mesh,
          material,
          age: 0,
          maxAge: 0.52,
          baseOpacity: 0.55,
        };
      },
      (item) => {
        item.mesh.visible = false;
      },
    );
  }

  public setReduceFlash(reduce: boolean): void {
    this.reduceFlash = reduce;
    this.vfxEngine.setReduceFlash(reduce);
  }

  public spawnExplosionVfx(position: THREE.Vector3): void {
    this.vfxEngine.spawnExplosion(position);
  }

  public spawnTracer(
    start: THREE.Vector3,
    end: THREE.Vector3,
    isSniper: boolean,
    duration: number,
    isSmg = false,
  ): void {
    const item = this.tracers.acquire();
    this.tmpDir.subVectors(end, start);
    const lenSq = this.tmpDir.lengthSq();
    const length = Math.max(0.25, Math.sqrt(lenSq));
    this.tmpMid.addVectors(start, end).multiplyScalar(0.5);
    if (lenSq > 1e-6) {
      this.tmpDir.normalize();
    } else {
      this.tmpDir.copy(UP_AXIS);
    }

    item.mesh.position.copy(this.tmpMid);
    this.tmpQuat.setFromUnitVectors(UP_AXIS, this.tmpDir);
    item.mesh.quaternion.copy(this.tmpQuat);

    // High-visibility glowing tracer dimensions and HDR colors
    const baseRadius = isSniper ? 0.028 : isSmg ? 0.016 : 0.021;
    const radius = this.reduceFlash ? baseRadius * 0.72 : baseRadius;
    const hexColor = isSniper
      ? TRACER_COLORS.sniper
      : isSmg
        ? TRACER_COLORS.smg
        : TRACER_COLORS.rifle;
    const hdrGain = this.reduceFlash ? 0.92 : isSniper ? 2.45 : isSmg ? 2.15 : 2.25;

    item.baseRadius = radius;
    item.mesh.scale.set(radius, length, radius);
    item.material.color.setHex(hexColor).multiplyScalar(hdrGain);
    item.baseOpacity = (isSniper ? 0.94 : 0.96) * (this.reduceFlash ? 0.52 : 1.0);
    item.material.opacity = item.baseOpacity;
    item.age = 0;
    item.maxAge = isSniper
      ? Math.max(duration, 0.65)
      : isSmg
        ? Math.max(duration, 0.11)
        : Math.max(duration, 0.14);
    item.mesh.visible = true;

    if (isSniper) {
      this.vfxEngine.spawnSniperVaporTrail(start, end);
    }
  }

  public spawnShellCasing(
    origin: THREE.Vector3,
    rightDir: THREE.Vector3,
    upDir: THREE.Vector3,
    isSniper: boolean,
    isSmg = false,
  ): void {
    const s = this.shells.acquire();
    s.mesh.position.copy(origin);
    s.mesh.scale.setScalar(isSniper ? 1.75 : isSmg ? 0.92 : 1.15);
    s.velocity
      .copy(rightDir)
      .multiplyScalar((isSmg ? 2.85 : 2.35) + Math.random() * 1.25)
      .addScaledVector(upDir, (isSmg ? 1.38 : 1.6) + Math.random() * 0.9);
    const spinScale = isSmg ? 28 : 22;
    s.spin.set(
      (Math.random() - 0.5) * spinScale,
      (Math.random() - 0.5) * spinScale,
      (Math.random() - 0.5) * spinScale,
    );
    s.age = 0;
    s.maxAge = isSniper ? 1.65 : isSmg ? 0.95 : 1.15;
    s.bounced = false;
    s.mesh.visible = true;
  }

  public spawnMuzzleSmoke(
    origin: THREE.Vector3,
    forwardDir: THREE.Vector3,
    isSniper: boolean,
  ): void {
    const count = isSniper ? 3 : 1;
    for (let i = 0; i < count; i++) {
      const m = this.smokes.acquire();
      m.sprite.position.copy(origin).addScaledVector(forwardDir, 0.08 * i);
      m.material.color.setHex(0xe6e0d4);
      m.startScale = isSniper ? 0.34 : 0.2;
      m.endScale = isSniper ? 1.42 : 0.92;
      m.sprite.scale.set(m.startScale, m.startScale, 1);
      m.material.rotation = Math.random() * Math.PI * 2;
      this.tmpSmokeVel.set(
        (Math.random() - 0.5) * 0.32,
        0.58 + Math.random() * 0.46,
        (Math.random() - 0.5) * 0.32,
      );
      m.velocity
        .copy(forwardDir)
        .multiplyScalar(0.5 + Math.random() * 0.45)
        .add(this.tmpSmokeVel);
      m.baseOpacity = isSniper ? 0.54 : 0.36;
      m.material.opacity = m.baseOpacity;
      m.age = 0;
      m.maxAge = isSniper ? 0.85 : 0.48;
      m.sprite.visible = true;
    }

    if (!isSniper) {
      this.vfxEngine.spawnMuzzleBlastCone(origin, forwardDir, false);
    }
  }

  public spawnSniperDustWave(origin: THREE.Vector3, forwardDir: THREE.Vector3): void {
    // Spawn 2 concentric shockwave rings: outer dust wave + faster inner muzzle-brake pressure ring
    for (let i = 0; i < 2; i++) {
      const ring = this.dustRings.acquire();
      ring.mesh.position.copy(origin).addScaledVector(forwardDir, i === 0 ? 0.32 : 0.58);
      ring.mesh.lookAt(
        origin.x + forwardDir.x * 2,
        origin.y + forwardDir.y * 2,
        origin.z + forwardDir.z * 2,
      );
      ring.mesh.scale.setScalar(i === 0 ? 0.48 : 0.32);
      ring.baseOpacity = (i === 0 ? 0.56 : 0.72) * (this.reduceFlash ? 0.45 : 1);
      ring.material.opacity = ring.baseOpacity;
      ring.age = 0;
      ring.maxAge = i === 0 ? 0.56 : 0.34;
      ring.mesh.visible = true;
    }
    this.vfxEngine.spawnMuzzleBlastCone(origin, forwardDir, true);
  }

  public spawnBodyImpactBurst(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    isHeadshot: boolean,
  ): void {
    this.vfxEngine.spawnBodyImpactBurst(point, normal, isHeadshot);
  }

  public spawnSurfaceImpact(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    surface: SurfaceType,
    addDecal: boolean,
  ): void {
    const color = SURFACE_COLORS[surface];
    const count = surface === 'salt' ? 8 : surface === 'wood' ? 7 : surface === 'metal' ? 7 : 6;
    for (let i = 0; i < count; i++) {
      const p = this.particles.acquire();
      p.mesh.position.copy(point).addScaledVector(normal, 0.04);

      if (surface === 'metal') {
        // Brighter hot gold-white metal ricochet spark chunks
        p.material.color
          .setHex(i % 2 === 0 ? 0xfff2b0 : 0xffaa38)
          .multiplyScalar(this.reduceFlash ? 0.9 : 1.65);
        p.baseOpacity = this.reduceFlash ? 0.58 : 0.98;
        p.mesh.scale.set(0.38, 1.35, 0.38);
      } else if (surface === 'wood') {
        // Crisp elongated wood splinters
        p.material.color.setHex(i % 2 === 0 ? 0xc89a64 : 0x7d542d);
        p.baseOpacity = 0.96;
        p.mesh.scale.set(0.35, 1.55, 0.35);
      } else if (surface === 'salt') {
        // Larger powdery salt burst chips
        p.material.color.setHex(i % 3 === 0 ? 0xffffff : color);
        p.baseOpacity = 0.95;
        p.mesh.scale.setScalar(1.35 + (i % 2) * 0.4);
      } else {
        // Concrete chips
        p.material.color.setHex(i % 2 === 0 ? 0xd2cdc3 : color);
        p.baseOpacity = 0.94;
        p.mesh.scale.setScalar(0.9 + (i % 2) * 0.28);
      }

      p.material.opacity = p.baseOpacity;
      const spread = surface === 'metal' ? 1.65 : 1.35;
      p.velocity
        .set(
          normal.x + (Math.random() - 0.5) * spread,
          normal.y + Math.random() * 1.15 + 0.22,
          normal.z + (Math.random() - 0.5) * spread,
        )
        .normalize()
        .multiplyScalar(
          surface === 'metal'
            ? 3.8 + Math.random() * 4.2
            : surface === 'wood'
              ? 3.0 + Math.random() * 3.4
              : 2.6 + Math.random() * 3.2,
        );
      p.gravityScale = surface === 'salt' ? 0.42 : 1.05;
      p.age = 0;
      p.maxAge = surface === 'salt' ? 0.52 : surface === 'wood' ? 0.42 : 0.36;
      p.mesh.visible = true;
    }

    // Airborne dust puffs for salt, concrete, and wood impacts (zero allocs via pooled sprites)
    if (surface !== 'metal') {
      const puffCount = surface === 'salt' ? 2 : 1;
      for (let i = 0; i < puffCount; i++) {
        const m = this.smokes.acquire();
        m.sprite.position.copy(point).addScaledVector(normal, 0.08 + i * 0.06);
        m.material.color.setHex(
          surface === 'salt' ? 0xf6f2e8 : surface === 'wood' ? 0xc49f74 : 0xc8c3b8,
        );
        m.material.rotation = Math.random() * Math.PI * 2;
        m.startScale = surface === 'salt' ? 0.34 : 0.24;
        m.endScale = surface === 'salt' ? 1.45 : 0.92;
        m.sprite.scale.set(m.startScale, m.startScale, 1);
        m.velocity
          .copy(normal)
          .multiplyScalar(surface === 'salt' ? 1.1 + i * 0.4 : 0.75)
          .add(
            this.tmpSmokeVel.set(
              (Math.random() - 0.5) * 0.55,
              0.42 + Math.random() * 0.45,
              (Math.random() - 0.5) * 0.55,
            ),
          );
        m.baseOpacity = surface === 'salt' ? 0.58 : 0.38;
        m.material.opacity = m.baseOpacity;
        m.age = 0;
        m.maxAge = surface === 'salt' ? 0.78 : 0.54;
        m.sprite.visible = true;
      }
    }

    this.vfxEngine.spawnImpactSparks(point, normal, surface);

    if (addDecal) {
      const decal = this.decals.acquire();
      decal.material.color.setHex(DECAL_COLORS[surface]);
      decal.baseOpacity = 0.94;
      decal.material.opacity = decal.baseOpacity;
      decal.mesh.position.copy(point).addScaledVector(normal, 0.012);
      decal.mesh.lookAt(point.x + normal.x, point.y + normal.y, point.z + normal.z);
      decal.mesh.rotateZ(Math.random() * Math.PI * 2);
      decal.age = 0;
      decal.maxAge = 18;
      decal.mesh.visible = true;
    }
  }

  /**
   * Stylized crystalline crimson-gold visor energy shatter (zero realistic gore/blood).
   */
  public spawnVisorShatter(headPos: THREE.Vector3): void {
    for (let i = 0; i < 12; i++) {
      const p = this.particles.acquire();
      p.mesh.position.copy(headPos);
      p.material.color
        .setHex(VISOR_SHARD_COLORS[i % VISOR_SHARD_COLORS.length])
        .multiplyScalar(this.reduceFlash ? 0.92 : 1.35);
      p.baseOpacity = this.reduceFlash ? 0.62 : 1.0;
      p.material.opacity = p.baseOpacity;
      p.mesh.scale.set(1.25, 0.5, 0.35);
      p.velocity.set(
        (Math.random() - 0.5) * 6.2,
        1.6 + Math.random() * 4.0,
        (Math.random() - 0.5) * 6.2,
      );
      p.gravityScale = 1.05;
      p.age = 0;
      p.maxAge = 0.68;
      p.mesh.visible = true;
    }
    this.vfxEngine.spawnVisorCrystalShatter(headPos);
  }

  public update(dt: number, onShellBounce?: (pos: THREE.Vector3) => void): void {
    this.tracers.forEachActive((t) => {
      t.age += dt;
      if (t.age >= t.maxAge) {
        this.tracers.release(t);
        return;
      }
      const progress = t.age / t.maxAge;
      t.material.opacity = (1 - progress) * (1 - progress * 0.2) * t.baseOpacity;
      const r = t.baseRadius * Math.max(0.28, 1 - progress * 0.62);
      t.mesh.scale.x = r;
      t.mesh.scale.z = r;
    });

    this.particles.forEachActive((p) => {
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.particles.release(p);
        return;
      }
      p.velocity.y -= 14.0 * p.gravityScale * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.mesh.rotation.x += dt * 7;
      p.mesh.rotation.y += dt * 5;
      p.material.opacity = (1 - p.age / p.maxAge) * p.baseOpacity;
    });

    this.shells.forEachActive((s) => {
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.shells.release(s);
        return;
      }
      s.velocity.y -= 15.0 * dt;
      s.mesh.position.addScaledVector(s.velocity, dt);
      if (s.mesh.position.y < 0.02) {
        s.mesh.position.y = 0.02;
        if (!s.bounced) {
          s.bounced = true;
          onShellBounce?.(s.mesh.position);
        }
        s.velocity.y = Math.abs(s.velocity.y) * 0.35;
        s.velocity.x *= 0.65;
        s.velocity.z *= 0.65;
      }
      s.mesh.rotation.x += s.spin.x * dt;
      s.mesh.rotation.y += s.spin.y * dt;
      s.mesh.rotation.z += s.spin.z * dt;
    });

    this.smokes.forEachActive((m) => {
      m.age += dt;
      if (m.age >= m.maxAge) {
        this.smokes.release(m);
        return;
      }
      const t = m.age / m.maxAge;
      m.sprite.position.addScaledVector(m.velocity, dt);
      m.velocity.x *= 0.96;
      m.velocity.z *= 0.96;
      const sz = m.startScale + t * (m.endScale - m.startScale);
      m.sprite.scale.set(sz, sz, 1);
      m.material.opacity = (1 - t) * m.baseOpacity;
    });

    this.dustRings.forEachActive((r) => {
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.dustRings.release(r);
        return;
      }
      const t = r.age / r.maxAge;
      r.mesh.scale.setScalar(0.45 + t * 3.8);
      r.material.opacity = (1 - t) * r.baseOpacity;
    });

    this.decals.forEachActive((d) => {
      d.age += dt;
      if (d.age >= d.maxAge) {
        this.decals.release(d);
        return;
      }
      const progress = d.age / d.maxAge;
      if (progress > 0.8) {
        d.material.opacity = d.baseOpacity * (1 - (progress - 0.8) / 0.2);
      }
    });

    this.vfxEngine.update(dt);
  }

  public dispose(): void {
    this.tracers.releaseAll();
    this.particles.releaseAll();
    this.decals.releaseAll();
    this.shells.releaseAll();
    this.smokes.releaseAll();
    this.dustRings.releaseAll();
    this.vfxEngine.dispose();
    this.group.parent?.remove(this.group);
    this.tracerGeo.dispose();
    this.particleGeo.dispose();
    this.decalGeo.dispose();
    this.shellGeo.dispose();
    this.shellMat.dispose();
    this.smokeTex?.dispose();
    this.bulletHoleTex?.dispose();
    this.dustRingGeo.dispose();
    for (const geo of this.ownedGeometries) {
      geo.dispose();
    }
    this.ownedGeometries.length = 0;
    for (const material of this.ownedMaterials) {
      material.dispose();
    }
    this.ownedMaterials.length = 0;
  }
}
