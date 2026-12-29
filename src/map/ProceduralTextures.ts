import * as THREE from 'three';

const TEX_SIZE = 256;

export interface ProceduralTextureSet {
  maps: Record<string, THREE.CanvasTexture>;
  normalMaps: Record<string, THREE.CanvasTexture>;
  roughnessMaps: Record<string, THREE.CanvasTexture>;
  conveyorBelt: THREE.CanvasTexture;
  dispose: () => void;
}

interface PairedTextureResult {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function makeCanvas(size = TEX_SIZE): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D canvas for procedural texture');
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hash2Periodic(ix: number, iy: number, period: number, seed: number): number {
  const px = ((ix % period) + period) % period;
  const py = ((iy % period) + period) % period;
  let h = Math.imul(px, 374761393) + Math.imul(py, 668265263) + Math.imul(seed, 2147483647);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function periodicValueNoise(
  u: number,
  v: number,
  freqX: number,
  freqY: number,
  seed: number,
): number {
  const x = u * freqX;
  const y = v * freqY;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  // Tile independently along X and Y by folding integer coordinates modulo freq.
  const ix0 = ((x0 % freqX) + freqX) % freqX;
  const ix1 = (ix0 + 1) % freqX;
  const iy0 = ((y0 % freqY) + freqY) % freqY;
  const iy1 = (iy0 + 1) % freqY;
  const maxPeriod = Math.max(freqX, freqY) + 1;

  const n00 = hash2Periodic(ix0, iy0, maxPeriod, seed);
  const n10 = hash2Periodic(ix1, iy0, maxPeriod, seed);
  const n01 = hash2Periodic(ix0, iy1, maxPeriod, seed);
  const n11 = hash2Periodic(ix1, iy1, maxPeriod, seed);

  return lerp(lerp(n00, n10, sx), lerp(n01, n11, sx), sy);
}

function periodicFbm(
  u: number,
  v: number,
  baseFreqX: number,
  baseFreqY: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = baseFreqX;
  let fy = baseFreqY;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicValueNoise(u, v, fx, fy, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

/**
 * Computes a wrapped 3x3 Sobel partial derivative pair (dx, dy) in OpenGL
 * tangent space (+U right, +V up) at the specified pixel sampling radius.
 */
function sampleSobel(
  height: Float32Array,
  size: number,
  x: number,
  y: number,
  radius: number,
): [number, number] {
  const sample = (sx: number, sy: number): number => {
    const wx = ((sx % size) + size) % size;
    const wy = ((sy % size) + size) % size;
    return height[wy * size + wx];
  };

  const tl = sample(x - radius, y - radius);
  const tc = sample(x, y - radius);
  const tr = sample(x + radius, y - radius);
  const ml = sample(x - radius, y);
  const mr = sample(x + radius, y);
  const bl = sample(x - radius, y + radius);
  const bc = sample(x, y + radius);
  const br = sample(x + radius, y + radius);

  const dx = tr + 2 * mr + br - (tl + 2 * ml + bl);
  const dy = bl + 2 * bc + br - (tl + 2 * tc + tr);
  return [dx, dy];
}

/**
 * Generates a seamless two-scale tangent-space RGB normal map combining a
 * macro structural relief heightfield (radius-2 Sobel for broad cracks, seams,
 * ribs, and grooves) with a micro high-frequency heightfield (radius-1 Sobel
 * for crisp grit, pitting, grain, and crystalline facets).
 */
function buildTwoScaleNormalMap(
  macroHeight: Float32Array,
  microHeight: Float32Array,
  size: number,
  macroStrength: number,
  microStrength: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  // Radius-2 Sobel spans twice the pixel width, so normalize by 0.125 vs 0.25.
  const macroScale = macroStrength * 0.16;
  const microScale = microStrength * 0.25;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [mdx, mdy] = sampleSobel(macroHeight, size, x, y, 2);
      const [fdx, fdy] = sampleSobel(microHeight, size, x, y, 1);

      // Reoriented derivative summation preserves both broad slopes and fine grit.
      const nx = -(mdx * macroScale + fdx * microScale);
      const ny = mdy * macroScale + fdy * microScale;
      const nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return configureTexture(canvas, THREE.NoColorSpace);
}

/**
 * Generates a grayscale roughness map directly encoding physical roughness [0..1]
 * in linear NoColorSpace so materials with roughnessMap use material.roughness = 1.0.
 */
function buildRoughnessMap(roughness: Float32Array, size: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let i = 0; i < size * size; i++) {
    const val = Math.round(clamp01(roughness[i]) * 255);
    const idx = i * 4;
    data[idx] = val;
    data[idx + 1] = val;
    data[idx + 2] = val;
    data[idx + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  return configureTexture(canvas, THREE.NoColorSpace);
}

function buildAlbedoCanvas(pixels: Uint8ClampedArray, size: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  img.data.set(pixels);
  ctx.putImageData(img, 0, 0);
  return configureTexture(canvas, THREE.SRGBColorSpace);
}

function createSaltPair(baseHex: string, seed: number, mounded: boolean): PairedTextureResult {
  const size = TEX_SIZE;
  const [br, bg, bb] = hexToRgb(baseHex);
  const albedo = new Uint8ClampedArray(size * size * 4);
  const macroHeight = new Float32Array(size * size);
  const microHeight = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);

  // Seamless periodic Voronoi cells for polygonal salt-crust cracks.
  const rng = createRng(seed);
  const cellCount = mounded ? 12 : 16;
  const ptsX = new Float32Array(cellCount);
  const ptsY = new Float32Array(cellCount);
  for (let i = 0; i < cellCount; i++) {
    ptsX[i] = rng();
    ptsY[i] = rng();
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;

      // Nearest and second-nearest wrapped distances for crack edge factor.
      let d1 = 10;
      let d2 = 10;
      for (let c = 0; c < cellCount; c++) {
        let dx = Math.abs(u - ptsX[c]);
        let dy = Math.abs(v - ptsY[c]);
        if (dx > 0.5) dx = 1 - dx;
        if (dy > 0.5) dy = 1 - dy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < d1) {
          d2 = d1;
          d1 = dist;
        } else if (dist < d2) {
          d2 = dist;
        }
      }

      const edgeDist = d2 - d1;
      const warp = (periodicFbm(u, v, 8, 8, 3, seed + 17) - 0.5) * 0.024;
      const crackMask = 1 - smoothstep(0.008, mounded ? 0.038 : 0.03, edgeDist + warp);
      // Raised curling crust lip directly bordering polygonal cracks.
      const lipMask =
        smoothstep(0.012, 0.04, edgeDist + warp) *
        (1 - smoothstep(0.04, 0.095, edgeDist + warp));

      // Macro undulation and directional wind-blown salt streaks.
      const macro = periodicFbm(u, v, 5, 5, 4, seed + 31);
      const grimeMottle = periodicFbm(u, v, 3, 3, 3, seed + 49);
      const windStreak = periodicFbm(u, v, 2, 14, 3, seed + 61);
      const dustStreak = smoothstep(0.54, 0.82, windStreak) * (1 - crackMask * 0.65);

      // Micro crystalline grit and specular salt facet sparkles.
      const fine = periodicValueNoise(u, v, 48, 48, seed + 73);
      const grit = periodicValueNoise(u, v, 96, 96, seed + 97);
      const sparkleSeed = hash2Periodic(x, y, size, seed + 199);
      const isSparkle = sparkleSeed > 0.962 && crackMask < 0.25;
      const fleckStrength = isSparkle ? smoothstep(0.962, 1.0, sparkleSeed) : 0;

      macroHeight[i] = clamp01(
        0.54 +
          (macro - 0.5) * (mounded ? 0.34 : 0.22) +
          lipMask * 0.14 -
          crackMask * (mounded ? 0.4 : 0.48),
      );
      microHeight[i] = clamp01(
        0.5 +
          (fine - 0.5) * 0.32 +
          (grit - 0.5) * 0.28 +
          fleckStrength * 0.34 -
          crackMask * 0.08,
      );

      // Break up roughness with dust streaks, mineral mottling, and crystal facets.
      const baseRough = mounded
        ? 0.88 + (grimeMottle - 0.5) * 0.12 + (fine - 0.5) * 0.09
        : 0.82 + (grimeMottle - 0.5) * 0.14 + (fine - 0.5) * 0.11;
      const roughWithDust = lerp(baseRough, 0.95, dustStreak * 0.5 + crackMask * 0.7);
      const lipWearRough = roughWithDust - lipMask * 0.09;
      roughness[i] = clamp01(
        isSparkle ? lerp(0.68, 0.48, fleckStrength) : lipWearRough,
      );

      const toneShift =
        (macro - 0.5) * 20 +
        (fine - 0.5) * 11 +
        (grit - 0.5) * 7 +
        lipMask * 14 +
        fleckStrength * 30;
      const mottleCool = (grimeMottle - 0.5) * 16;
      const crackShade = crackMask * (mounded ? 32 : 38);
      const idx = i * 4;
      albedo[idx] = Math.round(
        Math.max(0, Math.min(255, br + toneShift + mottleCool * 0.7 + dustStreak * 12 - crackShade * 0.8)),
      );
      albedo[idx + 1] = Math.round(
        Math.max(0, Math.min(255, bg + toneShift + mottleCool * 0.78 + dustStreak * 10 - crackShade * 0.86)),
      );
      albedo[idx + 2] = Math.round(
        Math.max(0, Math.min(255, bb + toneShift + mottleCool * 0.95 + dustStreak * 5 - crackShade * 1.02)),
      );
      albedo[idx + 3] = 255;
    }
  }

  return {
    map: buildAlbedoCanvas(albedo, size),
    normalMap: buildTwoScaleNormalMap(
      macroHeight,
      microHeight,
      size,
      mounded ? 3.8 : 4.2,
      mounded ? 2.4 : 2.8,
    ),
    roughnessMap: buildRoughnessMap(roughness, size),
  };
}

function createConcretePair(
  baseHex: string,
  gridStep: number,
  darkSeams: boolean,
  baseRoughness: number,
  seed: number,
): PairedTextureResult {
  const size = TEX_SIZE;
  const [br, bg, bb] = hexToRgb(baseHex);
  const albedo = new Uint8ClampedArray(size * size * 4);
  const macroHeight = new Float32Array(size * size);
  const microHeight = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);
  const panelsPerAxis = Math.max(1, Math.round(size / gridStep));

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const py = y % gridStep;
    const panelY = Math.floor(y / gridStep) % panelsPerAxis;
    const edgeDistY = Math.min(py, gridStep - py);

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const px = x % gridStep;
      const panelX = Math.floor(x / gridStep) % panelsPerAxis;
      const edgeDistX = Math.min(px, gridStep - px);
      const i = y * size + x;

      // Per-panel subtle precast tone variation.
      const panelVar = (hash2Periodic(panelX, panelY, panelsPerAxis + 2, seed + 5) - 0.5) * 16;

      // Precast bevel seams wrapping seamlessly at 0 and gridStep.
      const edgeDist = Math.min(edgeDistX, edgeDistY);
      const seamMask = 1 - smoothstep(1.2, 4.2, edgeDist);
      const edgeChipNoise = periodicFbm(u, v, 18, 18, 3, seed + 17);
      const edgeWear =
        smoothstep(2.5, 4.5, edgeDist) *
        (1 - smoothstep(4.5, 11.0, edgeDist)) *
        smoothstep(0.38, 0.76, edgeChipNoise);

      // Recessed corner tie-bolt dimples (4 per precast panel).
      const bx = Math.min(Math.abs(px - 12), Math.abs(px - (gridStep - 12)));
      const by = Math.min(Math.abs(py - 12), Math.abs(py - (gridStep - 12)));
      const boltDist = Math.sqrt(bx * bx + by * by);
      const boltRecess = 1 - smoothstep(1.6, 3.6, boltDist);
      const boltRim =
        smoothstep(2.6, 3.6, boltDist) * (1 - smoothstep(3.6, 5.4, boltDist)) * 0.16;

      // Macro surface bow, organic grime mottling, and vertical salt-dust efflorescence streaks.
      const macro = periodicFbm(u, v, 4, 4, 4, seed + 29);
      const grimeMottle = periodicFbm(u, v, 6, 6, 4, seed + 43);
      const streakRaw = periodicFbm(u, v, 14, 3, 3, seed + 53);
      const saltEfflorescence =
        smoothstep(0.55, 0.84, streakRaw) *
        smoothstep(0.0, 0.25, 1 - Math.abs(py - gridStep * 0.2) / (gridStep * 0.6));
      const rainGrime = smoothstep(0.58, 0.88, grimeMottle) * (1 - saltEfflorescence * 0.5);

      // Micro pitted aggregate grit and fine spalling.
      const micro = periodicFbm(u, v, 28, 28, 3, seed + 61);
      const fineGrit = periodicValueNoise(u, v, 84, 84, seed + 89);
      const pitNoise = hash2Periodic(x, y, size, seed + 131);
      const pitMask = pitNoise > 0.935 ? smoothstep(0.935, 0.995, pitNoise) : 0;

      macroHeight[i] = clamp01(
        0.58 +
          (macro - 0.5) * 0.18 +
          boltRim -
          seamMask * 0.48 -
          boltRecess * 0.38 -
          edgeWear * 0.1,
      );
      microHeight[i] = clamp01(
        0.52 +
          (micro - 0.5) * 0.3 +
          (fineGrit - 0.5) * 0.24 -
          pitMask * 0.36 -
          edgeWear * 0.18,
      );

      const rough =
        baseRoughness +
        (0.5 - macro) * 0.12 +
        (micro - 0.5) * 0.1 +
        rainGrime * -0.1 + // Damp/mineral stain mottling catches subtle grazing sheen
        saltEfflorescence * 0.1 +
        edgeWear * 0.09 +
        seamMask * 0.12 +
        boltRecess * 0.08 +
        pitMask * 0.15;
      roughness[i] = clamp01(Math.max(0.68, Math.min(0.98, rough)));

      const stain =
        (macro - 0.5) * 18 +
        (micro - 0.5) * 14 +
        (fineGrit - 0.5) * 8 +
        panelVar -
        rainGrime * 20;
      const seamDarken = seamMask * (darkSeams ? 52 : 36);
      const boltDarken = boltRecess * 40;
      const pitDarken = pitMask * 26;
      const edgeBright = edgeWear * 14;
      const dustTint = saltEfflorescence * 22;
      const delta = stain - seamDarken - boltDarken - pitDarken + edgeBright;

      const idx = i * 4;
      albedo[idx] = Math.round(Math.max(0, Math.min(255, br + delta + dustTint * 1.0)));
      albedo[idx + 1] = Math.round(Math.max(0, Math.min(255, bg + delta + dustTint * 0.94)));
      albedo[idx + 2] = Math.round(Math.max(0, Math.min(255, bb + delta + dustTint * 0.78)));
      albedo[idx + 3] = 255;
    }
  }

  return {
    map: buildAlbedoCanvas(albedo, size),
    normalMap: buildTwoScaleNormalMap(macroHeight, microHeight, size, 4.8, 3.0),
    roughnessMap: buildRoughnessMap(roughness, size),
  };
}

