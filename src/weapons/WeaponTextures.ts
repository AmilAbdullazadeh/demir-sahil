import * as THREE from 'three';

export interface WeaponTexturePack {
  gunmetalMap: THREE.Texture | null;
  gunmetalBump: THREE.Texture | null;
  polymerMap: THREE.Texture | null;
  polymerBump: THREE.Texture | null;
  gloveMap: THREE.Texture | null;
  gloveBump: THREE.Texture | null;
  holoReticleMap: THREE.Texture | null;
  redDotReticleMap: THREE.Texture | null;
  muzzleFlashStarMap: THREE.Texture | null;
  muzzleFlashSideMap: THREE.Texture | null;
  smokePuffMap: THREE.Texture | null;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeat = false,
  srgb = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  if (srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createGunmetalMaps(): { map: THREE.Texture | null; bump: THREE.Texture | null } {
  const albedo = makeCanvas(256, 256);
  const bump = makeCanvas(256, 256);
  if (!albedo || !bump) return { map: null, bump: null };

  const [aCanvas, aCtx] = albedo;
  const [bCanvas, bCtx] = bump;
  const rand = seededRand(4041);

  // Neutral brushed anodized base so material tint works predictably
  aCtx.fillStyle = '#c8ced4';
  aCtx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  // Fine horizontal brushed machining grain
  for (let y = 0; y < 256; y++) {
    const delta = Math.round((rand() - 0.5) * 26);
    const v = 198 + delta;
    aCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    aCtx.fillRect(0, y, 256, 1);

    const bv = 128 + Math.round((rand() - 0.5) * 34);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(0, y, 256, 1);
  }

  // Subtle machined micro-streaks and wear along panel edges
  for (let i = 0; i < 140; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const len = 12 + rand() * 48;
    const bright = rand() > 0.45;
    aCtx.fillStyle = bright ? 'rgba(255,255,255,0.14)' : 'rgba(25,30,36,0.16)';
    aCtx.fillRect(x, y, len, 1);
    bCtx.fillStyle = bright ? 'rgba(220,220,220,0.22)' : 'rgba(40,40,40,0.22)';
    bCtx.fillRect(x, y, len, 1);
  }

  // Subtle panel seam & fastener rivets
  aCtx.strokeStyle = 'rgba(30,36,42,0.34)';
  aCtx.lineWidth = 1.5;
  bCtx.strokeStyle = 'rgb(30,30,30)';
  bCtx.lineWidth = 2;
  aCtx.beginPath();
  aCtx.moveTo(0, 128);
  aCtx.lineTo(256, 128);
  aCtx.stroke();
  bCtx.beginPath();
  bCtx.moveTo(0, 128);
  bCtx.lineTo(256, 128);
  bCtx.stroke();

  const rivetXs = [32, 96, 160, 224];
  for (const rx of rivetXs) {
    aCtx.fillStyle = 'rgba(40,46,52,0.45)';
    aCtx.beginPath();
    aCtx.arc(rx, 114, 2.5, 0, Math.PI * 2);
    aCtx.fill();
    bCtx.fillStyle = 'rgb(200,200,200)';
    bCtx.beginPath();
    bCtx.arc(rx, 114, 2.5, 0, Math.PI * 2);
    bCtx.fill();
  }

  return {
    map: finalizeTexture(aCanvas, true, true),
    bump: finalizeTexture(bCanvas, true, false),
  };
}

function createPolymerMaps(): { map: THREE.Texture | null; bump: THREE.Texture | null } {
  const albedo = makeCanvas(256, 256);
  const bump = makeCanvas(256, 256);
  if (!albedo || !bump) return { map: null, bump: null };

  const [aCanvas, aCtx] = albedo;
  const [bCanvas, bCtx] = bump;
  const rand = seededRand(8821);

  // Bright neutral grayscale so material.color (all 8 rank skins) stays vibrant
  aCtx.fillStyle = '#e5e5e5';
  aCtx.fillRect(0, 0, 256, 256);
  bCtx.fillStyle = '#787878';
  bCtx.fillRect(0, 0, 256, 256);

  // Crisp subtle tactical diagonal weave + diamond grip stipple
  const step = 12;
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      const odd = ((x / step) + (y / step)) % 2 === 0;
      aCtx.fillStyle = odd ? 'rgba(255,255,255,0.28)' : 'rgba(130,136,142,0.22)';
      aCtx.fillRect(x, y, step - 1, step - 1);

      bCtx.fillStyle = odd ? '#b4b4b4' : '#4f4f4f';
      bCtx.beginPath();
      bCtx.moveTo(x + step * 0.5, y + 1);
      bCtx.lineTo(x + step - 1, y + step * 0.5);
      bCtx.lineTo(x + step * 0.5, y + step - 1);
      bCtx.lineTo(x + 1, y + step * 0.5);
      bCtx.closePath();
      bCtx.fill();
    }
  }

