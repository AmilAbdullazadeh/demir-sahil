import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CharacterId } from '../config/characters';
import type { GrenadeVariantId } from '../config/grenades';
import type { HeadgearId } from '../config/headgear';
import type { WeaponSkinSpec } from '../config/ranks';
import type { WeaponId } from '../config/weapons';
import { HeroOperatorModel, type HeroPreviewAnimKind } from './HeroOperatorModel';

const DUST_COUNT = 64;
const DUST_MIN_Y = 0.08;
const DUST_MAX_Y = 2.65;

interface DustMeta {
  angle: number;
  radius: number;
  speedY: number;
  driftPhase: number;
  driftAmp: number;
}

/**
 * Self-contained 3-point studio pedestal showcase stage for AYLA (HeroOperatorModel).
 * Renders a crisp dark-steel & sea-teal hexagonal armory turntable with PMREM IBL,
 * tight hero shadow frustum, atmospheric drifting dust motes, and 360-degree
 * orbit + zoom framing from full-body silhouette down to face/headgear close-up.
 */
export class HeroShowcaseStage {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;

  private readonly hero = new HeroOperatorModel();
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];
  private readonly pmremTarget: THREE.WebGLRenderTarget | null;

  private readonly accentTrimMats: THREE.MeshStandardMaterial[] = [];
  private readonly eyeCatchLight: THREE.PointLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly dustPoints: THREE.Points;
  private readonly dustPositions: Float32Array;
  private readonly dustMeta: DustMeta[] = [];

  private elapsed = 0;
  private reduceFlash = false;
  private disposed = false;

  private readonly tmpTarget = new THREE.Vector3();

  constructor(aspect: number, renderer?: THREE.WebGLRenderer) {
    this.camera = new THREE.PerspectiveCamera(38, Math.max(0.2, aspect), 0.08, 45);
    this.scene.background = new THREE.Color(0x0d1820);
    this.scene.fog = new THREE.FogExp2(0x102126, 0.045);

    this.pmremTarget = renderer ? this.buildEnvironment(renderer) : null;
    if (this.pmremTarget) {
      this.scene.environment = this.pmremTarget.texture;
    }

    this.buildBackdropDome();
    this.buildPedestalAndFloor();

    // 3-Point Studio Lighting tuned for crisp face, fabric, weapon steel & rim separation
    const hemiLight = new THREE.HemisphereLight(0xd8e8f2, 0x1c2830, 1.05);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.6);
    keyLight.position.set(2.6, 4.2, 3.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 12;
    keyLight.shadow.camera.left = -1.6;
    keyLight.shadow.camera.right = 1.6;
    keyLight.shadow.camera.top = 2.1;
    keyLight.shadow.camera.bottom = -0.6;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.015;
    this.scene.add(keyLight);

    this.rimLight = new THREE.DirectionalLight(0x6ce8e0, 1.8);
    this.rimLight.position.set(-2.8, 2.4, -2.6);
    this.scene.add(this.rimLight);

    this.eyeCatchLight = new THREE.PointLight(0xfff0dd, 1.15, 4.5, 1.8);
    this.eyeCatchLight.position.set(0.35, 1.62, 1.65);
    this.scene.add(this.eyeCatchLight);

    const dust = this.buildDustMotes();
    this.dustPoints = dust.points;
    this.dustPositions = dust.positions;
    this.scene.add(this.dustPoints);

    // Seat AYLA strictly flush on the hexagonal pedestal top deck at y = 0.000
    this.hero.root.position.set(0, 0, 0);
    this.scene.add(this.hero.root);

    this.update(0, 0.28, 0.08, 1.0);
  }

  private buildEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget | null {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      const rt = pmrem.fromScene(roomEnv, 0.04);
      roomEnv.dispose();
      pmrem.dispose();
      return rt;
    } catch {
      return null;
    }
  }

  private buildBackdropDome(): void {
    const geo = new THREE.SphereGeometry(28, 32, 24);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color(0x0d1820) },
        uHorizon: { value: new THREE.Color(0x183b42) },
        uFloor: { value: new THREE.Color(0x0b1216) },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uFloor;
        varying vec3 vWorldDir;
        void main() {
          float y = vWorldDir.y;
          vec3 col;
          if (y >= 0.0) {
            float t = pow(clamp(y, 0.0, 1.0), 0.72);
            col = mix(uHorizon, uZenith, t);
          } else {
            float t = pow(clamp(-y, 0.0, 1.0), 0.58);
            col = mix(uHorizon, uFloor, t);
          }
          // Subtle studio back-halo concentrated near horizon level
          float band = exp(-pow((y - 0.06) / 0.24, 2.0));
          col += vec3(0.025, 0.065, 0.072) * band;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.ownedGeos.push(geo);
    this.ownedMats.push(mat);

    const dome = new THREE.Mesh(geo, mat);
    dome.name = 'ShowcaseBackdropDome';
    dome.renderOrder = -10;
    this.scene.add(dome);
  }

  private createDeckTexture(): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const c = size / 2;
    const bg = ctx.createRadialGradient(c, c, 24, c, c, c);
    bg.addColorStop(0, '#2c3942');
    bg.addColorStop(0.55, '#1e2830');
    bg.addColorStop(0.88, '#172128');
    bg.addColorStop(1, '#10181d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric brushed-steel turntable grooves
    for (let r = 26; r < c - 6; r += 3) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.strokeStyle = r % 18 === 0 ? 'rgba(130, 195, 200, 0.07)' : 'rgba(255, 255, 255, 0.018)';
      ctx.lineWidth = r % 18 === 0 ? 1.5 : 0.8;
      ctx.stroke();
    }

    // Crisp tactical compass tick marks around outer deck perimeter
    ctx.save();
    ctx.translate(c, c);
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const major = i % 6 === 0;
      const r0 = major ? c * 0.72 : c * 0.78;
      const r1 = c * 0.84;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.strokeStyle = major ? 'rgba(108, 232, 224, 0.36)' : 'rgba(170, 198, 206, 0.14)';
      ctx.lineWidth = major ? 2.4 : 1.2;
      ctx.stroke();
    }
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.ownedTextures.push(tex);
    return tex;
  }

  private buildPedestalAndFloor(): void {
    const group = new THREE.Group();
    group.name = 'ShowcasePedestal';

    const deckTex = this.createDeckTexture();
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: deckTex,
      metalness: 0.72,
      roughness: 0.38,
    });
    const steelSideMat = new THREE.MeshStandardMaterial({
      color: 0x202b33,
      metalness: 0.78,
      roughness: 0.34,
    });
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x161f26,
      metalness: 0.65,
      roughness: 0.46,
    });
    const tealTrimMat = new THREE.MeshStandardMaterial({
      color: 0x3ecfc7,
      emissive: 0x28b8b0,
      emissiveIntensity: 1.25,
      metalness: 0.3,
      roughness: 0.25,
    });
    const amberTrimMat = new THREE.MeshStandardMaterial({
      color: 0xe69f3a,
      emissive: 0xd17e1c,
      emissiveIntensity: 0.9,
      metalness: 0.35,
      roughness: 0.28,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0e181e,
      metalness: 0.08,
      roughness: 0.94,
    });

    this.accentTrimMats.push(tealTrimMat, amberTrimMat);
    this.ownedMats.push(deckMat, steelSideMat, plinthMat, tealTrimMat, amberTrimMat, floorMat);

    // Upper hexagonal metallic deck: top surface sits EXACTLY at y = 0.000
    const hexDeckGeo = new THREE.CylinderGeometry(0.76, 0.84, 0.09, 6);
    this.ownedGeos.push(hexDeckGeo);
    const hexDeck = new THREE.Mesh(hexDeckGeo, [steelSideMat, deckMat, plinthMat]);
    hexDeck.position.y = -0.045;
    hexDeck.receiveShadow = true;
    hexDeck.castShadow = true;
    group.add(hexDeck);

    // Thin glowing sea-teal hexagonal collar tucked seamlessly beneath the top lip (no y > 0 overhang)
    const tealCollarGeo = new THREE.CylinderGeometry(0.774, 0.788, 0.012, 6);
    this.ownedGeos.push(tealCollarGeo);
    const tealCollar = new THREE.Mesh(tealCollarGeo, tealTrimMat);
    tealCollar.position.y = -0.012;
    group.add(tealCollar);

    // Lower amber hexagonal accent band along the upper deck chamfer
    const amberCollarGeo = new THREE.CylinderGeometry(0.846, 0.858, 0.009, 6);
    this.ownedGeos.push(amberCollarGeo);
    const amberCollar = new THREE.Mesh(amberCollarGeo, amberTrimMat);
    amberCollar.position.y = -0.084;
    group.add(amberCollar);

    // Stepped circular mid steel ring (-0.09 .. -0.15)
    const midPlinthGeo = new THREE.CylinderGeometry(0.88, 0.94, 0.06, 32);
    this.ownedGeos.push(midPlinthGeo);
    const midPlinth = new THREE.Mesh(midPlinthGeo, steelSideMat);
    midPlinth.position.y = -0.12;
    midPlinth.receiveShadow = true;
    midPlinth.castShadow = true;
    group.add(midPlinth);

    // Lower wide steel base plinth (-0.15 .. -0.22)
    const basePlinthGeo = new THREE.CylinderGeometry(1.02, 1.08, 0.07, 36);
    this.ownedGeos.push(basePlinthGeo);
    const basePlinth = new THREE.Mesh(basePlinthGeo, plinthMat);
    basePlinth.position.y = -0.185;
    basePlinth.receiveShadow = true;
    basePlinth.castShadow = true;
    group.add(basePlinth);

    // Subtle recessed floor halo ring just outside the plinth
    const floorRingGeo = new THREE.RingGeometry(1.16, 1.185, 64);
    this.ownedGeos.push(floorRingGeo);
    const floorRing = new THREE.Mesh(floorRingGeo, tealTrimMat);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = -0.217;
    group.add(floorRing);

    // Large matte dark studio floor disc receiving crisp directional shadows
    const floorGeo = new THREE.CircleGeometry(14, 48);
    this.ownedGeos.push(floorGeo);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.22;
    floor.receiveShadow = true;
    group.add(floor);

    this.scene.add(group);
  }

  private createDustTexture(): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const c = size / 2;
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, 'rgba(210, 248, 246, 0.95)');
    grad.addColorStop(0.35, 'rgba(130, 224, 220, 0.45)');
    grad.addColorStop(1, 'rgba(100, 190, 190, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    this.ownedTextures.push(tex);
    return tex;
  }

  private buildDustMotes(): { points: THREE.Points; positions: Float32Array } {
    const positions = new Float32Array(DUST_COUNT * 3);
    for (let i = 0; i < DUST_COUNT; i++) {
      // Deterministic golden-ratio spread so motes look balanced immediately on load
      const t = (i + 0.5) / DUST_COUNT;
      const angle = i * 2.3999632297;
      const radius = 0.72 + ((i * 37) % 100) / 100 * 1.95;
      const y = DUST_MIN_Y + t * (DUST_MAX_Y - DUST_MIN_Y);
      this.dustMeta.push({
        angle,
        radius,
        speedY: 0.045 + ((i * 19) % 100) / 100 * 0.085,
        driftPhase: i * 1.17,
        driftAmp: 0.03 + ((i * 13) % 100) / 100 * 0.06,
      });
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const tex = this.createDustTexture();
    const mat = new THREE.PointsMaterial({
      color: 0xaef4ef,
      map: tex ?? undefined,
      size: 0.045,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ownedGeos.push(geo);
    this.ownedMats.push(mat);

    const points = new THREE.Points(geo, mat);
    points.name = 'ShowcaseDustMotes';
    return { points, positions };
  }

  public setWeapon(id: WeaponId, burulganDual: boolean, skin: WeaponSkinSpec): void {
    this.hero.setWeapon(id, burulganDual, skin);
  }

  public setCharacter(id: CharacterId): void {
    this.hero.setCharacter(id);
  }

  public setHeadgear(id: HeadgearId): void {
    this.hero.setHeadgear(id);
  }

  public setSkin(skin: WeaponSkinSpec): void {
    this.hero.setSkin(skin);
  }

  public setGrenadeVariant(id: GrenadeVariantId): void {
    this.hero.setGrenadeVariant(id);
  }

  public setReduceFlash(reduce: boolean): void {
    this.reduceFlash = reduce;
    this.dustPoints.visible = !reduce;
    const scale = reduce ? 0.45 : 1.0;
    if (this.accentTrimMats[0]) this.accentTrimMats[0].emissiveIntensity = 1.25 * scale;
    if (this.accentTrimMats[1]) this.accentTrimMats[1].emissiveIntensity = 0.9 * scale;
  }

  public setAmbientOcclusion(enabled: boolean): void {
    this.hero.setAmbientOcclusion(enabled);
  }

  public triggerAnim(kind: HeroPreviewAnimKind): void {
    this.hero.triggerPreviewAnim(kind);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = Math.max(0.2, aspect);
    this.camera.updateProjectionMatrix();
  }

  public update(dt: number, yaw: number, pitch: number, zoom: number): void {
    if (this.disposed) return;
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += safeDt;

    this.hero.update(safeDt);

    if (!this.reduceFlash && safeDt > 0) {
      const span = DUST_MAX_Y - DUST_MIN_Y;
      for (let i = 0; i < DUST_COUNT; i++) {
        const m = this.dustMeta[i];
        let y = this.dustPositions[i * 3 + 1] + m.speedY * safeDt;
        if (y > DUST_MAX_Y) {
          y = DUST_MIN_Y + ((y - DUST_MIN_Y) % span);
        }
        const a = m.angle + Math.sin(this.elapsed * 0.35 + m.driftPhase) * m.driftAmp;
        this.dustPositions[i * 3] = Math.cos(a) * m.radius;
        this.dustPositions[i * 3 + 1] = y;
        this.dustPositions[i * 3 + 2] = Math.sin(a) * m.radius;
      }
      const attr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      attr.needsUpdate = true;
    }

    // Smoothly frame full body + wide weapon silhouettes (Dual ARI / LEYLƏK) when zoomed out,
    // face/headgear/weapon when zoomed in
    const zClamped = THREE.MathUtils.clamp(zoom, 0.65, 1.6);
    const closeBlend = THREE.MathUtils.clamp((1.05 - zClamped) / 0.4, 0, 1);
    const targetY = THREE.MathUtils.lerp(0.92, 1.28, closeBlend);
    const distance = 3.52 * zClamped;
    const pClamped = THREE.MathUtils.clamp(pitch, -0.35, 0.72);
    const cosP = Math.cos(pClamped);

    const camX = Math.sin(yaw) * cosP * distance;
    const camZ = Math.cos(yaw) * cosP * distance;
    const camY = Math.max(0.25, targetY + Math.sin(pClamped) * distance);

    this.camera.position.set(camX, camY, camZ);
    this.tmpTarget.set(0, targetY, 0);
    this.camera.lookAt(this.tmpTarget);

    // Keep subtle eye-catch fill positioned slightly right-of-camera for lively eyes from any angle
    const eyeAngle = yaw + 0.24;
    this.eyeCatchLight.position.set(
      Math.sin(eyeAngle) * 1.7,
      1.62,
      Math.cos(eyeAngle) * 1.7,
    );
  }

  public render(renderer: THREE.WebGLRenderer): void {
    if (this.disposed) return;
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = prevAutoClear;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hero.dispose();
    for (const geo of this.ownedGeos) geo.dispose();
    for (const mat of this.ownedMats) mat.dispose();
    for (const tex of this.ownedTextures) tex.dispose();
    this.ownedGeos.length = 0;
    this.ownedMats.length = 0;
    this.ownedTextures.length = 0;
    this.scene.environment = null;
    this.pmremTarget?.dispose();
  }
}