function createCorrugatedMetalPair(
  baseHex: string,
  stripeHex: string,
  baseRoughness: number,
  oxideRoughness: number,
  seed: number,
): PairedTextureResult {
  const size = TEX_SIZE;
  const [br, bg, bb] = hexToRgb(baseHex);
  const [sr, sg, sb] = hexToRgb(stripeHex);
  const albedo = new Uint8ClampedArray(size * size * 4);
  const macroHeight = new Float32Array(size * size);
  const microHeight = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);

  const ribPeriod = 32; // 8 vertical corrugated ribs per tile.
  const seamCenter = 128;
  const seamHalfHeight = 9;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const distSeam = Math.abs(y - seamCenter);
    const seamBand = 1 - smoothstep(seamHalfHeight - 1.5, seamHalfHeight + 1.0, distSeam);
    const seamShadow =
      smoothstep(seamHalfHeight - 0.5, seamHalfHeight + 1.0, distSeam) *
      (1 - smoothstep(seamHalfHeight + 1.0, seamHalfHeight + 4.8, distSeam));

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;
      const rx = (x % ribPeriod) / ribPeriod;

      // Trapezoidal corrugated profile with crisp bevels.
      const wave = Math.sin(rx * Math.PI * 2);
      const ribProfile = clamp01(wave * 1.45 * 0.5 + 0.5);
      const valleyMask = 1 - smoothstep(0.1, 0.5, ribProfile);
      const crestMask = smoothstep(0.76, 1.0, ribProfile);

      // Protruding dome rivets spaced along the horizontal overlap seam.
      const rivetLocalX = (x % ribPeriod) - ribPeriod * 0.5;
      const rivetLocalY = y - seamCenter;
      const rDist = Math.sqrt(rivetLocalX * rivetLocalX + rivetLocalY * rivetLocalY) / 3.8;
      const rivetDome = rDist < 1 ? Math.sqrt(1 - rDist * rDist) : 0;
      const rivetMask = rDist < 1 ? 1 : 0;

      // Organic vertical weathering streaks, oxide mottling, and chalky coastal salt dust.
      const rustNoise = periodicFbm(u, v, 8, 4, 4, seed + 41);
      const grimeMottle = periodicFbm(u, v, 5, 5, 3, seed + 59);
      const saltStreakRaw = periodicFbm(u, v, 16, 3, 3, seed + 71);
      const saltDust = smoothstep(0.58, 0.86, saltStreakRaw) * (0.35 + valleyMask * 0.65);
      const fine = periodicValueNoise(u, v, 36, 36, seed + 83);
      const rolledGrain = periodicValueNoise(u, v, 12, 96, seed + 113);
      const pitNoise = hash2Periodic(x, y, size, seed + 157);
      const oxidePit = pitNoise > 0.91 ? smoothstep(0.91, 0.99, pitNoise) : 0;

      const oxideMask = smoothstep(
        0.44,
        0.78,
        rustNoise + valleyMask * 0.22 + seamShadow * 0.28 + (grimeMottle - 0.5) * 0.2,
      );
      // Exposed bright edge wear along corrugated rib crests where paint rubs off.
      const crestWear = crestMask * smoothstep(0.45, 0.78, grimeMottle) * (1 - oxideMask * 0.5);

      macroHeight[i] = clamp01(
        0.26 + ribProfile * 0.38 + seamBand * 0.18 - seamShadow * 0.16 + rivetDome * 0.3,
      );
      microHeight[i] = clamp01(
        0.5 +
          (fine - 0.5) * 0.2 +
          (rolledGrain - 0.5) * 0.16 -
          oxidePit * (0.28 * oxideMask + 0.06) +
          saltDust * 0.08,
      );

      let rough = lerp(baseRoughness, oxideRoughness, oxideMask);
      rough += valleyMask * 0.09 + seamShadow * 0.12 + saltDust * 0.16 + (fine - 0.5) * 0.08;
      // Worn crests and dome rivets stay noticeably smoother so grazing sun glints off them.
      rough -= crestWear * 0.16;
      if (rivetMask > 0) {
        rough = lerp(rough, Math.max(0.28, baseRoughness - 0.16), rivetDome);
      }
      roughness[i] = clamp01(Math.max(0.24, Math.min(0.98, rough)));

      // Blend base paint with seam stripe, AO shading, salt residue, and rivet sheen.
      let r = lerp(br, sr, seamBand * 0.38);
      let g = lerp(bg, sg, seamBand * 0.38);
      let b = lerp(bb, sb, seamBand * 0.38);

      const ribShade =
        (ribProfile - 0.5) * 28 -
        seamShadow * 34 -
        oxideMask * 22 +
        crestWear * 20 +
        (grimeMottle - 0.5) * 14;
      const grain = (fine - 0.5) * 12 + (rolledGrain - 0.5) * 6;
      r += ribShade + grain + saltDust * 28;
      g += ribShade + grain + saltDust * 26;
      b += ribShade + grain + saltDust * 22;

      if (oxideMask > 0.25) {
        const rustTint = (oxideMask - 0.25) * 0.35;
        r += rustTint * 18;
        g -= rustTint * 6;
        b -= rustTint * 12;
      }

      if (rivetMask > 0) {
        const rivetShade = -20 + rivetDome * 38;
        r = lerp(r, Math.max(0, r * 0.65 + rivetShade), 0.72);
        g = lerp(g, Math.max(0, g * 0.65 + rivetShade), 0.72);
        b = lerp(b, Math.max(0, b * 0.65 + rivetShade), 0.72);
      }

      const idx = i * 4;
      albedo[idx] = Math.round(Math.max(0, Math.min(255, r)));
      albedo[idx + 1] = Math.round(Math.max(0, Math.min(255, g)));
      albedo[idx + 2] = Math.round(Math.max(0, Math.min(255, b)));
      albedo[idx + 3] = 255;
    }
  }

  return {
    map: buildAlbedoCanvas(albedo, size),
    normalMap: buildTwoScaleNormalMap(macroHeight, microHeight, size, 5.8, 2.4),
    roughnessMap: buildRoughnessMap(roughness, size),
  };
}

