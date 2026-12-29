import * as THREE from 'three';
import { PALETTE } from '../config/palette';
import type { WeaponSkinSpec } from '../config/ranks';
import type { WeaponTexturePack } from './WeaponTextures';

export type MuzzleFlashStyle = 'star' | 'brake' | 'smg';

export interface WeaponModelRig {
  root: THREE.Group;
  magGroup: THREE.Group;
  boltGroup: THREE.Group;
  stockGroup?: THREE.Group;
  handsGroup: THREE.Group;
  leftHandGroup?: THREE.Group;
  rightHandGroup?: THREE.Group;
  charmGroup: THREE.Group | null;
  muzzlePoint: THREE.Object3D;
  laserPoint?: THREE.Object3D;
  muzzleFlash: THREE.Object3D;
  applySkin: (skin: WeaponSkinSpec) => void;
  dispose: () => void;
}

const RETICLE_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vViewLocal;

void main() {
  vUv = uv;
  vec3 worldPos = (modelMatrix * vec4(position, 1.0)).xyz;
  vec3 toCamWorld = normalize(cameraPosition - worldPos);
  vec3 axisX = normalize(modelMatrix[0].xyz);
  vec3 axisY = normalize(modelMatrix[1].xyz);
  vec3 axisZ = normalize(modelMatrix[2].xyz);
  vViewLocal = vec3(
    dot(toCamWorld, axisX),
    dot(toCamWorld, axisY),
    dot(toCamWorld, axisZ)
  );
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RETICLE_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform float uHasMap;
uniform vec3 uColor;
uniform float uHdrIntensity;
uniform float uParallax;

varying vec2 vUv;
varying vec3 vViewLocal;

void main() {
  float vz = max(abs(vViewLocal.z), 0.25);
  vec2 parallaxOffset = (vViewLocal.xy / vz) * uParallax;
  vec2 pUv = vUv - parallaxOffset;

  float edgeClip = 1.0 - smoothstep(0.43, 0.495, length(vUv - vec2(0.5)));
  vec3 color = uColor;
  float alpha = 0.0;

  if (uHasMap > 0.5) {
    float inBounds = step(0.0, pUv.x) * step(pUv.x, 1.0) * step(0.0, pUv.y) * step(pUv.y, 1.0);
    vec4 tex = texture2D(uMap, clamp(pUv, 0.0, 1.0));
    color = mix(tex.rgb, tex.rgb * uColor * 1.35, 0.25);
    alpha = tex.a * inBounds * edgeClip;
  } else {
    vec2 d = pUv - vec2(0.5);
    float dist = length(d);
    float dotMask = 1.0 - smoothstep(0.032, 0.056, dist);
    float ringDist = abs(dist - 0.26);
    float ringMask = 1.0 - smoothstep(0.014, 0.034, ringDist);
    float absX = abs(d.x);
    float absY = abs(d.y);
    float tickH = (1.0 - smoothstep(0.010, 0.022, absY)) * step(0.18, absX) * step(absX, 0.34);
    float tickV = (1.0 - smoothstep(0.010, 0.022, absX)) * step(0.18, absY) * step(absY, 0.34);
    float halo = exp(-dist * 5.2) * 0.22;
    alpha = clamp(max(max(dotMask, ringMask), max(tickH, tickV)) + halo, 0.0, 1.0) * edgeClip;
    color = mix(uColor, vec3(1.0, 0.98, 0.9), dotMask * 0.65);
  }

  if (alpha < 0.01) discard;
  gl_FragColor = vec4(color * alpha * uHdrIntensity, alpha);
}
`;

/**
 * Builds an HDR additive collimated optic reticle material that applies subtle
 * object-space view-direction parallax so the reticle stays pinned on the aim
 * axis as the weapon sways. Falls back to a crisp procedural SDF ring + dot
 * when no texture map is provided (e.g. GLB `Emissive_Reticle*` meshes).
 */
export function createCollimatedReticleMaterial(
  map: THREE.Texture | null,
  colorHex: number,
  hdrIntensity = 2.2,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uHasMap: { value: map ? 1.0 : 0.0 },
      uColor: { value: new THREE.Color(colorHex) },
      uHdrIntensity: { value: hdrIntensity },
      uParallax: { value: 0.08 },
    },
    vertexShader: RETICLE_VERTEX_SHADER,
    fragmentShader: RETICLE_FRAGMENT_SHADER,
    toneMapped: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function makePolymerMat(
  color: number,
  tex: WeaponTexturePack,
  roughness = 0.56,
  metalness = 0.14,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: tex.polymerMap,
    bumpMap: tex.polymerBump,
    bumpScale: 0.0045,
    roughness,
    metalness,
    envMapIntensity: 0.95,
  });
}

function makeMetalMat(
  color: number,
  tex: WeaponTexturePack,
  roughness = 0.34,
  metalness = 0.84,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: tex.gunmetalMap,
    bumpMap: tex.gunmetalBump,
    bumpScale: 0.003,
    roughness,
    metalness,
    envMapIntensity: 1.38,
  });
}

function makePlainMat(
  color: number,
  roughness: number,
  metalness: number,
  envMapIntensity = 1.15,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    envMapIntensity,
  });
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  geos: THREE.BufferGeometry[],
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  geos.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/**
 * Extrudes a 2D side profile (defined in `(z, y)` weapon coordinates) across the
 * X axis with crisp chamfered bevels so weapon silhouettes read like sculpted
 * tactical FPS meshes rather than stacked cubes.
 */
function addBeveledProfile(
  parent: THREE.Object3D,
  pointsZY: readonly (readonly [number, number])[],
  widthX: number,
  bevel: number,
  mat: THREE.Material,
  geos: THREE.BufferGeometry[],
  offsetX = 0,
): THREE.Mesh {
  const shape = new THREE.Shape();
  // Shape uses (xShape = -z, yShape = y); rotating -90 deg around Y maps +xShape -> +z, wait:
  // rotateY(+Math.PI/2) maps (x, y, z) -> (z, y, -x), so xShape = -z maps directly to +z!
  shape.moveTo(-pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i++) {
    shape.lineTo(-pointsZY[i][0], pointsZY[i][1]);
  }
  shape.closePath();

  const innerDepth = Math.max(0.004, widthX - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  geos.push(geo);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.x = offsetX;
  parent.add(mesh);
  return mesh;
}

function addCylinderZ(
  parent: THREE.Object3D,
  rFront: number,
  rBack: number,
  length: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  geos: THREE.BufferGeometry[],
  segments = 18,
  openEnded = false,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rFront, rBack, length, segments, 1, openEnded);
  geo.rotateX(Math.PI / 2);
  geos.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addTopRail(
  parent: THREE.Object3D,
  zStart: number,
  zEnd: number,
  y: number,
  width: number,
  mat: THREE.Material,
  geos: THREE.BufferGeometry[],
): void {
  const length = Math.abs(zEnd - zStart);
  const centerZ = (zStart + zEnd) * 0.5;
  addBox(parent, width, 0.012, length, 0, y, centerZ, mat, geos);
  const toothCount = Math.max(5, Math.floor(length / 0.026));
  for (let i = 0; i < toothCount; i++) {
    const tz = zStart + ((i + 0.5) / toothCount) * (zEnd - zStart);
    addBox(parent, width + 0.005, 0.007, 0.012, 0, y + 0.008, tz, mat, geos);
  }
}

function addSideRail(
  parent: THREE.Object3D,
  x: number,
  y: number,
  zStart: number,
  zEnd: number,
  height: number,
  mat: THREE.Material,
  geos: THREE.BufferGeometry[],
): void {
  const length = Math.abs(zEnd - zStart);
  const centerZ = (zStart + zEnd) * 0.5;
  addBox(parent, 0.01, height, length, x, y, centerZ, mat, geos);
  const teeth = Math.max(4, Math.floor(length / 0.03));
  for (let i = 0; i < teeth; i++) {
    const tz = zStart + ((i + 0.5) / teeth) * (zEnd - zStart);
    addBox(parent, 0.014, height + 0.004, 0.01, x, y, tz, mat, geos);
  }
}

/**
 * Adds a sculpted, articulated tactical gloved hand with contoured forearm
 * sleeve, armored knuckle guard, cuff band, wrist strap/watch (left arm),
 * articulated thumb, and 4 curled finger segments.
 */
function addSculptedHand(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  isLeft: boolean,
  tex: WeaponTexturePack,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
  fingerless = false,
): THREE.Group {
  const hand = new THREE.Group();
  hand.position.set(x, y, z);
  hand.rotation.set(rx, ry, rz);

  const gloveColor = fingerless ? (isLeft ? 0x3b4430 : 0x262a28) : 0x2a2f34;
  const gloveMat = new THREE.MeshStandardMaterial({
    color: gloveColor,
    map: tex.gloveMap,
    bumpMap: tex.gloveBump,
    bumpScale: 0.004,
    roughness: 0.8,
    metalness: 0.06,
    envMapIntensity: 0.72,
  });
  const knuckleMat = makeMetalMat(fingerless ? 0x1c1f1c : 0x1f2428, tex, 0.44, 0.48);
  const skinMat = makePlainMat(0xc99672, 0.66, 0.02, 0.65);
  const fingerMat = fingerless ? skinMat : gloveMat;
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: fingerless ? 0x2a3126 : 0x1e4f55,
    map: tex.gloveMap,
    bumpMap: tex.gloveBump,
    bumpScale: 0.003,
    roughness: 0.84,
    metalness: 0.05,
    envMapIntensity: 0.62,
  });
  const accentMat = makePlainMat(PALETTE.signalYellow, 0.45, 0.25, 1.0);
  const watchGlassMat = makePlainMat(0x1a282e, 0.12, 0.9, 1.6);
  mats.push(gloveMat, knuckleMat, skinMat, sleeveMat, accentMat, watchGlassMat);

  // Contoured palm
  const palmGeo = new THREE.CapsuleGeometry(0.026, 0.036, 5, 12);
  palmGeo.rotateZ(Math.PI / 2);
  geos.push(palmGeo);
  const palm = new THREE.Mesh(palmGeo, fingerless && !isLeft ? skinMat : gloveMat);
  palm.scale.set(0.75, 1.08, 1.02);
  hand.add(palm);

  // Armored knuckle ridge (olive-drab/charcoal fingerless glove on left hand)
  const knuckleGeo = new THREE.CapsuleGeometry(0.009, 0.044, 4, 10);
  knuckleGeo.rotateZ(Math.PI / 2);
  geos.push(knuckleGeo);
  const knuckle = new THREE.Mesh(knuckleGeo, knuckleMat);
  knuckle.position.set(0, 0.026, -0.018);
  hand.add(knuckle);

  // Half-glove wrist cuff strap for fingerless tactical styling
  if (fingerless && !isLeft) {
    const strapGeo = new THREE.CapsuleGeometry(0.025, 0.02, 4, 10);
    strapGeo.rotateZ(Math.PI / 2);
    geos.push(strapGeo);
    const strap = new THREE.Mesh(strapGeo, gloveMat);
    strap.position.set(0, -0.004, 0.012);
    strap.scale.set(0.8, 1.06, 0.7);
    hand.add(strap);
  }

  // 4 curled articulated fingers wrapped around grip/forend (bare skin when fingerless)
  const fingerDir = isLeft ? 1 : -1;
  for (let i = 0; i < 4; i++) {
    const fy = 0.018 - i * 0.0145;
    if (fingerless) {
      // Exposed fingerless knuckle ring transitioning into bare 2-segment curved skin finger
      const ringGeo = new THREE.CylinderGeometry(0.0076, 0.0076, 0.01, 8);
      ringGeo.rotateX(Math.PI / 2);
      geos.push(ringGeo);
      const cuff = new THREE.Mesh(ringGeo, gloveMat);
      cuff.position.set(fingerDir * 0.014, fy, -0.02);
      cuff.rotation.y = -fingerDir * 0.2;
      hand.add(cuff);

      const proxGeo = new THREE.CapsuleGeometry(0.0066, 0.02, 3, 8);
      proxGeo.rotateX(Math.PI / 2);
      geos.push(proxGeo);
      const prox = new THREE.Mesh(proxGeo, fingerMat);
      prox.position.set(fingerDir * 0.021, fy, -0.032);
      prox.rotation.y = -fingerDir * 0.34;
      hand.add(prox);

      const distGeo = new THREE.CapsuleGeometry(0.0058, 0.018, 3, 8);
      distGeo.rotateX(Math.PI / 2);
      geos.push(distGeo);
      const dist = new THREE.Mesh(distGeo, fingerMat);
      dist.position.set(fingerDir * 0.03, fy - 0.002, -0.044);
      dist.rotation.y = -fingerDir * 0.88;
      hand.add(dist);
    } else {
      const fGeo = new THREE.CapsuleGeometry(0.0068, 0.032, 3, 8);
      fGeo.rotateX(Math.PI / 2);
      geos.push(fGeo);
      const fBase = new THREE.Mesh(fGeo, fingerMat);
      fBase.position.set(fingerDir * 0.021, fy, -0.032);
      fBase.rotation.y = -fingerDir * 0.35;
      hand.add(fBase);
    }
  }

  // Thumb bracing along the opposite side (sculpted curved bare thumb when fingerless)
  if (fingerless) {
    const tProxGeo = new THREE.CapsuleGeometry(0.0086, 0.022, 3, 8);
    tProxGeo.rotateX(Math.PI / 2);
    geos.push(tProxGeo);
    const tProx = new THREE.Mesh(tProxGeo, fingerMat);
    tProx.position.set(-fingerDir * 0.024, 0.022, -0.016);
    tProx.rotation.set(-0.36, fingerDir * 0.38, 0);
    hand.add(tProx);

    const tDistGeo = new THREE.CapsuleGeometry(0.0074, 0.018, 3, 8);
    tDistGeo.rotateX(Math.PI / 2);
    geos.push(tDistGeo);
    const tDist = new THREE.Mesh(tDistGeo, fingerMat);
    tDist.position.set(-fingerDir * 0.017, 0.034, -0.033);
    tDist.rotation.set(-0.22, fingerDir * 0.65, 0);
    hand.add(tDist);
  } else {
    const thumbGeo = new THREE.CapsuleGeometry(0.0085, 0.03, 3, 8);
    thumbGeo.rotateX(Math.PI / 2);
    geos.push(thumbGeo);
    const thumb = new THREE.Mesh(thumbGeo, fingerMat);
    thumb.position.set(-fingerDir * 0.024, 0.022, -0.016);
    thumb.rotation.set(-0.35, fingerDir * 0.4, 0);
    hand.add(thumb);
  }

  // Exposed wrist joint
  addCylinderZ(hand, 0.024, 0.026, 0.046, 0, -0.012, 0.046, skinMat, geos, 14);

  // Tactical wrist strap / field watch on left arm
  if (isLeft) {
    addCylinderZ(hand, 0.0285, 0.0285, 0.02, 0, -0.012, 0.056, knuckleMat, geos, 14);
    addBox(hand, 0.022, 0.008, 0.024, 0, 0.016, 0.056, watchGlassMat, geos);
    addBox(hand, 0.026, 0.004, 0.028, 0, 0.014, 0.056, accentMat, geos);
  }

  // Contoured forearm tactical sleeve
  addCylinderZ(
    hand,
    0.034,
    0.044,
    0.22,
    isLeft ? -0.014 : 0.014,
    -0.028,
    0.165,
    sleeveMat,
    geos,
    14,
  );
  // Cuff strap with subtle yellow tag
  addCylinderZ(
    hand,
    0.0365,
    0.037,
    0.024,
    isLeft ? -0.006 : 0.006,
    -0.018,
    0.075,
    knuckleMat,
    geos,
    14,
  );
  addBox(hand, 0.014, 0.018, 0.016, isLeft ? -0.032 : 0.032, -0.018, 0.075, accentMat, geos);

  parent.add(hand);
  return hand;
}

/**
 * Original miniature golden 8-point compass medallion charm hanging from a steel
 * loop on the receiver side; swings smoothly with movement, mouse look, and recoil.
 */
function addCompassCharm(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  tex: WeaponTexturePack,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): THREE.Group {
  const mount = new THREE.Group();
  mount.position.set(x, y, z);

  const ringMat = makeMetalMat(0xcfd6dc, tex, 0.24, 0.92);
  const goldMat = makePlainMat(0xffd257, 0.22, 0.92, 1.55);
  const coreMat = makePlainMat(0x2ce3d0, 0.2, 0.65, 1.4);
  mats.push(ringMat, goldMat, coreMat);

  const ringGeo = new THREE.TorusGeometry(0.009, 0.0018, 6, 14);
  geos.push(ringGeo);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.y = Math.PI / 2;
  mount.add(ring);

  const pendant = new THREE.Group();
  pendant.position.set(0, -0.008, 0);

  // Chain link
  addBox(pendant, 0.0025, 0.022, 0.0025, 0, -0.011, 0, ringMat, geos);

  // Original 8-point miniature compass star medallion
  const pts: (readonly [number, number])[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const r = i % 2 === 0 ? 0.017 : 0.0075;
    pts.push([Math.cos(a) * r, -0.036 + Math.sin(a) * r]);
  }
  const med = addBeveledProfile(pendant, pts, 0.0045, 0.0012, goldMat, geos, 0);
  med.rotation.y = Math.PI / 2;

  const coreGeo = new THREE.OctahedronGeometry(0.0055, 0);
  geos.push(coreGeo);
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.position.set(0, -0.036, 0);
  pendant.add(core);

  mount.add(pendant);
  parent.add(mount);
  return pendant;
}

/**
 * Fiery additive-blended textured muzzle flash group using procedural star &
 * directional side-vent brake jet sprites.
 */
function createTexturedMuzzleFlash(
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
  tex: WeaponTexturePack,
  scale: number,
  style: MuzzleFlashStyle,
): THREE.Group {
  const group = new THREE.Group();

  const starMat = new THREE.MeshBasicMaterial({
    map: tex.muzzleFlashStarMap,
    color: style === 'smg' ? 0xffcb52 : 0xffaa2b,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  mats.push(starMat);

  const frontGeo = new THREE.PlaneGeometry(0.42 * scale, 0.42 * scale);
  geos.push(frontGeo);
  const frontPlane = new THREE.Mesh(frontGeo, starMat);
  frontPlane.position.z = -0.02 * scale;
  group.add(frontPlane);

  // Secondary rotated outer fiery flame star for thick volumetric muzzle blast
  const flameOuterMat = new THREE.MeshBasicMaterial({
    map: tex.muzzleFlashStarMap,
    color: 0xff621a,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  mats.push(flameOuterMat);
  const frontPlane2 = new THREE.Mesh(frontGeo, flameOuterMat);
  frontPlane2.position.z = -0.03 * scale;
  frontPlane2.rotation.z = Math.PI / 5;
  frontPlane2.scale.setScalar(1.22);
  group.add(frontPlane2);

  // Hot incandescent white-yellow core
  const coreMat = new THREE.MeshBasicMaterial({
    map: tex.muzzleFlashStarMap,
    color: 0xfff8d6,
    transparent: true,
    opacity: 0.98,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  mats.push(coreMat);
  const coreGeo = new THREE.PlaneGeometry(0.24 * scale, 0.24 * scale);
  geos.push(coreGeo);
  const corePlane = new THREE.Mesh(coreGeo, coreMat);
  corePlane.position.z = -0.015 * scale;
  group.add(corePlane);

  const jetMat = new THREE.MeshBasicMaterial({
    map: tex.muzzleFlashSideMap,
    color: 0xff8c2b,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  mats.push(jetMat);

  const jetLen = style === 'brake' ? 0.56 * scale : style === 'smg' ? 0.34 * scale : 0.44 * scale;
  const jetH = style === 'brake' ? 0.24 * scale : 0.17 * scale;
  const jetGeo = new THREE.PlaneGeometry(jetLen, jetH);
  geos.push(jetGeo);

  // Two crossed forward flame jets along -Z
  const jetHPlane = new THREE.Mesh(jetGeo, jetMat);
  jetHPlane.rotation.y = Math.PI / 2;
  jetHPlane.position.z = -jetLen * 0.48;
  group.add(jetHPlane);

  const jetVPlane = new THREE.Mesh(jetGeo, jetMat);
  jetVPlane.rotation.y = Math.PI / 2;
  jetVPlane.rotation.x = Math.PI / 2;
  jetVPlane.position.z = -jetLen * 0.48;
  group.add(jetVPlane);

  if (style === 'brake') {
    // Dramatic twin side-vent plumes blasting left & right out of the sniper brake
    const wingGeo = new THREE.PlaneGeometry(0.28 * scale, 0.13 * scale);
    geos.push(wingGeo);

    const wingL = new THREE.Mesh(wingGeo, jetMat);
    wingL.rotation.y = Math.PI - 0.18;
    wingL.position.set(-0.15 * scale, 0, 0.05 * scale);
    const wingR = new THREE.Mesh(wingGeo, jetMat);
    wingR.rotation.y = 0.18;
    wingR.position.set(0.15 * scale, 0, 0.05 * scale);
    group.add(wingL, wingR);

    const wingL2 = wingL.clone();
    wingL2.rotation.x = Math.PI / 2;
    const wingR2 = wingR.clone();
    wingR2.rotation.x = Math.PI / 2;
    group.add(wingL2, wingR2);
  }

  group.visible = false;
  return group;
}

/**
 * QARĞI: High-precision sculpted tactical bullpup rifle matching the target
 * reference silhouette (zero logos/text):
 * - Seamless one-piece polymer stock with TRUE hollow D-shaped trigger-guard cutout
 * - Curved rubber buttpad, rear QD sling loop, ejection port, takedown latch & safety
 * - Matte anodized black upper receiver with horizontal flutes & continuous sloped top rail
 * - Sculpted upward-angled left-side folding charging handle (`boltGroup`)
 * - Rectangular hooded holographic sight with red circle+dot reticle (`0xff3535`)
 * - Left-side cylindrical red laser module with emitter node (`LaserPoint`)
 * - Long 14-ring horizontal-ribbed LatheGeometry vertical foregrip
 * - Gently curved translucent waffle-ribbed magazine with individual brass/copper rounds
 * - Heavy stepped barrel + cylindrical tactical shroud with 6-tooth scalloped crown
 * - Recolors ONLY the polymer stock cleanly against dark anodized metal hardware.
 */
export function createQargiModel(tex: WeaponTexturePack): WeaponModelRig {
  const root = new THREE.Group();
  root.name = 'viewmodel-qargi';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // Polymer stock (recolored by weapon skin selector; default matches Taktiki Qara)
  const bodyMat = makePolymerMat(0x2a2f35, tex, 0.52, 0.08);

  // Sleek anodized matte-black aluminum & gunmetal hardware (stays dark on all skins)
  const anodizedMat = makeMetalMat(0x1c2024, tex, 0.33, 0.86);
  const railMat = makeMetalMat(0x2a3137, tex, 0.28, 0.88);
  const rubberMat = makePlainMat(0x171a1d, 0.9, 0.04, 0.48);
  const barrelSteelMat = makeMetalMat(0x38414a, tex, 0.27, 0.9);
  const brassMat = makePlainMat(0xdcb14d, 0.26, 0.9, 1.45);
  const copperMat = makePlainMat(0xb86f42, 0.28, 0.86, 1.35);
  const magShellMat = new THREE.MeshStandardMaterial({
    color: 0x1d2125,
    roughness: 0.28,
    metalness: 0.18,
    transparent: true,
    opacity: 0.56,
    envMapIntensity: 1.25,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x203036,
    emissive: 0x12080a,
    emissiveIntensity: 0.18,
    transparent: true,
    opacity: 0.32,
    roughness: 0.06,
    metalness: 0.9,
  });
  const reticleMat = createCollimatedReticleMaterial(null, 0xff3535, 2.45);
  const laserMat = new THREE.MeshBasicMaterial({ color: 0xff2820, toneMapped: false });

  mats.push(
    bodyMat,
    anodizedMat,
    railMat,
    rubberMat,
    barrelSteelMat,
    brassMat,
    copperMat,
    magShellMat,
    lensMat,
    reticleMat,
    laserMat,
  );

  // ── 1. One-piece sculpted polymer bullpup stock with TRUE hollow D-shaped trigger guard ──
  const stockShape = new THREE.Shape();
  // Outer contour mapped as (xShape = -z, yShape = y), CCW order
  stockShape.moveTo(-0.285, 0.036); // rear top heel
  stockShape.quadraticCurveTo(-0.24, 0.044, -0.055, 0.044); // top spine behind receiver
  stockShape.lineTo(0.262, 0.042); // forward upper rim under aluminum receiver
  stockShape.lineTo(0.268, 0.004); // front chin nose
  stockShape.quadraticCurveTo(0.258, -0.022, 0.232, -0.036); // front guard join
  stockShape.lineTo(0.145, -0.152); // steep ~52° front trigger-guard sweep
  stockShape.quadraticCurveTo(0.128, -0.165, 0.104, -0.162); // lower front guard bend
  stockShape.lineTo(0.068, -0.156); // flat bottom under pistol grip
  stockShape.quadraticCurveTo(0.048, -0.152, 0.042, -0.132); // rear grip heel
  stockShape.quadraticCurveTo(0.022, -0.078, 0.008, -0.048); // sweeping grip backstrap
  stockShape.lineTo(-0.024, -0.042); // behind grip / magwell lip
  stockShape.lineTo(-0.118, -0.045); // rear magwell edge
  stockShape.lineTo(-0.195, -0.052); // underside toward buttstock curve
  stockShape.quadraticCurveTo(-0.21, -0.088, -0.228, -0.104); // lower buttstock hook drop
  stockShape.lineTo(-0.278, -0.104); // lower buttstock base
  stockShape.quadraticCurveTo(-0.288, -0.102, -0.288, -0.086); // rear bottom corner
  stockShape.lineTo(-0.285, 0.036);

  // True hollow D-shaped trigger-guard cutout (CW order)
  const triggerHole = new THREE.Path();
  triggerHole.moveTo(0.205, -0.012); // upper-front corner
  triggerHole.lineTo(0.095, -0.012); // upper-rear corner near trigger
  triggerHole.quadraticCurveTo(0.078, -0.018, 0.074, -0.042); // top-rear fillet
  triggerHole.quadraticCurveTo(0.078, -0.082, 0.092, -0.126); // grip front curve
  triggerHole.quadraticCurveTo(0.102, -0.142, 0.124, -0.138); // lower-rear corner
  triggerHole.lineTo(0.136, -0.132); // lower-front corner
  triggerHole.lineTo(0.214, -0.028); // steep forward inner edge
  triggerHole.quadraticCurveTo(0.218, -0.014, 0.205, -0.012);
  stockShape.holes.push(triggerHole);

  const stockDepth = 0.052;
  const stockGeo = new THREE.ExtrudeGeometry(stockShape, {
    depth: stockDepth,
    bevelEnabled: true,
    bevelThickness: 0.0085,
    bevelSize: 0.007,
    bevelSegments: 4,
    curveSegments: 16,
  });
  stockGeo.translate(0, 0, -stockDepth * 0.5);
  stockGeo.rotateY(Math.PI / 2);
  stockGeo.computeVertexNormals();
  geos.push(stockGeo);
  root.add(new THREE.Mesh(stockGeo, bodyMat));

  // Ergonomic curved polymer trigger inside upper-rear cutout
  const triggerMesh = addBeveledProfile(
    root,
    [
      [-0.088, -0.006],
      [-0.108, -0.006],
      [-0.112, -0.05],
      [-0.098, -0.054],
      [-0.092, -0.026],
    ],
    0.015,
    0.002,
    rubberMat,
    geos,
  );
  triggerMesh.position.x = 0;

  // Molded stock hardware details (ejection port, cover, safety, takedown latch, buttpad, QD sling loop)
  addBox(root, 0.068, 0.022, 0.092, 0, 0.016, 0.12, anodizedMat, geos); // rear ejection port recess
  addBox(root, 0.072, 0.024, 0.082, 0.0, 0.016, 0.12, rubberMat, geos); // opposite-side dust cover
  addBox(root, 0.072, 0.018, 0.022, 0, -0.024, -0.025, rubberMat, geos); // cross-bolt safety
  addBox(root, 0.074, 0.028, 0.016, 0, -0.002, 0.175, anodizedMat, geos); // takedown cross-latch
  addBox(root, 0.072, 0.014, 0.022, 0, -0.036, 0.015, anodizedMat, geos); // mag release paddle

  // Curved ribbed black rubber buttpad capping the buttstock rear
  addBeveledProfile(
    root,
    [
      [0.285, 0.046],
      [0.305, 0.04],
      [0.308, -0.098],
      [0.288, -0.11],
      [0.278, -0.105],
      [0.282, 0.04],
    ],
    0.066,
    0.005,
    rubberMat,
    geos,
  );
  // Subtle rubber buttpad ribs
  for (let i = 0; i < 5; i++) {
    addBox(root, 0.056, 0.008, 0.006, 0, -0.085 + i * 0.028, 0.311, anodizedMat, geos);
  }
  // Rear steel QD sling loop & pin
  addCylinderZ(root, 0.01, 0.01, 0.074, 0, -0.025, 0.252, railMat, geos, 14);
  const slingGeo = new THREE.TorusGeometry(0.016, 0.0032, 6, 16);
  geos.push(slingGeo);
  const sling = new THREE.Mesh(slingGeo, railMat);
  sling.rotation.y = Math.PI / 2;
  sling.scale.set(0.65, 1.35, 1.0);
  sling.position.set(0.038, -0.03, 0.242);
  root.add(sling);

  // ── 2. Matte-black anodized machined aluminum upper receiver & quad-rail handguard ──
  addBeveledProfile(
    root,
    [
      [0.062, 0.042],
      [0.042, 0.068],
      [-0.415, 0.068],
      [-0.432, 0.05],
      [-0.432, -0.016],
      [-0.258, -0.016],
      [-0.235, 0.006],
      [0.062, 0.006],
    ],
    0.058,
    0.004,
    anodizedMat,
    geos,
  );
  // Recessed upper bolt track slot
  addBox(root, 0.063, 0.015, 0.16, 0, 0.036, -0.18, rubberMat, geos);
  // Full-length continuous sloped top Picatinny rail (rear stock -> receiver -> forend)
  const rearSlope = addBox(root, 0.042, 0.012, 0.214, 0, 0.063, 0.178, railMat, geos);
  rearSlope.rotation.x = -0.102;
  for (let i = 0; i < 8; i++) {
    const t = (i + 0.5) / 8;
    const tooth = addBox(root, 0.046, 0.007, 0.012, 0, 0.059 + t * 0.0235, 0.278 - t * 0.204, railMat, geos);
    tooth.rotation.x = -0.102;
  }
  addTopRail(root, 0.072, -0.452, 0.075, 0.042, railMat, geos);

  // Extended quad-rail tactical forend shroud with horizontal machined flutes
  addBox(root, 0.06, 0.056, 0.205, 0, 0.018, -0.352, anodizedMat, geos);
  for (const side of [-1, 1]) {
    for (let f = 0; f < 3; f++) {
      addBox(root, 0.004, 0.005, 0.34, side * 0.031, 0.038 - f * 0.011, -0.22, rubberMat, geos);
    }
  }
  addSideRail(root, -0.035, 0.028, -0.258, -0.452, 0.02, railMat, geos);
  addSideRail(root, 0.035, 0.028, -0.258, -0.452, 0.02, railMat, geos);
  addBox(root, 0.032, 0.012, 0.17, 0, -0.012, -0.35, railMat, geos); // bottom rail

  // Sculpted left-side upward-angled folding charging handle (boltGroup)
  const boltGroup = new THREE.Group();
  boltGroup.position.set(-0.036, 0.044, -0.275);
  const chStem = addBox(boltGroup, 0.024, 0.013, 0.028, -0.01, 0.007, 0, railMat, geos);
  chStem.rotation.z = -0.38;
  const chTab = addBeveledProfile(
    boltGroup,
    [
      [0.016, 0.005],
      [-0.016, 0.005],
      [-0.007, 0.034],
      [0.011, 0.031],
    ],
    0.011,
    0.002,
    anodizedMat,
    geos,
    -0.021,
  );
  chTab.rotation.x = 0.06;
  root.add(boltGroup);

  // Left-side cylindrical tactical red laser module (LaserPoint at -0.044, 0.032, -0.505)
  addBox(root, 0.022, 0.026, 0.042, -0.036, 0.03, -0.418, railMat, geos);
  addCylinderZ(root, 0.012, 0.0128, 0.072, -0.044, 0.032, -0.436, anodizedMat, geos, 16);
  addCylinderZ(root, 0.0132, 0.013, 0.028, -0.044, 0.032, -0.486, railMat, geos, 16);
  addCylinderZ(root, 0.0052, 0.0052, 0.004, -0.044, 0.032, -0.5015, laserMat, geos, 10);

  // ── 3. Rectangular hooded holographic sight (optical axis y = 0.126, red reticle) ──
  addBox(root, 0.048, 0.016, 0.132, 0, 0.088, -0.098, railMat, geos);
  addBox(root, 0.044, 0.024, 0.064, 0, 0.104, -0.136, anodizedMat, geos); // stepped battery housing
  addBox(root, 0.046, 0.014, 0.084, 0, 0.099, -0.072, anodizedMat, geos); // lower optical deck
  addBox(root, 0.009, 0.0065, 0.006, -0.01, 0.099, -0.029, rubberMat, geos); // rear btn L
  addBox(root, 0.009, 0.0065, 0.006, 0.01, 0.099, -0.029, rubberMat, geos); // rear btn R

  // Chamfered U-shaped protective hood around rectangular window
  const hoodShape = new THREE.Shape();
  hoodShape.moveTo(-0.0265, 0.096);
  hoodShape.lineTo(0.0265, 0.096);
  hoodShape.lineTo(0.0275, 0.142);
  hoodShape.quadraticCurveTo(0.026, 0.159, 0.012, 0.161);
  hoodShape.lineTo(-0.012, 0.161);
  hoodShape.quadraticCurveTo(-0.026, 0.159, -0.0275, 0.142);
  hoodShape.closePath();

  const winHole = new THREE.Path();
  winHole.moveTo(-0.018, 0.105);
  winHole.lineTo(-0.019, 0.141);
  winHole.quadraticCurveTo(-0.018, 0.149, -0.009, 0.15);
  winHole.lineTo(0.009, 0.15);
  winHole.quadraticCurveTo(0.018, 0.149, 0.019, 0.141);
  winHole.lineTo(0.018, 0.105);
  winHole.closePath();
  hoodShape.holes.push(winHole);

  const hoodGeo = new THREE.ExtrudeGeometry(hoodShape, {
    depth: 0.072,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 8,
  });
  hoodGeo.translate(0, 0, -0.036);
  hoodGeo.computeVertexNormals();
  geos.push(hoodGeo);
  const hoodMesh = new THREE.Mesh(hoodGeo, anodizedMat);
  hoodMesh.position.set(0, 0, -0.076);
  root.add(hoodMesh);

  // Dark tinted rectangular glass window + HDR red collimated circle+dot reticle
  const holoWinGeo = new THREE.PlaneGeometry(0.036, 0.044);
  geos.push(holoWinGeo);
  const frontLens = new THREE.Mesh(holoWinGeo, lensMat);
  frontLens.position.set(0, 0.126, -0.108);
  frontLens.rotation.y = Math.PI;
  root.add(frontLens);
  const rearLens = new THREE.Mesh(holoWinGeo, lensMat);
  rearLens.position.set(0, 0.126, -0.044);
  root.add(rearLens);

  const reticleGeo = new THREE.PlaneGeometry(0.034, 0.034);
  geos.push(reticleGeo);
  const reticlePlane = new THREE.Mesh(reticleGeo, reticleMat);
  reticlePlane.position.set(0, 0.126, -0.074);
  root.add(reticlePlane);

  // ── 4. Long cylindrical horizontal-ribbed vertical foregrip (14 Lathe rings) ──
  addBox(root, 0.034, 0.022, 0.056, 0, -0.023, -0.348, railMat, geos);
  const gripPts: THREE.Vector2[] = [
    new THREE.Vector2(0.002, 0.0),
    new THREE.Vector2(0.0155, 0.003),
    new THREE.Vector2(0.0182, 0.011),
  ];
  for (let i = 0; i < 14; i++) {
    const ry = 0.016 + i * 0.0096;
    gripPts.push(new THREE.Vector2(0.0154, ry));
    gripPts.push(new THREE.Vector2(0.0186, ry + 0.0022));
    gripPts.push(new THREE.Vector2(0.0186, ry + 0.0062));
    gripPts.push(new THREE.Vector2(0.0154, ry + 0.0084));
  }
  const yTop = 0.016 + 14 * 0.0096 + 0.008;
  gripPts.push(new THREE.Vector2(0.0195, yTop));
  gripPts.push(new THREE.Vector2(0.0195, yTop + 0.007));
  gripPts.push(new THREE.Vector2(0.004, yTop + 0.009));
  const vfgGeo = new THREE.LatheGeometry(gripPts, 16);
  geos.push(vfgGeo);
  const vfg = new THREE.Mesh(vfgGeo, rubberMat);
  vfg.position.set(0, -0.19, -0.348);
  root.add(vfg);

  // ── 5. Heavy stepped barrel + cylindrical tactical shroud with 6-tooth crown ──
  addCylinderZ(root, 0.013, 0.016, 0.14, 0, 0.024, -0.49, barrelSteelMat, geos, 22);
  addCylinderZ(root, 0.012, 0.012, 0.06, 0, 0.002, -0.46, anodizedMat, geos, 14); // gas plug
  // Sleek cylindrical tactical suppressor / shroud barrel tip
  addCylinderZ(root, 0.021, 0.021, 0.185, 0, 0.024, -0.625, anodizedMat, geos, 24);
  addCylinderZ(root, 0.022, 0.022, 0.018, 0, 0.024, -0.538, railMat, geos, 24); // rear collar
  // 6-tooth scalloped crown muzzle tip
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const tooth = addBox(
      root,
      0.006,
      0.006,
      0.02,
      Math.cos(a) * 0.018,
      0.024 + Math.sin(a) * 0.018,
      -0.722,
      barrelSteelMat,
      geos,
    );
    tooth.rotation.z = a;
  }

  // ── 6. Iconic curved translucent waffle-grid magazine with brass/copper rounds ──
  const magGroup = new THREE.Group();
  magGroup.position.set(0, -0.105, 0.058);
  magGroup.rotation.x = 0.16;

  // Slightly curved mag body profile
  addBox(magGroup, 0.036, 0.188, 0.072, 0, 0, 0, magShellMat, geos);
  // Crisp molded 4×5 waffle rib grid
  for (let r = 0; r < 5; r++) {
    const ry = -0.064 + r * 0.032;
    addBox(magGroup, 0.041, 0.0055, 0.075, 0, ry, 0, rubberMat, geos);
  }
  for (let c = -1; c <= 1; c++) {
    addBox(magGroup, 0.041, 0.178, 0.0055, 0, 0, c * 0.022, rubberMat, geos);
  }
  // Stacked brass cartridges + copper tips visible inside translucent shell
  for (let i = 0; i < 6; i++) {
    const cy = 0.068 - i * 0.024;
    addCylinderZ(magGroup, 0.0072, 0.0072, 0.042, 0, cy, 0.008, brassMat, geos, 10);
    addCylinderZ(magGroup, 0.001, 0.007, 0.016, 0, cy, -0.02, copperMat, geos, 8);
  }
  // Flared beveled floorplate
  addBox(magGroup, 0.044, 0.016, 0.082, 0, -0.098, 0, anodizedMat, geos);
  root.add(magGroup);

  // Golden 8-point compass charm
  const charmGroup = addCompassCharm(root, -0.042, 0.014, -0.1, tex, geos, mats);

  // Dual articulated fingerless tactical hands inside toggleable `handsGroup` (hidden in Silahxana!)
  const handsGroup = new THREE.Group();
  const rightHandGroup = addSculptedHand(
    handsGroup,
    0.016,
    -0.102,
    -0.036,
    0.18,
    0.06,
    0.0,
    false,
    tex,
    geos,
    mats,
    true,
  );
  const leftHandGroup = addSculptedHand(
    handsGroup,
    -0.024,
    -0.118,
    -0.34,
    0.08,
    -0.22,
    -0.1,
    true,
    tex,
    geos,
    mats,
    true,
  );
  root.add(handsGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.024, -0.745);
  root.add(muzzlePoint);

  const laserPoint = new THREE.Object3D();
  laserPoint.name = 'LaserPoint';
  laserPoint.position.set(-0.044, 0.032, -0.505);
  root.add(laserPoint);

  const muzzleFlash = createTexturedMuzzleFlash(geos, mats, tex, 1.15, 'star');
  muzzlePoint.add(muzzleFlash);

  return {
    root,
    magGroup,
    boltGroup,
    handsGroup,
    leftHandGroup,
    rightHandGroup,
    charmGroup,
    muzzlePoint,
    laserPoint,
    muzzleFlash,
    applySkin: (skin) => {
      bodyMat.color.setHex(skin.bodyHex);
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

/**
 * BURULĞAN: Sculpted Kriss-inspired high-RPM recoil-mitigated SMG.
 * Tall beveled forward counter-recoil housing with angled vents, low-bore
 * shrouded barrel + slotted compensator, extended forward-raked 33-round mag
 * with brass rounds, continuous top rail + open-frame red-dot optic, laser box,
 * angled stubby foregrip, tubular folding skeleton stock, compass charm, and
 * Reference-exact Kriss S.V. counter-recoil SMG (`ARI` / `burulgan`) with
 * deep stepped Super-V recoil housing, vertical foregrip, forward-raked stick
 * magazine, hooded rectangular holographic sight centered at y = 0.104,
 * articulated folding `StockGroup` pivoted at (0.022, 0.018, 0.165), rear
 * angled frame loop, compass charm, and dual tactical gloved hands.
 */
export function createBurulganModel(tex: WeaponTexturePack): WeaponModelRig {
  const root = new THREE.Group();
  root.name = 'viewmodel-burulgan';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const bodyMat = makePolymerMat(0x262a2f, tex, 0.48, 0.12);
  const steelMat = makeMetalMat(0x1e2227, tex, 0.34, 0.86);
  const barrelSteelMat = makeMetalMat(0x2f363e, tex, 0.26, 0.92);
  const railSteelMat = makeMetalMat(0x3b434b, tex, 0.3, 0.88);
  const rubberMat = makePlainMat(0x16191c, 0.92, 0.04, 0.45);
  const boreMat = makePlainMat(0x050607, 0.98, 0.02, 0.08);
  const brassMat = makePlainMat(0xe0b452, 0.24, 0.92, 1.45);
  const copperMat = makePlainMat(0xba6f40, 0.26, 0.9, 1.35);
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x203036,
    emissive: 0x12080a,
    emissiveIntensity: 0.2,
    transparent: true,
    opacity: 0.32,
    roughness: 0.06,
    metalness: 0.92,
  });
  const reticleMat = createCollimatedReticleMaterial(tex.redDotReticleMap, 0xff3535, 2.35);
  mats.push(
    bodyMat,
    steelMat,
    barrelSteelMat,
    railSteelMat,
    rubberMat,
    boreMat,
    brassMat,
    copperMat,
    lensMat,
    reticleMat,
  );

  // Upper receiver shell & mid bridge
  addBeveledProfile(
    root,
    [
      [0.162, 0.056],
      [-0.312, 0.056],
      [-0.318, 0.012],
      [0.162, 0.012],
    ],
    0.048,
    0.0038,
    bodyMat,
    geos,
  );
  addBeveledProfile(
    root,
    [
      [0.162, 0.014],
      [-0.308, 0.014],
      [-0.308, -0.022],
      [-0.06, -0.022],
      [-0.03, -0.014],
      [0.162, -0.014],
    ],
    0.05,
    0.003,
    bodyMat,
    geos,
  );

  // Deep stepped Super-V recoil housing & forward shroud block
  addBeveledProfile(
    root,
    [
      [-0.072, -0.012],
      [-0.306, -0.012],
      [-0.306, -0.044],
      [-0.214, -0.044],
      [-0.172, -0.132],
      [-0.056, -0.132],
      [-0.042, -0.118],
      [-0.052, -0.02],
    ],
    0.05,
    0.004,
    bodyMat,
    geos,
  );
  addBeveledProfile(
    root,
    [
      [-0.204, -0.016],
      [-0.312, -0.016],
      [-0.312, -0.052],
      [-0.212, -0.052],
    ],
    0.046,
    0.0032,
    bodyMat,
    geos,
  );

  for (const side of [-1, 1] as const) {
    addBeveledProfile(
      root,
      [
        [-0.088, -0.036],
        [-0.146, -0.036],
        [-0.168, -0.108],
        [-0.102, -0.108],
      ],
      0.006,
      0.001,
      boreMat,
      geos,
      side * 0.0248,
    );
    const fLever = addBox(root, 0.006, 0.0065, 0.022, side * 0.029, 0.032, -0.012, railSteelMat, geos);
    fLever.rotation.x = -0.22;
  }

  // Right-side ejection recess & top Picatinny rail + BUIS
  addBox(root, 0.012, 0.019, 0.098, 0.0225, 0.026, -0.175, boreMat, geos);
  addBox(root, 0.009, 0.02, 0.015, 0.0275, 0.026, -0.122, steelMat, geos);
  addTopRail(root, 0.155, -0.308, 0.061, 0.038, railSteelMat, geos);
  addBox(root, 0.028, 0.013, 0.03, 0, 0.075, -0.276, steelMat, geos);
  addBox(root, 0.03, 0.013, 0.034, 0, 0.075, 0.088, steelMat, geos);

  // Molded pin bosses
  for (const [py, pz] of [
    [0.028, -0.258],
    [-0.026, -0.252],
    [0.028, 0.132],
    [-0.118, -0.156],
    [-0.118, -0.068],
  ] as const) {
    const pin = addCylinderZ(root, 0.0055, 0.0055, 0.058, 0, py, pz, railSteelMat, geos, 8);
    pin.rotation.y = Math.PI / 2;
  }

  // Left-side folding charging handle (boltGroup)
  const boltGroup = new THREE.Group();
  boltGroup.name = 'BoltGroup';
  boltGroup.position.set(-0.029, 0.028, -0.19);
  addBox(boltGroup, 0.01, 0.014, 0.062, 0, 0, 0, railSteelMat, geos);
  addBox(boltGroup, 0.02, 0.01, 0.012, -0.016, 0, -0.022, railSteelMat, geos);
  root.add(boltGroup);

  // Upper muzzle collar shroud + thin protruding dark-steel barrel
  addCylinderZ(root, 0.0155, 0.016, 0.036, 0, 0.034, -0.328, steelMat, geos, 16);
  addCylinderZ(root, 0.0082, 0.0092, 0.092, 0, -0.002, -0.348, barrelSteelMat, geos, 14);
  addCylinderZ(root, 0.0088, 0.0082, 0.01, 0, -0.002, -0.391, steelMat, geos, 14);

  // Handstop lip, lower rail & ribbed vertical foregrip
  addBeveledProfile(
    root,
    [
      [-0.284, -0.048],
      [-0.312, -0.048],
      [-0.306, -0.078],
      [-0.296, -0.078],
    ],
    0.022,
    0.0018,
    steelMat,
    geos,
  );
  addBox(root, 0.026, 0.01, 0.088, 0, -0.056, -0.25, railSteelMat, geos);
  const vfgGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.003, 0.0),
      new THREE.Vector2(0.0172, 0.003),
      new THREE.Vector2(0.0178, 0.016),
      new THREE.Vector2(0.0148, 0.032),
      new THREE.Vector2(0.0142, 0.062),
      new THREE.Vector2(0.0162, 0.084),
      new THREE.Vector2(0.0182, 0.094),
      new THREE.Vector2(0.003, 0.098),
    ],
    14,
  );
  geos.push(vfgGeo);
  const vfg = new THREE.Mesh(vfgGeo, rubberMat);
  vfg.position.set(0, -0.156, -0.248);
  root.add(vfg);

  // Extended stick magazine (magGroup.rotation.x = -0.19 matches ViewmodelRig; inner tilt adds -0.14)
  const magGroup = new THREE.Group();
  magGroup.name = 'MagGroup';
  magGroup.position.set(0, -0.118, -0.15);
  magGroup.rotation.x = -0.19;
  const magTilt = new THREE.Group();
  magTilt.rotation.x = -0.14;
  addBox(magTilt, 0.032, 0.198, 0.048, 0, -0.042, 0, steelMat, geos);
  for (let i = 0; i < 2; i++) {
    const cy = 0.056 - i * 0.012;
    addCylinderZ(magTilt, 0.0056, 0.0056, 0.028, i === 0 ? -0.004 : 0.004, cy, 0.003, brassMat, geos, 8);
    addCylinderZ(magTilt, 0.001, 0.0054, 0.012, i === 0 ? -0.004 : 0.004, cy, -0.016, copperMat, geos, 8);
  }
  addBox(magTilt, 0.036, 0.016, 0.056, 0, -0.144, 0, steelMat, geos);
  addBox(magTilt, 0.034, 0.007, 0.052, 0, -0.155, 0, rubberMat, geos);
  magGroup.add(magTilt);
  root.add(magGroup);

  // Pistol grip, side panels, trigger guard, trigger & rear angled frame loop
  addBeveledProfile(
    root,
    [
      [0.098, -0.012],
      [0.044, -0.012],
      [0.068, -0.128],
      [0.124, -0.118],
      [0.132, -0.092],
    ],
    0.036,
    0.004,
    bodyMat,
    geos,
  );
  for (const side of [-1, 1] as const) {
    addBeveledProfile(
      root,
      [
        [0.096, -0.026],
        [0.058, -0.026],
        [0.076, -0.106],
        [0.116, -0.098],
      ],
      0.006,
      0.0012,
      rubberMat,
      geos,
      side * 0.0175,
    );
  }
  addBox(root, 0.022, 0.01, 0.102, 0, -0.067, 0.005, bodyMat, geos);
  addBox(root, 0.01, 0.04, 0.014, 0, -0.035, 0.016, steelMat, geos);
  addBeveledProfile(
    root,
    [
      [-0.058, -0.122],
      [-0.024, -0.138],
      [0.074, -0.128],
      [0.07, -0.112],
      [-0.02, -0.12],
      [-0.046, -0.106],
    ],
    0.024,
    0.0024,
    bodyMat,
    geos,
  );

  // Hooded rectangular holographic optic sight (optical axis y = 0.104)
  addBox(root, 0.046, 0.014, 0.098, 0, 0.074, -0.068, steelMat, geos);
  addBox(root, 0.036, 0.022, 0.038, 0, 0.088, -0.104, steelMat, geos);
  addBox(root, 0.0065, 0.044, 0.048, -0.021, 0.106, -0.064, steelMat, geos);
  addBox(root, 0.0065, 0.044, 0.048, 0.021, 0.106, -0.064, steelMat, geos);
  addBox(root, 0.048, 0.009, 0.048, 0, 0.127, -0.064, steelMat, geos);
  const lensGeo = new THREE.PlaneGeometry(0.034, 0.034);
  geos.push(lensGeo);
  const lens = new THREE.Mesh(lensGeo, lensMat);
  lens.position.set(0, 0.104, -0.086);
  lens.rotation.x = 0.06;
  root.add(lens);
  const reticleGeo = new THREE.PlaneGeometry(0.03, 0.026);
  geos.push(reticleGeo);
  const reticle = new THREE.Mesh(reticleGeo, reticleMat);
  reticle.position.set(0, 0.104, -0.08);
  root.add(reticle);

  // Stationary rear hinge mount + articulated folding StockGroup pivoted EXACTLY at (0.022, 0.018, 0.165)
  addBox(root, 0.048, 0.062, 0.024, 0, 0.02, 0.162, steelMat, geos);
  const hingePinGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.058, 12);
  geos.push(hingePinGeo);
  const hingePin = new THREE.Mesh(hingePinGeo, railSteelMat);
  hingePin.position.set(0.022, 0.018, 0.165);
  root.add(hingePin);

  const stockGroup = new THREE.Group();
  stockGroup.name = 'StockGroup';
  stockGroup.position.set(0.022, 0.018, 0.165);
  addBox(stockGroup, 0.032, 0.042, 0.028, -0.008, 0.002, 0.012, steelMat, geos);
  addBeveledProfile(
    stockGroup,
    [
      [0.016, 0.024],
      [0.244, -0.018],
      [0.244, -0.042],
      [0.016, -0.002],
    ],
    0.024,
    0.0028,
    bodyMat,
    geos,
    -0.018,
  );
  addBeveledProfile(
    stockGroup,
    [
      [0.184, -0.024],
      [0.204, -0.028],
      [0.236, -0.142],
      [0.22, -0.142],
    ],
    0.016,
    0.002,
    bodyMat,
    geos,
    -0.018,
  );
  addBeveledProfile(
    stockGroup,
    [
      [0.236, -0.016],
      [0.252, -0.018],
      [0.242, -0.148],
      [0.222, -0.146],
    ],
    0.036,
    0.0026,
    steelMat,
    geos,
    -0.018,
  );
  addBeveledProfile(
    stockGroup,
    [
      [0.25, -0.018],
      [0.262, -0.02],
      [0.252, -0.146],
      [0.24, -0.148],
    ],
    0.04,
    0.0024,
    rubberMat,
    geos,
    -0.018,
  );
  root.add(stockGroup);

  // Golden 8-point compass charm
  const charmGroup = addCompassCharm(root, -0.036, 0.014, -0.08, tex, geos, mats);

  // Dual articulated tactical gloved hands (leftHandGroup exposed cleanly for dual-wield hide/reposition)
  const handsGroup = new THREE.Group();
  const rightHandGroup = addSculptedHand(
    handsGroup,
    0.014,
    -0.082,
    0.095,
    0.2,
    0.04,
    0,
    false,
    tex,
    geos,
    mats,
    true,
  );
  const leftHandGroup = addSculptedHand(
    handsGroup,
    -0.018,
    -0.118,
    -0.228,
    0.1,
    -0.2,
    -0.08,
    true,
    tex,
    geos,
    mats,
    true,
  );
  root.add(handsGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, -0.002, -0.398);
  root.add(muzzlePoint);

  const muzzleFlash = createTexturedMuzzleFlash(geos, mats, tex, 0.96, 'smg');
  muzzlePoint.add(muzzleFlash);

  return {
    root,
    magGroup,
    boltGroup,
    stockGroup,
    handsGroup,
    leftHandGroup,
    rightHandGroup,
    charmGroup,
    muzzlePoint,
    muzzleFlash,
    applySkin: (skin) => {
      bodyMat.color.setHex(skin.bodyHex);
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

/**
 * LEYLƏK: Sculpted heavy bolt-action long-range tactical sniper rifle.
 * Blocky machined receiver with continuous top Picatinny rail, under-barrel
 * skeletal carry bridge with 5 circular lightening cutouts (no top carry
 * handle), cylindrical free-float barrel shroud, deeply fluted heavy barrel,
 * cylindrical multi-baffle muzzle brake (3 transverse slots + 3x2 radial side
 * ports), oversized flared variable scope with reflective Glass_ScopeRear
 * ocular lens & 3 turrets, chunky round rear bolt shroud cap + teardrop bolt
 * knob, wide oval palm-shelf pistol grip rest, forward folding bipod,
 * twin-rod telescoping collapsible stock + rear monopod, compass charm, and
 * dual articulated gloved hands.
 */
export function createAwmModel(tex: WeaponTexturePack): WeaponModelRig {
  const rig = createLeylekModel(tex);
  rig.root.name = 'viewmodel-awm';
  rig.root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material;
    if (mat instanceof THREE.MeshStandardMaterial && mat.metalness < 0.5 && obj.name.toLowerCase().includes('body')) {
      mat.color.setHex(0x4c6b39);
    }
  });
  return rig;
}

export function createLeylekModel(tex: WeaponTexturePack): WeaponModelRig {
  const root = new THREE.Group();
  root.name = 'viewmodel-leylek';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // SkinBody_* ONLY on receiver shell, under-barrel skeletal carry bridge,
  // cheek riser, grip inlay, and scope main tube sleeve.
  const bodyMat = makePolymerMat(PALETTE.sea, tex, 0.42, 0.3);
  const steelMat = makeMetalMat(0x22272c, tex, 0.34, 0.86);
  const chromeMat = makeMetalMat(0x9aa6b0, tex, 0.18, 0.95);
  const rubberMat = makePlainMat(0x171a1d, 0.92, 0.04, 0.48);
  const boreMat = makePlainMat(0x050607, 0.98, 0.02, 0.12);
  const scopeFrontLensMat = new THREE.MeshStandardMaterial({
    color: 0x20b889,
    emissive: 0x0a4a38,
    emissiveIntensity: 0.46,
    transparent: true,
    opacity: 0.72,
    roughness: 0.05,
    metalness: 0.94,
    envMapIntensity: 1.5,
  });
  const scopeRearLensMat = new THREE.MeshStandardMaterial({
    color: 0x26323a,
    emissive: 0x0b161d,
    emissiveIntensity: 0.28,
    transparent: true,
    opacity: 0.88,
    roughness: 0.06,
    metalness: 0.96,
    envMapIntensity: 1.75,
  });
  mats.push(bodyMat, steelMat, chromeMat, rubberMat, boreMat, scopeFrontLensMat, scopeRearLensMat);

  // 1. Blocky machined tactical receiver chassis (SkinBody_*) + side relief & top rail
  addBeveledProfile(
    root,
    [
      [0.112, 0.05],
      [-0.268, 0.05],
      [-0.268, -0.046],
      [-0.195, -0.054],
      [-0.08, -0.054],
      [-0.068, -0.046],
      [0.112, -0.046],
    ],
    0.076,
    0.0052,
    bodyMat,
    geos,
  );
  // Left-side stepped bolt-stop plate visible in FPS view
  addBox(root, 0.016, 0.042, 0.098, -0.041, 0.002, 0.032, bodyMat, geos);
  // Right-side ejection port cavity + horizontal chassis flutes + bottom rail strip
  addBox(root, 0.03, 0.032, 0.148, 0.028, 0.024, -0.035, boreMat, geos);
  for (let i = 0; i < 3; i++) {
    addBox(root, 0.006, 0.011, 0.064, -0.039, -0.018, -0.205 + i * 0.088, boreMat, geos);
    addBox(root, 0.006, 0.011, 0.064, 0.039, -0.018, -0.205 + i * 0.088, boreMat, geos);
  }
  addBox(root, 0.079, 0.0085, 0.34, 0, -0.034, -0.078, steelMat, geos);
  // Stepped front receiver barrel-nut collar bridging into cylindrical free-float shroud
  addCylinderZ(root, 0.043, 0.041, 0.044, 0, 0.016, -0.286, steelMat, geos, 18);
  // Full-length uninterrupted milled top Picatinny rail directly under the scope
  addTopRail(root, 0.1, -0.292, 0.056, 0.042, steelMat, geos);

  // 2. Iconic CheyTac M200 under-barrel skeletal carry bridge (NO top carry handle!)
  //    Lower horizontal beam with 5 circular lightening cutouts + open carry window + front gusset hole
  const makeHoleCircle = (cz: number, cy: number, r: number, segs = 12): THREE.Path => {
    const p = new THREE.Path();
    for (let i = 0; i < segs; i++) {
      const a = -(i * Math.PI * 2) / segs;
      const hx = -(cz + Math.cos(a) * r);
      const hy = cy + Math.sin(a) * r;
      if (i === 0) p.moveTo(hx, hy);
      else p.lineTo(hx, hy);
    }
    p.closePath();
    return p;
  };
  const bridgeShape = new THREE.Shape();
  bridgeShape.moveTo(0.22, -0.016);
  bridgeShape.lineTo(0.59, -0.016);
  bridgeShape.lineTo(0.59, -0.066);
  bridgeShape.lineTo(0.515, -0.095);
  bridgeShape.lineTo(0.236, -0.095);
  bridgeShape.lineTo(0.22, -0.078);
  bridgeShape.closePath();

  const windowHole = new THREE.Path();
  windowHole.moveTo(0.264, -0.022);
  windowHole.lineTo(0.494, -0.022);
  windowHole.lineTo(0.494, -0.061);
  windowHole.lineTo(0.264, -0.061);
  windowHole.closePath();
  bridgeShape.holes.push(windowHole);
  bridgeShape.holes.push(makeHoleCircle(-0.548, -0.046, 0.0078, 10));
  for (let i = 0; i < 5; i++) {
    bridgeShape.holes.push(makeHoleCircle(-0.28 - i * 0.05, -0.0785, 0.0092, 10));
  }
  const bridgeGeo = new THREE.ExtrudeGeometry(bridgeShape, {
    depth: 0.0344,
    bevelEnabled: true,
    bevelThickness: 0.0028,
    bevelSize: 0.0028,
    bevelSegments: 2,
    curveSegments: 6,
  });
  bridgeGeo.translate(0, 0, -0.0172);
  bridgeGeo.rotateY(Math.PI / 2);
  bridgeGeo.computeVertexNormals();
  geos.push(bridgeGeo);
  const bridgeMesh = new THREE.Mesh(bridgeGeo, bodyMat);
  bridgeMesh.name = 'SkinBody_UnderBridge';
  root.add(bridgeMesh);
  addBox(root, 0.016, 0.02, 0.01, 0, -0.102, -0.228, steelMat, geos);

  // 3. Cylindrical free-float barrel shroud (dark matte parkerized steel)
  addCylinderZ(root, 0.0355, 0.033, 0.37, 0, 0.016, -0.47, steelMat, geos, 18);
  addCylinderZ(root, 0.039, 0.039, 0.018, 0, 0.016, -0.415, steelMat, geos, 16);
  addCylinderZ(root, 0.0385, 0.0385, 0.018, 0, 0.016, -0.578, steelMat, geos, 16);
  addBox(root, 0.068, 0.046, 0.056, 0, 0.014, -0.635, steelMat, geos);
  addBox(root, 0.028, 0.015, 0.052, 0, 0.047, -0.635, steelMat, geos);

  // 4. Chunky round rear bolt shroud cap + proud top cocking lug (prominent in FPS view)
  addCylinderZ(root, 0.0295, 0.0285, 0.048, 0, 0.018, 0.132, steelMat, geos, 20);
  addCylinderZ(root, 0.0265, 0.025, 0.01, 0, 0.018, 0.159, steelMat, geos, 18);
  addCylinderZ(root, 0.009, 0.009, 0.004, 0, 0.018, 0.163, boreMat, geos, 12);
  addBox(root, 0.018, 0.022, 0.036, 0, 0.046, 0.128, steelMat, geos);

  // 5. Twin-rod telescoping collapsible skeleton stock + contoured cheek riser + rear monopod
  addBox(root, 0.068, 0.09, 0.046, 0, -0.008, 0.134, steelMat, geos);
  addCylinderZ(root, 0.0095, 0.0095, 0.295, -0.029, -0.028, 0.282, steelMat, geos, 12);
  addCylinderZ(root, 0.0095, 0.0095, 0.295, 0.029, -0.028, 0.282, steelMat, geos, 12);
  for (let i = 0; i < 4; i++) {
    addCylinderZ(root, 0.0114, 0.0114, 0.006, -0.029, -0.028, 0.21 + i * 0.045, chromeMat, geos, 8);
    addCylinderZ(root, 0.0114, 0.0114, 0.006, 0.029, -0.028, 0.21 + i * 0.045, chromeMat, geos, 8);
  }
  addBeveledProfile(
    root,
    [
      [0.258, 0.036],
      [0.424, 0.036],
      [0.424, -0.088],
      [0.348, -0.088],
      [0.348, -0.056],
      [0.394, -0.056],
      [0.394, 0.008],
      [0.258, 0.008],
    ],
    0.054,
    0.004,
    bodyMat,
    geos,
  );
  addBox(root, 0.06, 0.146, 0.022, 0, -0.024, 0.426, steelMat, geos);
  addBox(root, 0.064, 0.144, 0.02, 0, -0.024, 0.444, rubberMat, geos);
  for (let i = 0; i < 6; i++) {
    addBox(root, 0.056, 0.007, 0.006, 0, -0.078 + i * 0.022, 0.454, steelMat, geos);
  }
  const monopodMountGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.022, 10);
  geos.push(monopodMountGeo);
  const monopodMount = new THREE.Mesh(monopodMountGeo, steelMat);
  monopodMount.position.set(0, -0.092, 0.388);
  root.add(monopodMount);
  const monopodShaftGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.044, 10);
  geos.push(monopodShaftGeo);
  const monopodShaft = new THREE.Mesh(monopodShaftGeo, steelMat);
  monopodShaft.position.set(0, -0.114, 0.388);
  root.add(monopodShaft);
  addBox(root, 0.028, 0.012, 0.028, 0, -0.136, 0.388, rubberMat, geos);

  // 6. Ergonomic pistol grip with SkinBody_* inlay + wide oval palm-shelf heel rest
  addBeveledProfile(
    root,
    [
      [0.094, -0.042],
      [0.044, -0.042],
      [0.072, -0.15],
      [0.122, -0.15],
      [0.118, -0.118],
      [0.104, -0.084],
    ],
    0.04,
    0.0045,
    rubberMat,
    geos,
  );
  addBeveledProfile(
    root,
    [
      [0.092, -0.056],
      [0.056, -0.056],
      [0.08, -0.136],
      [0.108, -0.136],
    ],
    0.044,
    0.002,
    bodyMat,
    geos,
  );
  // Iconic wide oval palm-shelf heel rest flange (~0.056 x 0.018 x 0.082)
  const shelfShape = new THREE.Shape();
  shelfShape.absellipse(0, 0, 0.028, 0.041, 0, Math.PI * 2, false, 0);
  const shelfGeo = new THREE.ExtrudeGeometry(shelfShape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.0025,
    bevelSegments: 2,
    curveSegments: 16,
  });
  shelfGeo.rotateX(Math.PI / 2);
  shelfGeo.translate(0, 0.007, 0);
  shelfGeo.computeVertexNormals();
  geos.push(shelfGeo);
  const shelfMesh = new THREE.Mesh(shelfGeo, rubberMat);
  shelfMesh.position.set(0, -0.155, 0.104);
  root.add(shelfMesh);

  addBox(root, 0.024, 0.01, 0.088, 0, -0.072, 0.006, steelMat, geos);
  addBox(root, 0.024, 0.032, 0.01, 0, -0.058, -0.034, steelMat, geos);
  addBox(root, 0.011, 0.025, 0.01, 0, -0.054, 0.012, chromeMat, geos);

  // 7. Forward-folded front bipod legs mounted under shroud front (clear of left hand)
  addBox(root, 0.068, 0.028, 0.044, 0, -0.036, -0.625, steelMat, geos);
  for (const side of [-1, 1] as const) {
    const leg = addCylinderZ(
      root,
      0.0102,
      0.0102,
      0.228,
      side * 0.048,
      -0.064,
      -0.735,
      steelMat,
      geos,
      10,
    );
    leg.rotation.y = side * 0.065;
    leg.rotation.x = -0.13;
    for (let i = 0; i < 3; i++) {
      const t = (i + 1) / 4;
      addCylinderZ(
        root,
        0.0135,
        0.0135,
        0.011,
        side * (0.044 + t * 0.012),
        -0.049 - t * 0.029,
        -0.635 - t * 0.21,
        steelMat,
        geos,
        10,
      );
    }
    addBox(root, 0.024, 0.014, 0.032, side * 0.056, -0.08, -0.848, rubberMat, geos);
  }

  // 8. Long deeply fluted heavy barrel (8 axial flutes) + massive cylindrical multi-baffle brake
  addCylinderZ(root, 0.0245, 0.019, 0.48, 0, 0.016, -0.87, steelMat, geos, 20);
  addCylinderZ(root, 0.026, 0.0235, 0.052, 0, 0.016, -0.775, steelMat, geos, 16);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const rib = addBox(
      root,
      0.0048,
      0.0096,
      0.295,
      Math.cos(a) * 0.0205,
      0.016 + Math.sin(a) * 0.0205,
      -0.945,
      steelMat,
      geos,
    );
    rib.rotation.z = a + Math.PI / 2;
  }

  // Massive cylindrical multi-baffle muzzle brake: 3 transverse baffle slots + 3x2 radial side ports
  addCylinderZ(root, 0.024, 0.024, 0.03, 0, 0.016, -1.098, steelMat, geos, 16);
  addCylinderZ(root, 0.0282, 0.0282, 0.146, 0, 0.016, -1.182, steelMat, geos, 20);
  for (let i = 0; i < 3; i++) {
    const sz = -1.124 - i * 0.028;
    addCylinderZ(root, 0.0286, 0.0286, 0.011, 0, 0.016, sz, boreMat, geos, 16, true);
    addCylinderZ(root, 0.0298, 0.0298, 0.009, 0, 0.016, sz - 0.012, steelMat, geos, 18);
  }
  const sidePortGeo = new THREE.CircleGeometry(0.0044, 8);
  sidePortGeo.rotateY(Math.PI / 2);
  geos.push(sidePortGeo);
  for (const side of [-1, 1] as const) {
    for (let c = 0; c < 3; c++) {
      const pz = -1.202 - c * 0.016;
      for (let r = 0; r < 2; r++) {
        const py = 0.016 + (r === 0 ? 0.0075 : -0.0075);
        const port = new THREE.Mesh(sidePortGeo, boreMat);
        port.position.set(side * 0.0285, py, pz);
        if (side < 0) port.rotation.y = Math.PI;
        root.add(port);
      }
    }
  }
  addCylinderZ(root, 0.0285, 0.0265, 0.008, 0, 0.016, -1.252, steelMat, geos, 18);
  const boreDiskGeo = new THREE.CircleGeometry(0.0155, 14);
  boreDiskGeo.rotateY(Math.PI);
  geos.push(boreDiskGeo);
  const boreDisk = new THREE.Mesh(boreDiskGeo, boreMat);
  boreDisk.position.set(0, 0.016, -1.2565);
  root.add(boreDisk);

  // 9. Fluted chrome bolt + angled lever + chunky teardrop knob (BoltGroup pivot exact: 0, 0.022, -0.01)
  const boltGroup = new THREE.Group();
  boltGroup.name = 'BoltGroup';
  boltGroup.position.set(0, 0.022, -0.01);
  addCylinderZ(boltGroup, 0.0168, 0.0168, 0.225, 0, 0, 0, chromeMat, geos, 16);
  addCylinderZ(boltGroup, 0.0205, 0.0205, 0.018, 0, 0, 0.102, steelMat, geos, 14);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const bf = addBox(
      boltGroup,
      0.0028,
      0.0028,
      0.165,
      Math.cos(a) * 0.0162,
      Math.sin(a) * 0.0162,
      -0.01,
      steelMat,
      geos,
    );
    bf.rotation.z = a;
  }
  const lever = addBox(boltGroup, 0.082, 0.0145, 0.0145, 0.045, -0.012, 0.056, steelMat, geos);
  lever.rotation.z = -0.36;
  const knobGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.004, 0.0),
      new THREE.Vector2(0.0095, 0.008),
      new THREE.Vector2(0.0175, 0.024),
      new THREE.Vector2(0.0212, 0.038),
      new THREE.Vector2(0.0155, 0.054),
      new THREE.Vector2(0.002, 0.06),
    ],
    12,
  );
  geos.push(knobGeo);
  const knob = new THREE.Mesh(knobGeo, chromeMat);
  knob.position.set(0.082, -0.028, 0.056);
  knob.rotation.z = -0.4;
  boltGroup.add(knob);
  root.add(boltGroup);

  // 10. Large straight detachable 5-round steel box magazine (MagGroup)
  const magGroup = new THREE.Group();
  magGroup.name = 'MagGroup';
  magGroup.position.set(0, -0.088, -0.14);
  addBox(magGroup, 0.054, 0.128, 0.118, 0, 0, 0, steelMat, geos);
  for (let i = 0; i < 4; i++) {
    addBox(magGroup, 0.058, 0.09, 0.007, 0, 0.002, -0.038 + i * 0.025, rubberMat, geos);
  }
  addBox(magGroup, 0.06, 0.02, 0.124, 0, -0.06, 0, steelMat, geos);
  root.add(magGroup);
  addBox(root, 0.026, 0.03, 0.012, 0, -0.068, -0.072, steelMat, geos);

  // 11. Oversized flared variable telescopic scope (optical centerline EXACTLY at y = 0.112)
  addBox(root, 0.044, 0.016, 0.242, 0, 0.064, -0.115, steelMat, geos);
  addBox(root, 0.048, 0.056, 0.03, 0, 0.084, -0.025, steelMat, geos);
  addBox(root, 0.048, 0.056, 0.03, 0, 0.084, -0.205, steelMat, geos);
  addCylinderZ(root, 0.024, 0.024, 0.275, 0, 0.112, -0.132, steelMat, geos, 18);
  addCylinderZ(root, 0.0256, 0.0256, 0.044, 0, 0.112, -0.068, bodyMat, geos, 16);
  addCylinderZ(root, 0.0256, 0.0256, 0.042, 0, 0.112, -0.165, bodyMat, geos, 16);

  // Wide flared ocular bell facing viewer + recessed dark backing + Glass_ScopeRear (+Z normal)
  // Metal_ScopeOcularBell ends at z = +0.092; backing sits at +0.0925 and Glass_ScopeRear at +0.0942.
  addCylinderZ(root, 0.0365, 0.024, 0.088, 0, 0.112, 0.048, steelMat, geos, 20);
  addCylinderZ(root, 0.0378, 0.0378, 0.016, 0, 0.112, 0.094, steelMat, geos, 20, true);
  const ocularLipGeo = new THREE.TorusGeometry(0.0362, 0.0024, 6, 20);
  geos.push(ocularLipGeo);
  const ocularLip = new THREE.Mesh(ocularLipGeo, steelMat);
  ocularLip.position.set(0, 0.112, 0.101);
  root.add(ocularLip);
  addCylinderZ(root, 0.0345, 0.0345, 0.018, 0, 0.112, 0.093, boreMat, geos, 18, true);
  const rearBackingGeo = new THREE.CircleGeometry(0.0348, 20);
  geos.push(rearBackingGeo);
  const rearBackingMesh = new THREE.Mesh(rearBackingGeo, boreMat);
  rearBackingMesh.position.set(0, 0.112, 0.0925);
  root.add(rearBackingMesh);
  const rearLensGeo = new THREE.CircleGeometry(0.0328, 20);
  geos.push(rearLensGeo);
  const rearLensMesh = new THREE.Mesh(rearLensGeo, scopeRearLensMat);
  rearLensMesh.name = 'Glass_ScopeRear';
  rearLensMesh.position.set(0, 0.112, 0.0942);
  root.add(rearLensMesh);

  // Flared objective bell + sunshade + coated Glass_ScopeFront objective lens
  addCylinderZ(root, 0.024, 0.0378, 0.132, 0, 0.112, -0.335, steelMat, geos, 20);
  addCylinderZ(root, 0.0378, 0.0385, 0.082, 0, 0.112, -0.442, steelMat, geos, 20, true);
  addCylinderZ(root, 0.0355, 0.0355, 0.078, 0, 0.112, -0.44, boreMat, geos, 16, true);
  addCylinderZ(root, 0.033, 0.033, 0.008, 0, 0.112, -0.405, scopeFrontLensMat, geos, 18);

  const throwLever = addBox(root, 0.008, 0.026, 0.01, 0.027, 0.132, 0.006, steelMat, geos);
  throwLever.rotation.z = -0.68;

  // Tall knurled elevation, windage, and parallax turrets
  const tUp = new THREE.CylinderGeometry(0.0158, 0.0158, 0.034, 14);
  geos.push(tUp);
  const tUpMesh = new THREE.Mesh(tUp, steelMat);
  tUpMesh.position.set(0, 0.146, -0.115);
  root.add(tUpMesh);
  const tSideGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.03, 12);
  tSideGeo.rotateZ(Math.PI / 2);
  geos.push(tSideGeo);
  const tRight = new THREE.Mesh(tSideGeo, steelMat);
  tRight.position.set(0.037, 0.112, -0.115);
  const tLeft = new THREE.Mesh(tSideGeo, steelMat);
  tLeft.position.set(-0.037, 0.112, -0.115);
  root.add(tRight, tLeft);

  // Golden 8-point compass charm
  const charmGroup = addCompassCharm(root, -0.048, 0.016, -0.11, tex, geos, mats);

  // Articulated gloved tactical hands (left hand cups under-barrel carry bridge, clear of bipod)
  const handsGroup = new THREE.Group();
  const rightHandGroup = addSculptedHand(
    handsGroup,
    0.014,
    -0.102,
    0.106,
    0.16,
    0.04,
    0,
    false,
    tex,
    geos,
    mats,
  );
  const leftHandGroup = addSculptedHand(
    handsGroup,
    -0.022,
    -0.058,
    -0.39,
    0.06,
    -0.24,
    -0.1,
    true,
    tex,
    geos,
    mats,
  );
  root.add(handsGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'MuzzlePoint';
  muzzlePoint.position.set(0, 0.016, -1.255);
  root.add(muzzlePoint);

  const muzzleFlash = createTexturedMuzzleFlash(geos, mats, tex, 1.95, 'brake');
  muzzlePoint.add(muzzleFlash);

  return {
    root,
    magGroup,
    boltGroup,
    handsGroup,
    leftHandGroup,
    rightHandGroup,
    charmGroup,
    muzzlePoint,
    muzzleFlash,
    applySkin: (skin) => {
      bodyMat.color.setHex(skin.bodyHex);
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

/**
 * ÇAXMAQ: Sculpted tactical semi-auto sidearm pistol with tritium 3-dot sights.
 */
export function createCaxmaqModel(tex: WeaponTexturePack): WeaponModelRig {
  const root = new THREE.Group();
  root.name = 'viewmodel-caxmaq';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const steelMat = makeMetalMat(0x282e33, tex, 0.34, 0.84);
  const detailMat = makeMetalMat(PALETTE.rust, tex, 0.38, 0.65);
  const bodyMat = makePolymerMat(PALETTE.saltWhite, tex, 0.56, 0.12);
  const accentMat = makePlainMat(PALETTE.signalYellow, 0.34, 0.28, 1.1);
  const sightDotMat = new THREE.MeshStandardMaterial({
    color: 0x62f2df,
    emissive: 0x62f2df,
    emissiveIntensity: 1.9,
    roughness: 0.25,
    metalness: 0.0,
    toneMapped: false,
  });
  mats.push(steelMat, detailMat, bodyMat, accentMat, sightDotMat);

  addBox(root, 0.042, 0.04, 0.245, 0, -0.012, -0.085, steelMat, geos);
  const grip = addBox(root, 0.038, 0.142, 0.06, 0, -0.09, 0.01, steelMat, geos);
  grip.rotation.x = 0.22;
  const inlay = addBox(root, 0.042, 0.096, 0.04, 0, -0.086, 0.01, bodyMat, geos);
  inlay.rotation.x = 0.22;
  addBox(root, 0.02, 0.01, 0.066, 0, -0.052, -0.06, steelMat, geos);

  const boltGroup = new THREE.Group();
  boltGroup.position.set(0, 0.026, -0.09);
  addBeveledProfile(
    boltGroup,
    [
      [0.125, -0.02],
      [0.125, 0.02],
      [-0.128, 0.02],
      [-0.132, -0.02],
    ],
    0.046,
    0.004,
    detailMat,
    geos,
  );
  // Tritium 3-dot iron sights
  addBox(boltGroup, 0.008, 0.014, 0.012, 0, 0.026, -0.114, steelMat, geos);
  addBox(boltGroup, 0.0045, 0.0045, 0.004, 0, 0.028, -0.108, sightDotMat, geos);
  addBox(boltGroup, 0.03, 0.014, 0.012, 0, 0.026, 0.112, steelMat, geos);
  addBox(boltGroup, 0.0045, 0.0045, 0.004, -0.009, 0.028, 0.118, sightDotMat, geos);
  addBox(boltGroup, 0.0045, 0.0045, 0.004, 0.009, 0.028, 0.118, sightDotMat, geos);
  root.add(boltGroup);

  const magGroup = new THREE.Group();
  magGroup.position.set(0, -0.11, 0.015);
  addBox(magGroup, 0.032, 0.11, 0.048, 0, 0, 0, steelMat, geos);
  addBox(magGroup, 0.036, 0.018, 0.054, 0, -0.056, 0, accentMat, geos);
  root.add(magGroup);

  const handsGroup = new THREE.Group();
  const rightHandGroup = addSculptedHand(
    handsGroup,
    0.012,
    -0.102,
    0.04,
    0.18,
    0.05,
    0,
    false,
    tex,
    geos,
    mats,
  );
  root.add(handsGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.026, -0.25);
  root.add(muzzlePoint);

  const muzzleFlash = createTexturedMuzzleFlash(geos, mats, tex, 0.72, 'smg');
  muzzlePoint.add(muzzleFlash);

  return {
    root,
    magGroup,
    boltGroup,
    handsGroup,
    rightHandGroup,
    charmGroup: null,
    muzzlePoint,
    muzzleFlash,
    applySkin: (skin) => {
      bodyMat.color.setHex(skin.bodyHex);
      detailMat.color.setHex(skin.detailHex);
      accentMat.color.setHex(skin.accentHex);
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

interface KukriStation {
  readonly zS: number;
  readonly yS: number;
  readonly zR: number;
  readonly yR: number;
  readonly zE: number;
  readonly yE: number;
  readonly tS: number;
  readonly tR: number;
  readonly tE: number;
  readonly hasEdge: boolean;
}

function buildProceduralKukriBlade(stations: readonly KukriStation[]): {
  flatGeo: THREE.BufferGeometry;
  edgeGeo: THREE.BufferGeometry;
} {
  const flatPos: number[] = [];
  const flatUv: number[] = [];
  const edgePos: number[] = [];
  const edgeUv: number[] = [];

  const pushTri = (
    posArr: number[],
    uvArr: number[],
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
  ) => {
    posArr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    uvArr.push(a[2] * -3.5, a[1] * 3.5, b[2] * -3.5, b[1] * 3.5, c[2] * -3.5, c[1] * 3.5);
  };

  for (let i = 0; i < stations.length - 1; i++) {
    const s0 = stations[i];
    const s1 = stations[i + 1];
    const SR0: [number, number, number] = [s0.tS * 0.5, s0.yS, s0.zS];
    const SL0: [number, number, number] = [-s0.tS * 0.5, s0.yS, s0.zS];
    const RR0: [number, number, number] = [s0.tR * 0.5, s0.yR, s0.zR];
    const RL0: [number, number, number] = [-s0.tR * 0.5, s0.yR, s0.zR];
    const SR1: [number, number, number] = [s1.tS * 0.5, s1.yS, s1.zS];
    const SL1: [number, number, number] = [-s1.tS * 0.5, s1.yS, s1.zS];
    const RR1: [number, number, number] = [s1.tR * 0.5, s1.yR, s1.zR];
    const RL1: [number, number, number] = [-s1.tR * 0.5, s1.yR, s1.zR];

    pushTri(flatPos, flatUv, SR0, SR1, RR1);
    pushTri(flatPos, flatUv, SR0, RR1, RR0);
    pushTri(flatPos, flatUv, SL0, RL1, SL1);
    pushTri(flatPos, flatUv, SL0, RL0, RL1);
    pushTri(flatPos, flatUv, SL0, SL1, SR1);
    pushTri(flatPos, flatUv, SL0, SR1, SR0);

    if (s0.hasEdge && s1.hasEdge) {
      const ER0: [number, number, number] = [s0.tE * 0.5, s0.yE, s0.zE];
      const EL0: [number, number, number] = [-s0.tE * 0.5, s0.yE, s0.zE];
      const ER1: [number, number, number] = [s1.tE * 0.5, s1.yE, s1.zE];
      const EL1: [number, number, number] = [-s1.tE * 0.5, s1.yE, s1.zE];
      pushTri(edgePos, edgeUv, RR0, RR1, ER1);
      pushTri(edgePos, edgeUv, RR0, ER1, ER0);
      pushTri(edgePos, edgeUv, RL0, EL1, RL1);
      pushTri(edgePos, edgeUv, RL0, EL0, EL1);
      pushTri(edgePos, edgeUv, EL0, ER1, EL1);
      pushTri(edgePos, edgeUv, EL0, ER0, ER1);
    } else {
      pushTri(flatPos, flatUv, RL0, RR1, RL1);
      pushTri(flatPos, flatUv, RL0, RR0, RR1);
    }
  }

  const f = stations[0];
  pushTri(flatPos, flatUv, [-f.tS * 0.5, f.yS, f.zS], [f.tS * 0.5, f.yS, f.zS], [f.tR * 0.5, f.yR, f.zR]);
  pushTri(flatPos, flatUv, [-f.tS * 0.5, f.yS, f.zS], [f.tR * 0.5, f.yR, f.zR], [-f.tR * 0.5, f.yR, f.zR]);

  const flatGeo = new THREE.BufferGeometry();
  flatGeo.setAttribute('position', new THREE.Float32BufferAttribute(flatPos, 3));
  flatGeo.setAttribute('uv', new THREE.Float32BufferAttribute(flatUv, 2));
  flatGeo.computeVertexNormals();

  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
  edgeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(edgeUv, 2));
  edgeGeo.computeVertexNormals();

  return { flatGeo, edgeGeo };
}

/**
 * QARMAQ: Curved tactical Kukri machete with lofted forged steel blade flat,
 * bright honed cutting edge bevel, stepped spine ridge + fuller + jimping
 * notches, angled brass bolster, paracord-wrapped handle with butt-cap and
 * lanyard loop, and two-handed fingerless gloved tactical guard hands.
 */
export function createQarmaqModel(tex: WeaponTexturePack): WeaponModelRig {
  const root = new THREE.Group();
  root.name = 'viewmodel-qarmaq';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const bladeFlatMat = makeMetalMat(0x4f565d, tex, 0.36, 0.62);
  const honedEdgeMat = makePlainMat(0xe2e8ee, 0.16, 0.94, 1.65);
  const gunmetalMat = makeMetalMat(0x282e34, tex, 0.32, 0.88);
  const brassMat = makePlainMat(0xc99a46, 0.25, 0.92, 1.5);
  const cordUnderMat = makePlainMat(0x1a1d1f, 0.92, 0.04, 0.45);
  const cordWrapMat = makePolymerMat(0x9b9178, tex, 0.78, 0.08);
  const grooveMat = makePlainMat(0x14171a, 0.96, 0.02, 0.15);
  mats.push(bladeFlatMat, honedEdgeMat, gunmetalMat, brassMat, cordUnderMat, cordWrapMat, grooveMat);

  const { flatGeo, edgeGeo } = buildProceduralKukriBlade([
    { zS: -0.016, yS: -0.032, zR: -0.016, yR: -0.002, zE: -0.016, yE: -0.002, tS: 0.0092, tR: 0.0056, tE: 0.0008, hasEdge: false },
    { zS: -0.036, yS: -0.035, zR: -0.036, yR: -0.004, zE: -0.036, yE: 0.001, tS: 0.0092, tR: 0.0054, tE: 0.0008, hasEdge: true },
    { zS: -0.072, yS: -0.037, zR: -0.072, yR: -0.005, zE: -0.074, yE: 0.002, tS: 0.009, tR: 0.0052, tE: 0.0007, hasEdge: true },
    { zS: -0.118, yS: -0.034, zR: -0.116, yR: 0.003, zE: -0.12, yE: 0.012, tS: 0.0088, tR: 0.005, tE: 0.0007, hasEdge: true },
    { zS: -0.172, yS: -0.024, zR: -0.164, yR: 0.021, zE: -0.17, yE: 0.031, tS: 0.0084, tR: 0.0048, tE: 0.0006, hasEdge: true },
    { zS: -0.228, yS: 0.01, zR: -0.214, yR: 0.056, zE: -0.224, yE: 0.068, tS: 0.0078, tR: 0.0044, tE: 0.0006, hasEdge: true },
    { zS: -0.282, yS: 0.054, zR: -0.264, yR: 0.095, zE: -0.276, yE: 0.107, tS: 0.0068, tR: 0.0038, tE: 0.0006, hasEdge: true },
    { zS: -0.334, yS: 0.102, zR: -0.32, yR: 0.126, zE: -0.33, yE: 0.136, tS: 0.005, tR: 0.0028, tE: 0.0005, hasEdge: true },
    { zS: -0.382, yS: 0.15, zR: -0.38, yR: 0.151, zE: -0.383, yE: 0.152, tS: 0.0008, tR: 0.0006, tE: 0.0004, hasEdge: true },
  ]);
  geos.push(flatGeo, edgeGeo);
  root.add(new THREE.Mesh(flatGeo, bladeFlatMat));
  root.add(new THREE.Mesh(edgeGeo, honedEdgeMat));

  // Stepped spine ridge, fuller groove & 14 jimping notches
  addBeveledProfile(
    root,
    [
      [-0.02, -0.029],
      [-0.12, -0.031],
      [-0.172, -0.021],
      [-0.22, 0.008],
      [-0.214, 0.014],
      [-0.168, -0.014],
      [-0.118, -0.024],
      [-0.02, -0.022],
    ],
    0.0108,
    0.001,
    gunmetalMat,
    geos,
  );
  for (const side of [-1, 1] as const) {
    addBeveledProfile(
      root,
      [
        [-0.03, -0.021],
        [-0.118, -0.023],
        [-0.168, -0.013],
        [-0.21, 0.014],
        [-0.207, 0.017],
        [-0.166, -0.009],
        [-0.117, -0.019],
        [-0.03, -0.017],
      ],
      0.0022,
      0.0004,
      grooveMat,
      geos,
      side * 0.0048,
    );
  }
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const jz = -0.038 - t * 0.122;
    const jy = t < 0.65 ? -0.0355 + t * 0.002 : -0.034 + (t - 0.65) * 0.024;
    const notch = addBox(root, 0.0114, 0.0032, 0.004, 0, jy, jz, honedEdgeMat, geos);
    notch.rotation.x = t < 0.65 ? -0.04 : -0.22;
  }

  // Angled brass bolster collar & guard lip
  addBeveledProfile(
    root,
    [
      [0.012, -0.038],
      [-0.02, -0.035],
      [-0.022, 0.006],
      [0.008, 0.004],
    ],
    0.024,
    0.0032,
    brassMat,
    geos,
  );
  addBox(root, 0.026, 0.046, 0.008, 0, -0.015, -0.02, gunmetalMat, geos);

  // Contoured paracord-wrapped handle (~0.132 m) + butt-cap + lanyard ring
  const handleGeo = new THREE.CapsuleGeometry(0.0185, 0.112, 6, 14);
  handleGeo.rotateX(Math.PI / 2 + 0.32);
  handleGeo.scale(0.76, 1.0, 1.18);
  geos.push(handleGeo);
  const handle = new THREE.Mesh(handleGeo, cordUnderMat);
  handle.position.set(0, -0.036, 0.068);
  root.add(handle);

  for (let i = 0; i < 8; i++) {
    const t = i / 7;
    const pz = 0.018 + t * 0.104;
    const py = -0.019 - t * 0.035;
    const swell = 1.0 + Math.sin(t * Math.PI) * 0.08 + (t > 0.78 ? (t - 0.78) * 0.6 : 0);
    const bandA = new THREE.TorusGeometry(0.0198 * swell, 0.0028, 4, 10);
    bandA.scale(0.82, 1.05, 1.0);
    bandA.rotateX(0.32 + 0.36);
    bandA.rotateY(0.18);
    bandA.translate(0, py, pz);
    geos.push(bandA);
    root.add(new THREE.Mesh(bandA, cordWrapMat));

    const bandB = new THREE.TorusGeometry(0.0198 * swell, 0.0028, 4, 10);
    bandB.scale(0.82, 1.05, 1.0);
    bandB.rotateX(0.32 - 0.36);
    bandB.rotateY(-0.18);
    bandB.translate(0, py, pz);
    geos.push(bandB);
    root.add(new THREE.Mesh(bandB, cordWrapMat));
  }

  const buttGeo = new THREE.CylinderGeometry(0.019, 0.024, 0.022, 12);
  buttGeo.rotateX(Math.PI / 2 + 0.32);
  buttGeo.scale(0.84, 1.12, 1.0);
  geos.push(buttGeo);
  const butt = new THREE.Mesh(buttGeo, gunmetalMat);
  butt.position.set(0, -0.058, 0.132);
  root.add(butt);

  const lanyardGeo = new THREE.TorusGeometry(0.012, 0.0028, 6, 14);
  geos.push(lanyardGeo);
  const lanyard = new THREE.Mesh(lanyardGeo, honedEdgeMat);
  lanyard.rotation.y = Math.PI / 2;
  lanyard.position.set(0, -0.068, 0.148);
  root.add(lanyard);

  // Two-handed fingerless gloved tactical guard hands (right grips handle, left sits in curved lower-left guard pose)
  const handsGroup = new THREE.Group();
  const rightHandGroup = addSculptedHand(
    handsGroup,
    0.014,
    -0.048,
    0.072,
    0.26,
    0.08,
    -0.06,
    false,
    tex,
    geos,
    mats,
    true,
  );
  const leftHandGroup = addSculptedHand(
    handsGroup,
    -0.255,
    -0.058,
    0.025,
    0.18,
    -0.52,
    0.14,
    true,
    tex,
    geos,
    mats,
    true,
  );
  root.add(handsGroup);

  const magGroup = new THREE.Group();
  const boltGroup = new THREE.Group();
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.152, -0.383);
  const muzzleFlash = new THREE.Group();
  muzzleFlash.visible = false;
  root.add(magGroup, boltGroup, muzzlePoint, muzzleFlash);

  return {
    root,
    magGroup,
    boltGroup,
    handsGroup,
    leftHandGroup,
    rightHandGroup,
    charmGroup: null,
    muzzlePoint,
    muzzleFlash,
    applySkin: (skin) => {
      bladeFlatMat.color.setHex(skin.bodyHex);
      cordWrapMat.color.setHex(skin.detailHex);
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

/**
 * QUMBARA: Sculpted octagonal ribbed maritime fragmentation grenade viewmodel.
 * Sea-teal body with rust-red grip ribs, brushed steel fuse cap, angled
 * signal-yellow safety spoon lever, and pull-ring safety pin (`boltGroup`)
 * that pops clear during throw/inspect animations.
 */
export function createQumbaraModel(tex: WeaponTexturePack): WeaponModelRig {
  const root = new THREE.Group();
  root.name = 'viewmodel-qumbara';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const bodyMat = makePolymerMat(PALETTE.sea, tex, 0.48, 0.34);
  const accentMat = makePolymerMat(PALETTE.signalYellow, tex, 0.36, 0.28);
  const detailMat = makeMetalMat(PALETTE.rust, tex, 0.42, 0.56);
  const steelMat = makeMetalMat(0x88949e, tex, 0.24, 0.92);
  mats.push(bodyMat, accentMat, detailMat, steelMat);

  // Ribbed octagonal grenade body
  const shellGeo = new THREE.CylinderGeometry(0.044, 0.042, 0.115, 8);
  geos.push(shellGeo);
  const shell = new THREE.Mesh(shellGeo, bodyMat);
  shell.position.set(0, -0.01, -0.02);
  root.add(shell);

  // Top & bottom beveled domes
  const capGeo = new THREE.CylinderGeometry(0.028, 0.044, 0.028, 8);
  geos.push(capGeo);
  const topDome = new THREE.Mesh(capGeo, bodyMat);
  topDome.position.set(0, 0.06, -0.02);
  root.add(topDome);

  const botGeo = new THREE.CylinderGeometry(0.042, 0.028, 0.026, 8);
  geos.push(botGeo);
  const botDome = new THREE.Mesh(botGeo, bodyMat);
  botDome.position.set(0, -0.08, -0.02);
  root.add(botDome);

  // Fragmentation grip bands
  for (let i = 0; i < 3; i++) {
    const bandGeo = new THREE.CylinderGeometry(0.0485, 0.0485, 0.014, 8);
    geos.push(bandGeo);
    const band = new THREE.Mesh(bandGeo, i === 1 ? accentMat : detailMat);
    band.position.set(0, -0.04 + i * 0.032, -0.02);
    root.add(band);
  }

  // Brushed steel fuse collar & igniter head
  const neckGeo = new THREE.CylinderGeometry(0.018, 0.024, 0.036, 12);
  geos.push(neckGeo);
  const neck = new THREE.Mesh(neckGeo, steelMat);
  neck.position.set(0, 0.088, -0.02);
  root.add(neck);
  addBox(root, 0.046, 0.024, 0.034, 0, 0.11, -0.02, steelMat, geos);

  // Angled signal-yellow safety spoon lever
  const spoonTop = addBox(root, 0.026, 0.012, 0.065, 0, 0.116, 0.008, accentMat, geos);
  spoonTop.rotation.x = 0.25;
  const spoonArm = addBox(root, 0.024, 0.132, 0.012, 0, 0.048, 0.04, accentMat, geos);
  spoonArm.rotation.x = -0.14;

  // Pull-ring safety pin (`boltGroup`) slides cleanly out on throw
  const boltGroup = new THREE.Group();
  boltGroup.position.set(-0.028, 0.108, -0.02);
  addBox(boltGroup, 0.022, 0.006, 0.006, 0.012, 0, 0, steelMat, geos);
  const ringGeo = new THREE.TorusGeometry(0.022, 0.0038, 8, 16);
  geos.push(ringGeo);
  const pullRing = new THREE.Mesh(ringGeo, steelMat);
  pullRing.position.set(-0.012, -0.01, 0);
  pullRing.rotation.y = Math.PI / 2;
  boltGroup.add(pullRing);
  root.add(boltGroup);

  // Gloved right hand gripping grenade body
  const handsGroup = new THREE.Group();
  const rightHandGroup = addSculptedHand(
    handsGroup,
    0.022,
    -0.036,
    0.016,
    0.12,
    0.08,
    -0.06,
    false,
    tex,
    geos,
    mats,
  );
  root.add(handsGroup);

  const magGroup = new THREE.Group();
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.06, -0.12);
  const muzzleFlash = new THREE.Group();
  muzzleFlash.visible = false;
  root.add(magGroup, muzzlePoint, muzzleFlash);

  return {
    root,
    magGroup,
    boltGroup,
    handsGroup,
    rightHandGroup,
    charmGroup: null,
    muzzlePoint,
    muzzleFlash,
    applySkin: (skin) => {
      bodyMat.color.setHex(skin.bodyHex);
      accentMat.color.setHex(skin.accentHex);
      detailMat.color.setHex(skin.detailHex);
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