  // Micro-matte speckle noise
  for (let i = 0; i < 650; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(60,65,70,0.08)';
    aCtx.fillRect(x, y, 2, 2);
  }

  return {
    map: finalizeTexture(aCanvas, true, true),
    bump: finalizeTexture(bCanvas, true, false),
  };
}

function createGloveMaps(): { map: THREE.Texture | null; bump: THREE.Texture | null } {
  const albedo = makeCanvas(128, 128);
  const bump = makeCanvas(128, 128);
  if (!albedo || !bump) return { map: null, bump: null };

  const [aCanvas, aCtx] = albedo;
  const [bCanvas, bCtx] = bump;

  aCtx.fillStyle = '#33383d';
  aCtx.fillRect(0, 0, 128, 128);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, 128, 128);

  // Ripstop tactical cordura crosshatch
  for (let y = 0; y < 128; y += 8) {
    aCtx.fillStyle = 'rgba(255,255,255,0.04)';
    aCtx.fillRect(0, y, 128, 1);
    bCtx.fillStyle = 'rgba(210,210,210,0.22)';
    bCtx.fillRect(0, y, 128, 1);
  }
  for (let x = 0; x < 128; x += 8) {
    aCtx.fillStyle = 'rgba(255,255,255,0.04)';
    aCtx.fillRect(x, 0, 1, 128);
    bCtx.fillStyle = 'rgba(210,210,210,0.22)';
    bCtx.fillRect(x, 0, 1, 128);
  }

  // Stitched seam line
  aCtx.strokeStyle = '#5c666e';
  aCtx.setLineDash([4, 3]);
  aCtx.lineWidth = 1.5;
  aCtx.beginPath();
  aCtx.moveTo(0, 64);
  aCtx.lineTo(128, 64);
  aCtx.stroke();

  return {
    map: finalizeTexture(aCanvas, true, true),
    bump: finalizeTexture(bCanvas, true, false),
  };
}

function createHoloReticleTexture(): THREE.Texture | null {
  const res = makeCanvas(256, 256);
  if (!res) return null;
  const [canvas, ctx] = res;
  ctx.clearRect(0, 0, 256, 256);

  const cx = 128;
  const cy = 128;

  // Soft outer glow halo
  const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 68);
  glow.addColorStop(0, 'rgba(77, 235, 214, 0.52)');
  glow.addColorStop(0.55, 'rgba(77, 235, 214, 0.14)');
  glow.addColorStop(1, 'rgba(77, 235, 214, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 68, 0, Math.PI * 2);
  ctx.fill();

  // Segmented tactical holographic outer circle
  ctx.strokeStyle = '#62f2df';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  const r = 46;
  const segs: readonly [number, number][] = [
    [-0.25, 0.25],
    [0.75, 1.25],
    [1.75, 2.25],
    [2.75, 3.25],
  ];
  for (const [a0, a1] of segs) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0 * Math.PI * 0.5, a1 * Math.PI * 0.5);
    ctx.stroke();
  }

  // Crisp cardinal ticks
  ctx.lineWidth = 3.5;
  const tickIn = 34;
  const tickOut = 60;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * tickIn, cy + Math.sin(a) * tickIn);
    ctx.lineTo(cx + Math.cos(a) * tickOut, cy + Math.sin(a) * tickOut);
    ctx.stroke();
  }

  // Center precision dot
  ctx.fillStyle = '#fff5b8';
  ctx.beginPath();
  ctx.arc(cx, cy, 5.2, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas, false, true);
}