function createDiamondSteelPair(seed: number): PairedTextureResult {
  const size = TEX_SIZE;
  const [br, bg, bb] = hexToRgb('#3b4248');
  const albedo = new Uint8ClampedArray(size * size * 4);
  const macroHeight = new Float32Array(size * size);
  const microHeight = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);

  const cell = 32; // Alternating horizontal/vertical diamond tread lugs.

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const cy = Math.floor(y / cell);
    const ly = (y % cell) / cell - 0.5;
    const edgeY = Math.min(y % 128, 128 - (y % 128));

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const cx = Math.floor(x / cell);
      const lx = (x % cell) / cell - 0.5;
      const edgeX = Math.min(x % 128, 128 - (x % 128));
      const i = y * size + x;

      // Rotate coordinates 45 deg or -45 deg per checkerboard cell.
      const alt = (cx + cy) & 1;
      const rx = alt === 0 ? (lx + ly) * 0.7071 : (lx - ly) * 0.7071;
      const ry = alt === 0 ? (-lx + ly) * 0.7071 : (lx + ly) * 0.7071;

      // Raised elliptical diamond-plate lug.
      const dist = Math.sqrt((rx / 0.31) * (rx / 0.31) + (ry / 0.115) * (ry / 0.115));
      const lug = 1 - smoothstep(0.55, 1.0, dist);
      const lugPeak = 1 - smoothstep(0.0, 0.72, dist);

      // Subtle quadrant panel seam with trapped coastal salt dust.
      const seam = 1 - smoothstep(0.8, 2.8, Math.min(edgeX, edgeY));
      const brush = periodicValueNoise(u, v, 64, 8, seed + 13);
      const microPitting = periodicValueNoise(u, v, 96, 96, seed + 37);
      const wear = periodicFbm(u, v, 6, 6, 3, seed + 57);
      const grimePatch = smoothstep(0.54, 0.82, periodicFbm(u, v, 4, 4, 3, seed + 79));
      const saltTrapped =
        (1 - lug) * (seam * 0.75 + smoothstep(0.62, 0.88, wear) * 0.55);

      macroHeight[i] = clamp01(0.34 + lug * 0.56 - seam * 0.32);
      microHeight[i] = clamp01(
        0.5 + (brush - 0.5) * 0.24 + (microPitting - 0.5) * 0.18 + saltTrapped * 0.1,
      );

      const baseRough =
        0.5 + (0.5 - wear) * 0.14 + (brush - 0.5) * 0.08 + grimePatch * 0.14;
      const wornPeakRough = 0.26 + (microPitting - 0.5) * 0.08;
      const rough = lerp(
        lerp(baseRough, wornPeakRough, lugPeak),
        0.92,
        clamp01(seam + saltTrapped * 0.65),
      );
      roughness[i] = clamp01(rough);

      const shade =
        lug * 26 +
        lugPeak * 18 +
        (brush - 0.5) * 11 +
        (wear - 0.5) * 12 -
        grimePatch * 14 -
        seam * 26;
      const idx = i * 4;
      albedo[idx] = Math.round(Math.max(0, Math.min(255, br + shade + saltTrapped * 28)));
      albedo[idx + 1] = Math.round(Math.max(0, Math.min(255, bg + shade + saltTrapped * 26)));
      albedo[idx + 2] = Math.round(Math.max(0, Math.min(255, bb + shade + 2 + saltTrapped * 22)));
      albedo[idx + 3] = 255;
    }
  }

  return {
    map: buildAlbedoCanvas(albedo, size),
    normalMap: buildTwoScaleNormalMap(macroHeight, microHeight, size, 6.2, 2.2),
    roughnessMap: buildRoughnessMap(roughness, size),
  };
}

function createWoodPair(baseHex: string, baseRoughness: number, seed: number): PairedTextureResult {
  const size = TEX_SIZE;
  const [br, bg, bb] = hexToRgb(baseHex);
  const albedo = new Uint8ClampedArray(size * size * 4);
  const macroHeight = new Float32Array(size * size);
  const microHeight = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);

  const plankHeight = 64; // 4 horizontal planks per tile.
  const plankCount = size / plankHeight;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const plankIdx = Math.floor(y / plankHeight) % plankCount;
    const ly = y % plankHeight;
    const edgeY = Math.min(ly, plankHeight - ly);
    const grooveY = 1 - smoothstep(0.8, 3.2, edgeY);
    const bevelHighlight = smoothstep(3.0, 5.5, edgeY) * (1 - smoothstep(5.5, 9.8, edgeY));
    const plankTone = (hash2Periodic(0, plankIdx, plankCount + 2, seed + 11) - 0.5) * 18;
    const buttX = Math.floor(hash2Periodic(1, plankIdx, plankCount + 2, seed + 23) * 180) + 36;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;

      // Vertical staggered plank butt seam (wrapped mod size).
      let dxButt = Math.abs(x - buttX);
      if (dxButt > size * 0.5) dxButt = size - dxButt;
      const grooveX = 1 - smoothstep(0.6, 2.2, dxButt);
      const groove = Math.max(grooveY, grooveX);

      // Directional horizontal wood-grain rings with periodic fBm distortion.
      const offsetU = u + plankIdx * 0.37;
      const grainWarp = periodicFbm(offsetU, v, 4, 12, 3, seed + 47) * 0.28;
      const fineStreak = periodicValueNoise(offsetU, v, 8, 96, seed + 89);
      const microPore = periodicValueNoise(offsetU, v, 64, 64, seed + 127);
      const ringWave = Math.sin((v * 24 + grainWarp * 6.0) * Math.PI * 2) * 0.5 + 0.5;
      const fiber = ringWave * 0.56 + fineStreak * 0.44;

      // Organic weathering grime mottling and sun-bleached salt-dust streaks along grain.
      const grimeMottle = periodicFbm(u, v, 5, 5, 3, seed + 67);
      const saltStreak =
        smoothstep(0.6, 0.88, periodicFbm(offsetU, v, 3, 18, 2, seed + 149)) *
        (1 - groove * 0.7);
      const grimeDark = smoothstep(0.55, 0.86, grimeMottle);

      macroHeight[i] = clamp01(0.58 + bevelHighlight * 0.12 - groove * 0.5);
      microHeight[i] = clamp01(0.5 + (fiber - 0.5) * 0.42 + (microPore - 0.5) * 0.22);

      // Scrubbed plank bevel edges feel smoother than dusty crevices and raw grain pores.
      const edgeWearRough = baseRoughness + (0.5 - fiber) * 0.16 - bevelHighlight * 0.12;
      const rough = lerp(edgeWearRough + grimeDark * 0.08 + saltStreak * 0.1, 0.96, groove);
      roughness[i] = clamp01(Math.max(0.58, Math.min(0.98, rough)));

      const shade =
        plankTone +
        (fiber - 0.5) * 26 +
        bevelHighlight * 14 -
        grimeDark * 18 -
        groove * 52;
      const idx = i * 4;
      albedo[idx] = Math.round(Math.max(0, Math.min(255, br + shade + saltStreak * 20)));
      albedo[idx + 1] = Math.round(
        Math.max(0, Math.min(255, bg + shade * 0.86 + saltStreak * 18)),
      );
      albedo[idx + 2] = Math.round(
        Math.max(0, Math.min(255, bb + shade * 0.68 + saltStreak * 14)),
      );
      albedo[idx + 3] = 255;
    }
  }

  return {
    map: buildAlbedoCanvas(albedo, size),
    normalMap: buildTwoScaleNormalMap(macroHeight, microHeight, size, 4.6, 2.8),
    roughnessMap: buildRoughnessMap(roughness, size),
  };
}