function createRedDotTexture(): THREE.Texture | null {
  const res = makeCanvas(256, 256);
  if (!res) return null;
  const [canvas, ctx] = res;
  ctx.clearRect(0, 0, 256, 256);

  const cx = 128;
  const cy = 128;

  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 54);
  glow.addColorStop(0, 'rgba(255, 240, 190, 0.95)');
  glow.addColorStop(0.22, 'rgba(255, 92, 62, 0.72)');
  glow.addColorStop(0.55, 'rgba(255, 70, 42, 0.2)');
  glow.addColorStop(1, 'rgba(255, 70, 42, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 54, 0, Math.PI * 2);
  ctx.fill();

  // Subtle corner framing brackets
  ctx.strokeStyle = 'rgba(255, 190, 92, 0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(88, 128);
  ctx.lineTo(104, 128);
  ctx.moveTo(152, 128);
  ctx.lineTo(168, 128);
  ctx.moveTo(128, 88);
  ctx.lineTo(128, 104);
  ctx.moveTo(128, 152);
  ctx.lineTo(128, 168);
  ctx.stroke();

  ctx.fillStyle = '#fffef0';
  ctx.beginPath();
  ctx.arc(cx, cy, 6.2, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas, false, true);
}

function createMuzzleFlashStarTexture(): THREE.Texture | null {
  const res = makeCanvas(256, 256);
  if (!res) return null;
  const [canvas, ctx] = res;
  ctx.clearRect(0, 0, 256, 256);

  const cx = 128;
  const cy = 128;
  const rand = seededRand(9917);

  // Soft amber radial blast bloom
  const halo = ctx.createRadialGradient(cx, cy, 4, cx, cy, 118);
  halo.addColorStop(0, 'rgba(255, 255, 235, 1)');
  halo.addColorStop(0.18, 'rgba(255, 214, 112, 0.92)');
  halo.addColorStop(0.45, 'rgba(255, 128, 32, 0.52)');
  halo.addColorStop(1, 'rgba(255, 80, 12, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 118, 0, Math.PI * 2);
  ctx.fill();

  // 6 sharp tapered flame spikes
  const spikeCount = 6;
  for (let i = 0; i < spikeCount; i++) {
    const a = (i * Math.PI * 2) / spikeCount + (rand() - 0.5) * 0.22;
    const len = i % 2 === 0 ? 116 : 86;
    const halfW = i % 2 === 0 ? 22 : 16;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    const sg = ctx.createLinearGradient(0, 0, len, 0);
    sg.addColorStop(0, 'rgba(255, 255, 240, 0.96)');
    sg.addColorStop(0.35, 'rgba(255, 200, 88, 0.85)');
    sg.addColorStop(1, 'rgba(255, 92, 16, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(0, -halfW * 0.65);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, halfW * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Hot white spark flecks
  for (let i = 0; i < 14; i++) {
    const a = rand() * Math.PI * 2;
    const d = 40 + rand() * 76;
    ctx.fillStyle = 'rgba(255, 242, 190, 0.85)';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.5 + rand() * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, false, true);
}

function createMuzzleFlashSideTexture(): THREE.Texture | null {
  const res = makeCanvas(256, 128);
  if (!res) return null;
  const [canvas, ctx] = res;
  ctx.clearRect(0, 0, 256, 128);

  const grad = ctx.createLinearGradient(0, 64, 250, 64);
  grad.addColorStop(0, 'rgba(255, 255, 238, 0.96)');
  grad.addColorStop(0.28, 'rgba(255, 210, 102, 0.88)');
  grad.addColorStop(0.68, 'rgba(255, 118, 28, 0.45)');
  grad.addColorStop(1, 'rgba(255, 72, 12, 0)');
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.moveTo(0, 44);
  ctx.quadraticCurveTo(95, 6, 252, 64);
  ctx.quadraticCurveTo(95, 122, 0, 84);
  ctx.closePath();
  ctx.fill();

  return finalizeTexture(canvas, false, true);
}

export function createSmokePuffTexture(): THREE.Texture | null {
  const res = makeCanvas(128, 128);
  if (!res) return null;
  const [canvas, ctx] = res;
  ctx.clearRect(0, 0, 128, 128);

  const rand = seededRand(1357);
  // Layered soft radial puffs for wispy realistic smoke
  for (let i = 0; i < 6; i++) {
    const ox = 64 + (rand() - 0.5) * 28;
    const oy = 64 + (rand() - 0.5) * 28;
    const r = 34 + rand() * 24;
    const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, r);
    g.addColorStop(0, 'rgba(235, 230, 218, 0.34)');
    g.addColorStop(0.55, 'rgba(205, 200, 190, 0.16)');
    g.addColorStop(1, 'rgba(180, 176, 168, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(ox, oy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(canvas, false, true);
}

export function createWeaponTexturePack(): WeaponTexturePack {
  const gm = createGunmetalMaps();
  const poly = createPolymerMaps();
  const glove = createGloveMaps();
  const holoReticleMap = createHoloReticleTexture();
  const redDotReticleMap = createRedDotTexture();
  const muzzleFlashStarMap = createMuzzleFlashStarTexture();
  const muzzleFlashSideMap = createMuzzleFlashSideTexture();
  const smokePuffMap = createSmokePuffTexture();

  const all: (THREE.Texture | null)[] = [
    gm.map,
    gm.bump,
    poly.map,
    poly.bump,
    glove.map,
    glove.bump,
    holoReticleMap,
    redDotReticleMap,
    muzzleFlashStarMap,
    muzzleFlashSideMap,
    smokePuffMap,
  ];

  return {
    gunmetalMap: gm.map,
    gunmetalBump: gm.bump,
    polymerMap: poly.map,
    polymerBump: poly.bump,
    gloveMap: glove.map,
    gloveBump: glove.bump,
    holoReticleMap,
    redDotReticleMap,
    muzzleFlashStarMap,
    muzzleFlashSideMap,
    smokePuffMap,
    dispose: () => {
      for (const t of all) t?.dispose();
    },
  };
}

/**
 * Generates a prefiltered studio environment map via PMREMGenerator so metallic
 * gun barrels, anodized receivers, chrome rods, and optic housings catch crisp
 * specular highlights.
 */
export function createViewmodelEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture | null {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const studio = new THREE.Scene();
    studio.background = new THREE.Color(0x2d373d);

    const addPanel = (
      w: number,
      h: number,
      color: number,
      pos: readonly [number, number, number],
      look: readonly [number, number, number],
    ) => {
      const geo = new THREE.PlaneGeometry(w, h);
      const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.lookAt(look[0], look[1], look[2]);
      studio.add(mesh);
      return { geo, mat };
    };

    const parts = [
      // Bright warm midday overhead softbox
      addPanel(14, 6, 0xfff5de, [0, 8, -2], [0, 0, 0]),
      // Secondary front fill strip for receiver chamfers
      addPanel(10, 3.2, 0xe8f4f8, [5, 3.5, 6], [0, 0, 0]),
      // Cool sea-teal rim bounce on left
      addPanel(8, 4.5, 0x5cc5cf, [-7, 2, -2], [0, 0, 0]),
      // Subtle salt-ground bounce below
      addPanel(16, 16, 0x9b9588, [0, -7, 0], [0, 0, 0]),
    ];

    const rt = pmrem.fromScene(studio, 0.04);
    for (const p of parts) {
      p.geo.dispose();
      p.mat.dispose();
    }
    pmrem.dispose();
    return rt.texture;
  } catch {
    return null;
  }
}