function createHazardYellowPair(seed: number): PairedTextureResult {
  const size = TEX_SIZE;
  const [yr, yg, yb] = hexToRgb('#f2b632');
  const [dr, dg, db] = hexToRgb('#252b2f');
  const albedo = new Uint8ClampedArray(size * size * 4);
  const macroHeight = new Float32Array(size * size);
  const microHeight = new Float32Array(size * size);
  const roughness = new Float32Array(size * size);

  const period = 64; // Exact divisor of 256 for seamless 45-deg stripes.

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;

      const phase = ((x + y) % period) / period;
      const distEdge = Math.min(phase, Math.abs(phase - 0.5), 1 - phase);
      const isYellowBase = phase < 0.5;

      const wearNoise = periodicFbm(u, v, 14, 14, 3, seed + 19);
      const grimeMottle = periodicFbm(u, v, 5, 5, 3, seed + 43);
      const grit = periodicValueNoise(u, v, 72, 72, seed + 71);
      const scuff = periodicValueNoise(u, v, 48, 10, seed + 109);
      const saltDust = smoothstep(0.62, 0.88, periodicFbm(u, v, 4, 12, 2, seed + 137));

      const edgeWear =
        (1 - smoothstep(0.0, 0.068, distEdge)) * smoothstep(0.42, 0.72, wearNoise);
      const patchChip = smoothstep(0.76, 0.9, grimeMottle * 0.7 + wearNoise * 0.3);
      const totalWear = clamp01(edgeWear * 0.9 + patchChip * 0.55);
      const paintMask = isYellowBase ? 1 - totalWear : 0;

      // Yellow painted coat sits proud over dark anti-slip grit base.
      macroHeight[i] = clamp01(0.36 + paintMask * 0.32 - edgeWear * 0.14);
      microHeight[i] = clamp01(
        0.5 +
          (grit - 0.5) * (isYellowBase ? 0.18 : 0.44) +
          (scuff - 0.5) * 0.14,
      );

      const yellowRough = 0.34 + (grit - 0.5) * 0.08 + grimeMottle * 0.12 + saltDust * 0.18;
      const gritRough = 0.8 + (grit - 0.5) * 0.14 + saltDust * 0.08;
      roughness[i] = clamp01(lerp(gritRough, yellowRough, paintMask));

      const grime = (wearNoise - 0.5) * 16 + (grit - 0.5) * 14 - (grimeMottle - 0.45) * 18;
      const r = lerp(dr, yr, paintMask) + grime * (paintMask > 0.5 ? 0.85 : 0.65) + saltDust * 20;
      const g = lerp(dg, yg, paintMask) + grime * (paintMask > 0.5 ? 0.78 : 0.65) + saltDust * 18;
      const b = lerp(db, yb, paintMask) + grime * 0.55 + saltDust * 16;

      const idx = i * 4;
      albedo[idx] = Math.round(Math.max(0, Math.min(255, r)));
      albedo[idx + 1] = Math.round(Math.max(0, Math.min(255, g)));
      albedo[idx + 2] = Math.round(Math.max(0, Math.min(255, b)));
      albedo[idx + 3] = 255;
    }
  }

  return {
    map: buildAlbedoCanvas(albedo, size),
    normalMap: buildTwoScaleNormalMap(macroHeight, microHeight, size, 4.4, 2.8),
    roughnessMap: buildRoughnessMap(roughness, size),
  };
}

function createConveyorBeltTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(TEX_SIZE);
  ctx.fillStyle = '#2a3034';
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  // Subtle rubber grime mottling and coastal salt-dust streaks along belt edges.
  const rng = createRng(1414);
  for (let i = 0; i < 160; i++) {
    const px = rng() * TEX_SIZE;
    const py = rng() * TEX_SIZE;
    const pw = 8 + rng() * 34;
    const ph = 4 + rng() * 14;
    const isDust = rng() > 0.55;
    ctx.fillStyle = isDust
      ? `rgba(218, 212, 196, ${(0.04 + rng() * 0.06).toFixed(3)})`
      : `rgba(18, 22, 25, ${(0.08 + rng() * 0.1).toFixed(3)})`;
    ctx.fillRect(px, py, pw, ph);
  }
  // Industrial chevron rubber treads
  for (let x = 0; x < TEX_SIZE; x += 32) {
    ctx.fillStyle = '#3f484e';
    ctx.fillRect(x, 0, 8, TEX_SIZE);
    ctx.fillStyle = '#f2b632';
    ctx.fillRect(x + 2, 18, 4, 24);
    ctx.fillRect(x + 2, 214, 4, 24);
  }
  return configureTexture(c, THREE.SRGBColorSpace);
}

/**
 * Generates all procedural industrial salt-plant PBR texture sets (albedo,
 * wrapped Sobel normal map, and physical roughness map) at startup.
 * Zero external image files required.
 */
export function createProceduralTextureSet(): ProceduralTextureSet {
  const pairs: Record<string, PairedTextureResult> = {
    saltFloor: createSaltPair('#ede8dc', 101, false),
    saltMound: createSaltPair('#ddd6c6', 202, true),
    concreteFloor: createConcretePair('#c8c3b8', 128, false, 0.84, 303),
    concreteDarkFloor: createConcretePair('#6c7275', 128, true, 0.82, 404),
    concreteWall: createConcretePair('#9aa09e', 128, false, 0.85, 505),
    perimeterWall: createConcretePair('#c5c0b5', 128, false, 0.87, 606),
    rust: createCorrugatedMetalPair('#a8482a', '#6b2a17', 0.62, 0.9, 707),
    sea: createCorrugatedMetalPair('#1f5c63', '#0e3236', 0.48, 0.82, 808),
    signalYellow: createHazardYellowPair(909),
    steelDark: createDiamondSteelPair(1010),
    wood: createWoodPair('#9b7a52', 0.84, 1111),
    penetrableMetal: createCorrugatedMetalPair('#4b747a', '#f2b632', 0.46, 0.82, 1212),
    penetrableWood: createWoodPair('#b58f60', 0.8, 1313),
  };

  const maps: Record<string, THREE.CanvasTexture> = {};
  const normalMaps: Record<string, THREE.CanvasTexture> = {};
  const roughnessMaps: Record<string, THREE.CanvasTexture> = {};

  for (const [key, pair] of Object.entries(pairs)) {
    maps[key] = pair.map;
    normalMaps[key] = pair.normalMap;
    roughnessMaps[key] = pair.roughnessMap;
  }

  const conveyorBelt = createConveyorBeltTexture();

  return {
    maps,
    normalMaps,
    roughnessMaps,
    conveyorBelt,
    dispose: () => {
      for (const tex of Object.values(maps)) tex.dispose();
      for (const tex of Object.values(normalMaps)) tex.dispose();
      for (const tex of Object.values(roughnessMaps)) tex.dispose();
      conveyorBelt.dispose();
    },
  };
}
