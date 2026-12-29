import * as THREE from 'three';

export interface HeroCharacterTexturePack {
  faceMap: THREE.Texture | null;
  bodySkinMap: THREE.Texture | null;
  skinNormal: THREE.Texture | null;
  skinRoughness: THREE.Texture | null;
  camoMap: THREE.Texture | null;
  clothNormal: THREE.Texture | null;
  clothRoughness: THREE.Texture | null;
  hairMap: THREE.Texture | null;
  hairNormal: THREE.Texture | null;
  hairRoughness: THREE.Texture | null;
  leatherMap: THREE.Texture | null;
  leatherNormal: THREE.Texture | null;
  leatherRoughness: THREE.Texture | null;
  beretMap: THREE.Texture | null;
  beretNormal: THREE.Texture | null;
  beretRoughness: THREE.Texture | null;
  furCollarMap: THREE.Texture | null;
  furCollarNormal: THREE.Texture | null;
  quiltedTopMap: THREE.Texture | null;
  quiltedTopNormal: THREE.Texture | null;
  denimMap: THREE.Texture | null;
  denimNormal: THREE.Texture | null;
  stockingMap: THREE.Texture | null;
  stockingNormal: THREE.Texture | null;
  oliveGearMap: THREE.Texture | null;
  oliveGearNormal: THREE.Texture | null;
  packPatchMap: THREE.Texture | null;
  midriffMap: THREE.Texture | null;
  knitCuffMap: THREE.Texture | null;
  knitCuffNormal: THREE.Texture | null;
  aoDiscMap: THREE.Texture | null;
  dispose: () => void;
}

const TEX_SIZE = 512;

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
  isSRGB: boolean,
  repeatX = 1,
  repeatY = 1,
  clamp = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  if (clamp) {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  } else {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildTileableNoise(gridSize: number, seed: number): Float32Array {
  const rng = mulberry32(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = rng();
  }
  return grid;
}

function sampleTileable(grid: Float32Array, gridSize: number, u: number, v: number): number {
  const fx = ((u % 1) + 1) % 1 * gridSize;
  const fy = ((v % 1) + 1) % 1 * gridSize;
  const x0 = Math.floor(fx) % gridSize;
  const y0 = Math.floor(fy) % gridSize;
  const x1 = (x0 + 1) % gridSize;
  const y1 = (y0 + 1) % gridSize;
  const sx = fx - Math.floor(fx);
  const sy = fy - Math.floor(fy);
  const ux = sx * sx * (3 - 2 * sx);
  const uy = sy * sy * (3 - 2 * sy);

  const n00 = grid[y0 * gridSize + x0];
  const n10 = grid[y0 * gridSize + x1];
  const n01 = grid[y1 * gridSize + x0];
  const n11 = grid[y1 * gridSize + x1];
  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uy;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

/**
 * Generates a tileable two-scale Sobel tangent-space normal map from a heightfield.
 * Blending macro (radius 2) and fine (radius 1) Sobel kernels produces crisp tactile
 * micro-relief without shimmering noise artifacts.
 */
function heightfieldToNormalCanvas(
  height: Float32Array,
  size: number,
  macroStrength: number,
  microStrength: number,
): HTMLCanvasElement | null {
  const pair = makeCanvas(size, size);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const hAt = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Fine Sobel (radius 1)
      const tl1 = hAt(x - 1, y - 1);
      const t1 = hAt(x, y - 1);
      const tr1 = hAt(x + 1, y - 1);
      const l1 = hAt(x - 1, y);
      const r1 = hAt(x + 1, y);
      const bl1 = hAt(x - 1, y + 1);
      const b1 = hAt(x, y + 1);
      const br1 = hAt(x + 1, y + 1);

      const dx1 = (tr1 + 2 * r1 + br1) - (tl1 + 2 * l1 + bl1);
      const dy1 = (bl1 + 2 * b1 + br1) - (tl1 + 2 * t1 + tr1);

      // Macro Sobel (radius 2)
      const tl2 = hAt(x - 2, y - 2);
      const t2 = hAt(x, y - 2);
      const tr2 = hAt(x + 2, y - 2);
      const l2 = hAt(x - 2, y);
      const r2 = hAt(x + 2, y);
      const bl2 = hAt(x - 2, y + 2);
      const b2 = hAt(x, y + 2);
      const br2 = hAt(x + 2, y + 2);

      const dx2 = (tr2 + 2 * r2 + br2) - (tl2 + 2 * l2 + bl2);
      const dy2 = (bl2 + 2 * b2 + br2) - (tl2 + 2 * t2 + tr2);

      const nx = -(dx1 * microStrength + dx2 * macroStrength);
      const ny = (dy1 * microStrength + dy2 * macroStrength);
      const nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);

      const idx = (y * size + x) * 4;
      data[idx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function heightfieldToRoughnessCanvas(
  values: Float32Array,
  size: number,
): HTMLCanvasElement | null {
  const pair = makeCanvas(size, size);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let i = 0; i < size * size; i++) {
    const b = clampByte(values[i] * 255);
    const idx = i * 4;
    data[idx] = b;
    data[idx + 1] = b;
    data[idx + 2] = b;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Generates the luminous Caspian/Mediterranean female operator face map.
 *
 * UV CONTRACT (matches the sculpted head geometry in HeroOperatorModel.ts):
 *   phi = (u - 0.5) * 2 * PI   -> x = rx * sin(phi) * sin(theta), z = rz * cos(phi) * sin(theta)
 *   theta = (1 - v) * PI       -> y = ry * cos(theta)
 *   Therefore:
 *     u = 0.5 (px = 256) faces dead-center +Z!
 *     u < 0.5 (px < 256) is character RIGHT (-X, viewer's left).
 *     u > 0.5 (px > 256) is character LEFT  (+X, viewer's right).
 *     canvas py = 0 (v = 1) is crown top (+Y); py = 512 (v = 0) is chin bottom (-Y).
 */
function createFaceMap(): HTMLCanvasElement | null {
  const pair = makeCanvas(TEX_SIZE, TEX_SIZE);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  const S = TEX_SIZE;
  const cx = S * 0.5; // u = 0.5 -> +Z front

  // Warm natural porcelain-peach skin matching the 38 reference Diffuse renders
  const baseGrad = ctx.createLinearGradient(0, 0, 0, S);
  baseGrad.addColorStop(0.0, '#c8977e');
  baseGrad.addColorStop(0.28, '#e3baa1');
  baseGrad.addColorStop(0.55, '#dfb49a');
  baseGrad.addColorStop(0.76, '#cfa086');
  baseGrad.addColorStop(0.9, '#c18f75');
  baseGrad.addColorStop(1.0, '#b07e64');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, S, S);

  // Subtle ambient darkening near back seam (u = 0 / u = 1) under hair
  const seamGradL = ctx.createLinearGradient(0, 0, 128, 0);
  seamGradL.addColorStop(0, 'rgba(84, 48, 34, 0.34)');
  seamGradL.addColorStop(1, 'rgba(84, 48, 34, 0)');
  ctx.fillStyle = seamGradL;
  ctx.fillRect(0, 0, 128, S);

  const seamGradR = ctx.createLinearGradient(S - 128, 0, S, 0);
  seamGradR.addColorStop(0, 'rgba(84, 48, 34, 0)');
  seamGradR.addColorStop(1, 'rgba(84, 48, 34, 0.34)');
  ctx.fillStyle = seamGradR;
  ctx.fillRect(S - 128, 0, 128, S);

  // Soft warm forehead highlight
  const foreheadGlow = ctx.createRadialGradient(cx, 178, 8, cx, 185, 68);
  foreheadGlow.addColorStop(0, 'rgba(246, 200, 172, 0.36)');
  foreheadGlow.addColorStop(0.55, 'rgba(235, 184, 152, 0.14)');
  foreheadGlow.addColorStop(1, 'rgba(235, 184, 152, 0)');
  ctx.fillStyle = foreheadGlow;
  ctx.fillRect(cx - 78, 115, 156, 130);

  // Soft contour shading on temples and hollow of cheeks
  for (const side of [-1, 1]) {
    const temple = ctx.createRadialGradient(cx + side * 66, 215, 4, cx + side * 66, 215, 44);
    temple.addColorStop(0, 'rgba(128, 76, 56, 0.28)');
    temple.addColorStop(1, 'rgba(128, 76, 56, 0)');
    ctx.fillStyle = temple;
    ctx.fillRect(cx + side * 66 - 46, 170, 92, 90);

    // Sculpted jaw contour shadow
    const jaw = ctx.createRadialGradient(cx + side * 54, 336, 4, cx + side * 54, 336, 46);
    jaw.addColorStop(0, 'rgba(122, 68, 52, 0.32)');
    jaw.addColorStop(1, 'rgba(122, 68, 52, 0)');
    ctx.fillStyle = jaw;
    ctx.fillRect(cx + side * 54 - 48, 290, 96, 92);

    // Healthy warm peach-rose cheekbone blush
    const blush = ctx.createRadialGradient(cx + side * 42, 282, 4, cx + side * 42, 282, 36);
    blush.addColorStop(0, 'rgba(202, 102, 92, 0.44)');
    blush.addColorStop(0.6, 'rgba(196, 106, 92, 0.18)');
    blush.addColorStop(1, 'rgba(196, 106, 92, 0)');
    ctx.fillStyle = blush;
    ctx.fillRect(cx + side * 42 - 38, 246, 76, 74);

    // Soft cheekbone warm highlight
    const cheekHi = ctx.createRadialGradient(cx + side * 38, 265, 2, cx + side * 38, 265, 20);
    cheekHi.addColorStop(0, 'rgba(250, 210, 186, 0.28)');
    cheekHi.addColorStop(1, 'rgba(250, 210, 186, 0)');
    ctx.fillStyle = cheekHi;
    ctx.fillRect(cx + side * 38 - 22, 244, 44, 44);
  }

  // Soft chin center highlight + gentle underside chin shadow
  const chinHi = ctx.createRadialGradient(cx, 368, 2, cx, 368, 18);
  chinHi.addColorStop(0, 'rgba(246, 202, 174, 0.24)');
  chinHi.addColorStop(1, 'rgba(246, 202, 174, 0)');
  ctx.fillStyle = chinHi;
  ctx.fillRect(cx - 22, 348, 44, 40);

  const underChin = ctx.createRadialGradient(cx, 402, 10, cx, 408, 62);
  underChin.addColorStop(0, 'rgba(104, 60, 44, 0.38)');
  underChin.addColorStop(1, 'rgba(104, 60, 44, 0)');
  ctx.fillStyle = underChin;
  ctx.fillRect(cx - 72, 368, 144, 80);

  // Subtle nose bridge side shading, tip warmth, and delicate nostrils
  for (const side of [-1, 1]) {
    const bridgeShade = ctx.createLinearGradient(cx + side * 6, 240, cx + side * 16, 240);
    bridgeShade.addColorStop(0, 'rgba(128, 74, 56, 0.0)');
    bridgeShade.addColorStop(0.5, 'rgba(128, 74, 56, 0.34)');
    bridgeShade.addColorStop(1, 'rgba(128, 74, 56, 0.0)');
    ctx.fillStyle = bridgeShade;
    ctx.fillRect(cx + side * 6 - 10, 224, 24, 74);
  }
  const noseBridgeHi = ctx.createLinearGradient(cx, 228, cx, 296);
  noseBridgeHi.addColorStop(0, 'rgba(248, 212, 188, 0.16)');
  noseBridgeHi.addColorStop(0.75, 'rgba(248, 212, 188, 0.44)');
  noseBridgeHi.addColorStop(1, 'rgba(248, 212, 188, 0.12)');
  ctx.fillStyle = noseBridgeHi;
  ctx.beginPath();
  ctx.ellipse(cx, 266, 5.4, 32, 0, 0, Math.PI * 2);
  ctx.fill();

  const noseTip = ctx.createRadialGradient(cx, 294, 1, cx, 294, 14);
  noseTip.addColorStop(0, 'rgba(208, 126, 108, 0.34)');
  noseTip.addColorStop(1, 'rgba(208, 126, 108, 0)');
  ctx.fillStyle = noseTip;
  ctx.fillRect(cx - 16, 278, 32, 32);

  // Subtle nose base shadow & soft nostrils
  ctx.fillStyle = 'rgba(104, 56, 44, 0.32)';
  ctx.beginPath();
  ctx.ellipse(cx, 304, 15, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const side of [-1, 1]) {
    ctx.fillStyle = 'rgba(72, 34, 28, 0.68)';
    ctx.beginPath();
    ctx.ellipse(cx + side * 7.8, 302.5, 3.8, 2.2, side * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  // Philtrum faint groove
  ctx.strokeStyle = 'rgba(126, 74, 58, 0.22)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - 3.2, 308);
  ctx.quadraticCurveTo(cx - 2.6, 316, cx - 3.5, 321);
  ctx.moveTo(cx + 3.2, 308);
  ctx.quadraticCurveTo(cx + 2.6, 316, cx + 3.5, 321);
  ctx.stroke();

  // Natural muted dusty-rose sculpted lips matching close-up Diffuse renders
  const lipY = 330;
  const upperLipGrad = ctx.createLinearGradient(cx, lipY - 11, cx, lipY + 2);
  upperLipGrad.addColorStop(0, '#be7e76');
  upperLipGrad.addColorStop(0.7, '#a3645e');
  upperLipGrad.addColorStop(1, '#7d4440');
  ctx.fillStyle = upperLipGrad;
  ctx.beginPath();
  ctx.moveTo(cx - 23, lipY + 1.5);
  ctx.bezierCurveTo(cx - 15, lipY - 6.5, cx - 7, lipY - 10.8, cx - 3.4, lipY - 9.2);
  ctx.quadraticCurveTo(cx, lipY - 6.6, cx + 3.4, lipY - 9.2);
  ctx.bezierCurveTo(cx + 7, lipY - 10.8, cx + 15, lipY - 6.5, cx + 23, lipY + 1.5);
  ctx.quadraticCurveTo(cx, lipY + 3.8, cx - 23, lipY + 1.5);
  ctx.closePath();
  ctx.fill();

  const lowerLipGrad = ctx.createLinearGradient(cx, lipY + 1, cx, lipY + 16);
  lowerLipGrad.addColorStop(0, '#a86962');
  lowerLipGrad.addColorStop(0.45, '#c4867e');
  lowerLipGrad.addColorStop(1, '#a06860');
  ctx.fillStyle = lowerLipGrad;
  ctx.beginPath();
  ctx.moveTo(cx - 21, lipY + 1.8);
  ctx.quadraticCurveTo(cx, lipY + 4.2, cx + 21, lipY + 1.8);
  ctx.bezierCurveTo(cx + 15, lipY + 14.2, cx + 6.5, lipY + 15.6, cx, lipY + 15.2);
  ctx.bezierCurveTo(cx - 6.5, lipY + 15.6, cx - 15, lipY + 14.2, cx - 21, lipY + 1.8);
  ctx.closePath();
  ctx.fill();

  const lipSheen = ctx.createRadialGradient(cx, lipY + 8.0, 1, cx, lipY + 8.0, 10.5);
  lipSheen.addColorStop(0, 'rgba(255, 224, 218, 0.52)');
  lipSheen.addColorStop(1, 'rgba(255, 224, 218, 0)');
  ctx.fillStyle = lipSheen;
  ctx.beginPath();
  ctx.ellipse(cx, lipY + 8.4, 10.5, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(250, 212, 194, 0.34)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx - 7.5, lipY - 9.2);
  ctx.quadraticCurveTo(cx, lipY - 7.4, cx + 7.5, lipY - 9.2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(68, 22, 26, 0.82)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 23.5, lipY + 1.2);
  ctx.quadraticCurveTo(cx - 9, lipY + 2.8, cx, lipY + 2.2);
  ctx.quadraticCurveTo(cx + 9, lipY + 2.8, cx + 23.5, lipY + 1.2);
  ctx.stroke();

  const underLip = ctx.createRadialGradient(cx, lipY + 21, 1, cx, lipY + 21, 14);
  underLip.addColorStop(0, 'rgba(112, 64, 48, 0.36)');
  underLip.addColorStop(1, 'rgba(112, 64, 48, 0)');
  ctx.fillStyle = underLip;
  ctx.fillRect(cx - 16, lipY + 14, 32, 18);

  // Larger expressive symmetrical dark-hazel eyes & bold sculpted eyebrows
  const eyeY = 236;
  const eyeOffsetX = 31;
  const rng = mulberry32(99123);

  for (const side of [-1, 1]) {
    const ex = cx + side * eyeOffsetX;

    // Warm orbital socket depth so eyes read vividly from mid-range armory camera
    const socket = ctx.createRadialGradient(ex, eyeY - 4, 4, ex, eyeY - 2, 28);
    socket.addColorStop(0, 'rgba(114, 66, 52, 0.34)');
    socket.addColorStop(0.65, 'rgba(128, 76, 60, 0.16)');
    socket.addColorStop(1, 'rgba(128, 76, 60, 0)');
    ctx.fillStyle = socket;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY - 3, 27, 21, side * -0.06, 0, Math.PI * 2);
    ctx.fill();

    // Double-eyelid crease
    ctx.strokeStyle = 'rgba(92, 48, 38, 0.56)';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(ex - side * 16.5, eyeY - 10.5);
    ctx.quadraticCurveTo(ex + side * 1, eyeY - 16.0, ex + side * 18.5, eyeY - 8.5);
    ctx.stroke();

    // Larger almond eye aperture clip
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(ex - side * 17.2, eyeY + 2.2);
    ctx.bezierCurveTo(
      ex - side * 7.8,
      eyeY - 10.8,
      ex + side * 8.8,
      eyeY - 10.4,
      ex + side * 18.2,
      eyeY - 1.2,
    );
    ctx.bezierCurveTo(
      ex + side * 8.8,
      eyeY + 8.0,
      ex - side * 7.4,
      eyeY + 8.4,
      ex - side * 17.2,
      eyeY + 2.2,
    );
    ctx.closePath();
    ctx.clip();

    // Realistic warm ivory sclera
    const scleraGrad = ctx.createRadialGradient(ex, eyeY, 2, ex, eyeY, 19);
    scleraGrad.addColorStop(0, '#f2ece6');
    scleraGrad.addColorStop(0.76, '#dfd2ca');
    scleraGrad.addColorStop(1, '#ba9f92');
    ctx.fillStyle = scleraGrad;
    ctx.fillRect(ex - 20, eyeY - 14, 40, 28);

    // Subtle warm inner tear duct
    const duct = ctx.createRadialGradient(ex - side * 16, eyeY + 1.6, 0.5, ex - side * 16, eyeY + 1.6, 5.2);
    duct.addColorStop(0, 'rgba(194, 114, 108, 0.85)');
    duct.addColorStop(1, 'rgba(194, 114, 108, 0)');
    ctx.fillStyle = duct;
    ctx.fillRect(ex - 20, eyeY - 4, 40, 12);

    // Crisp determined steel-blue / cool slate-blue iris with radial striation
    const irisX = ex - side * 0.4;
    const irisY = eyeY - 0.6;
    const irisR = 9.0;
    const irisGrad = ctx.createRadialGradient(irisX, irisY + 1.4, 2.0, irisX, irisY, irisR);
    irisGrad.addColorStop(0, '#7ca2c4');
    irisGrad.addColorStop(0.48, '#486b8e');
    irisGrad.addColorStop(0.84, '#243a54');
    irisGrad.addColorStop(1, '#121e2c');
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.arc(irisX, irisY, irisR, 0, Math.PI * 2);
    ctx.fill();

    for (let s = 0; s < 28; s++) {
      const ang = (s / 28) * Math.PI * 2 + (rng() - 0.5) * 0.14;
      const r0 = 3.0;
      const r1 = irisR - 1.0;
      ctx.strokeStyle = s % 2 === 0 ? 'rgba(176, 208, 236, 0.44)' : 'rgba(18, 28, 42, 0.46)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(irisX + Math.cos(ang) * r0, irisY + Math.sin(ang) * r0);
      ctx.lineTo(irisX + Math.cos(ang) * r1, irisY + Math.sin(ang) * r1);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(10, 6, 8, 0.94)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(irisX, irisY, irisR - 0.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#070608';
    ctx.beginPath();
    ctx.arc(irisX, irisY, 4.1, 0, Math.PI * 2);
    ctx.fill();

    // Soft upper lid shadow across top of sclera/iris
    const lidShade = ctx.createLinearGradient(ex, eyeY - 12, ex, eyeY - 2);
    lidShade.addColorStop(0, 'rgba(32, 16, 16, 0.58)');
    lidShade.addColorStop(1, 'rgba(32, 16, 16, 0)');
    ctx.fillStyle = lidShade;
    ctx.fillRect(ex - 20, eyeY - 12, 40, 11);

    // Bright twin catchlights
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.beginPath();
    ctx.arc(irisX - 2.8, irisY - 2.9, 1.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(232, 244, 255, 0.72)';
    ctx.beginPath();
    ctx.arc(irisX + 3.0, irisY + 2.8, 1.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Crisp bold upper lash line & winged outer liner
    ctx.strokeStyle = '#110b0e';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - side * 17.2, eyeY + 1.8);
    ctx.bezierCurveTo(
      ex - side * 7.8,
      eyeY - 10.9,
      ex + side * 9.0,
      eyeY - 10.4,
      ex + side * 20.2,
      eyeY - 2.8,
    );
    ctx.stroke();

    ctx.lineWidth = 1.35;
    for (let l = 0; l < 7; l++) {
      const t = 0.42 + l * 0.095;
      const lx = ex + side * (t * 34 - 16);
      const ly = eyeY - 9.8 + (t - 0.5) * (t - 0.5) * 20;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.quadraticCurveTo(lx + side * (2.4 + l * 0.7), ly - 2.8, lx + side * (4.4 + l * 0.9), ly - 4.8);
      ctx.stroke();
    }

    // Defined soft lower lash line
    ctx.strokeStyle = 'rgba(54, 32, 28, 0.56)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(ex - side * 14.5, eyeY + 3.8);
    ctx.bezierCurveTo(
      ex - side * 5.2,
      eyeY + 8.6,
      ex + side * 8.2,
      eyeY + 8.2,
      ex + side * 17.6,
      eyeY - 0.4,
    );
    ctx.stroke();

    // Bold graceful arched warm taupe-brown eyebrow complementing ash-blonde hair
    const browY = eyeY - 24;
    ctx.fillStyle = '#54402e';
    ctx.beginPath();
    ctx.moveTo(ex - side * 19.5, browY + 2.8);
    ctx.quadraticCurveTo(ex + side * 1.5, browY - 7.8, ex + side * 12.8, browY - 5.8);
    ctx.quadraticCurveTo(ex + side * 21.5, browY - 2.2, ex + side * 24.8, browY + 3.0);
    ctx.quadraticCurveTo(ex + side * 18.8, browY + 0.0, ex + side * 10.8, browY - 1.4);
    ctx.quadraticCurveTo(ex + side * 0.5, browY - 1.6, ex - side * 18.2, browY + 7.2);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(62, 46, 32, 0.72)';
    ctx.lineWidth = 1.0;
    for (let b = 0; b < 14; b++) {
      const f = b / 13;
      const bx = ex + side * (-17 + f * 38);
      const by = browY + 3.2 - Math.sin(f * Math.PI * 0.88) * 6.8;
      ctx.beginPath();
      ctx.moveTo(bx, by + 2.2);
      ctx.lineTo(bx + side * (2.4 + f * 1.8), by - 2.8 + f * 2.4);
      ctx.stroke();
    }
  }

  // Signature small diagonal pale-beige adhesive bandage strip on right cheekbone (u < 0.5)
  ctx.save();
  ctx.translate(cx - 48, 274);
  ctx.rotate(-0.24);
  ctx.fillStyle = 'rgba(112, 72, 56, 0.32)';
  ctx.fillRect(-13, -3.5, 26, 9);
  ctx.fillStyle = '#e5d3bc';
  ctx.fillRect(-13, -4.5, 26, 8.2);
  ctx.fillStyle = '#f2e4d2';
  ctx.fillRect(-5, -4.2, 10, 7.6);
  ctx.strokeStyle = 'rgba(166, 136, 106, 0.65)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(-13, -4.5, 26, 8.2);
  ctx.restore();

  return canvas;
}

function createBodySkinMap(): HTMLCanvasElement | null {
  const pair = makeCanvas(TEX_SIZE, TEX_SIZE);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  const S = TEX_SIZE;
  const rng = mulberry32(4109);

  // Vertically uniform warm porcelain-peach skin so thigh/calf and neck/torso seams match cleanly
  ctx.fillStyle = '#dfb49a';
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 160; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const r = 18 + rng() * 52;
    const warm = rng() > 0.5;
    const color0 = warm ? 'rgba(242, 198, 170, 0.045)' : 'rgba(148, 88, 68, 0.05)';
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const px = x + ox;
        const py = y + oy;
        if (px + r < 0 || px - r > S || py + r < 0 || py - r > S) continue;
        const rg = ctx.createRadialGradient(px, py, 2, px, py, r);
        rg.addColorStop(0, color0);
        rg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(px - r, py - r, r * 2, r * 2);
      }
    }
  }

  return canvas;
}

function createSkinMaps(): { normal: HTMLCanvasElement | null; roughness: HTMLCanvasElement | null } {
  const S = TEX_SIZE;
  const g1 = buildTileableNoise(48, 1001);
  const g2 = buildTileableNoise(96, 1002);
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const n1 = sampleTileable(g1, 48, u, v);
      const n2 = sampleTileable(g2, 96, u, v);
      const h = n1 * 0.65 + n2 * 0.35;
      height[y * S + x] = h;
      // Soft satin-matte organic skin roughness (~0.58 - 0.66) so light wraps softly, never plastic
      rough[y * S + x] = 0.61 + (h - 0.5) * 0.08;
    }
  }

  return {
    normal: heightfieldToNormalCanvas(height, S, 0.06, 0.09),
    roughness: heightfieldToRoughnessCanvas(rough, S),
  };
}

function drawCamoBlotch(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rng: () => number,
  color: string,
): void {
  const pts = 7 + Math.floor(rng() * 5);
  const angle0 = rng() * Math.PI * 2;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < pts; i++) {
    const a = angle0 + (i / pts) * Math.PI * 2;
    const radScale = 0.58 + rng() * 0.56;
    const px = cx + Math.cos(a) * rx * radScale;
    const py = cy + Math.sin(a) * ry * radScale;
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      const pa = angle0 + ((i - 0.5) / pts) * Math.PI * 2;
      const cpx = cx + Math.cos(pa) * rx * (0.65 + rng() * 0.45);
      const cpy = cy + Math.sin(pa) * ry * (0.65 + rng() * 0.45);
      ctx.quadraticCurveTo(cpx, cpy, px, py);
    }
  }
  ctx.closePath();
  ctx.fill();
}

function createCamoMaps(): {
  albedo: HTMLCanvasElement | null;
  normal: HTMLCanvasElement | null;
  roughness: HTMLCanvasElement | null;
} {
  const S = TEX_SIZE;
  const pair = makeCanvas(S, S);
  if (!pair) return { albedo: null, normal: null, roughness: null };
  const [canvas, ctx] = pair;
  const rng = mulberry32(202607);

  // Authentic woodland tactical camo base (olive, deep forest, khaki-tan, earth brown)
  ctx.fillStyle = '#4e5a38';
  ctx.fillRect(0, 0, S, S);

  const layers: { count: number; color: string; rMin: number; rMax: number }[] = [
    { count: 52, color: '#2c3622', rMin: 26, rMax: 64 },
    { count: 44, color: '#8c7d56', rMin: 20, rMax: 50 },
    { count: 38, color: '#3e2f24', rMin: 18, rMax: 44 },
    { count: 30, color: '#647044', rMin: 14, rMax: 32 },
    { count: 22, color: '#21291a', rMin: 12, rMax: 24 },
  ];

  for (const layer of layers) {
    for (let i = 0; i < layer.count; i++) {
      const bx = rng() * S;
      const by = rng() * S;
      const rx = layer.rMin + rng() * (layer.rMax - layer.rMin);
      const ry = (layer.rMin + rng() * (layer.rMax - layer.rMin)) * (0.55 + rng() * 0.55);
      // Wrap blotches across tile edges for seamless UV tiling
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          if (bx + ox + rx < 0 || bx + ox - rx > S || by + oy + ry < 0 || by + oy - ry > S) {
            continue;
          }
          drawCamoBlotch(ctx, bx + ox, by + oy, rx, ry, rng, layer.color);
        }
      }
    }
  }

  // Subtle tactical ripstop grid overlay in albedo
  ctx.strokeStyle = 'rgba(10, 18, 28, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i < S; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, S);
    ctx.moveTo(0, i);
    ctx.lineTo(S, i);
    ctx.stroke();
  }

  // Paired ripstop twill weave normal & matte roughness (0.78 - 0.92)
  const nGrid = buildTileableNoise(32, 3030);
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const ripY = y % 16 === 0 ? 0.32 : 0;
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const ripX = x % 16 === 0 ? 0.32 : 0;
      const twill = ((x + y) & 3) < 2 ? 0.18 : -0.08;
      const fine = (((x & 1) ^ (y & 1)) === 0 ? 0.08 : -0.08);
      const macro = sampleTileable(nGrid, 32, x / S, v);
      const h = 0.5 + twill + fine + Math.max(ripX, ripY) * 0.45 + (macro - 0.5) * 0.18;
      height[y * S + x] = h;
      rough[y * S + x] = 0.80 + (macro - 0.5) * 0.10 + (Math.max(ripX, ripY) > 0 ? 0.04 : 0);
    }
  }

  return {
    albedo: canvas,
    normal: heightfieldToNormalCanvas(height, S, 0.38, 0.65),
    roughness: heightfieldToRoughnessCanvas(rough, S),
  };
}

function createHairMaps(): {
  albedo: HTMLCanvasElement | null;
  normal: HTMLCanvasElement | null;
  roughness: HTMLCanvasElement | null;
} {
  const S = TEX_SIZE;
  const pair = makeCanvas(S, S);
  if (!pair) return { albedo: null, normal: null, roughness: null };
  const [canvas, ctx] = pair;
  const rng = mulberry32(5512);

  // Richer ash-blonde layered hair (#BFA46B base, dark espresso lock grooves, sunlit ribbons)
  ctx.fillStyle = '#bfa46b';
  ctx.fillRect(0, 0, S, S);

  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  for (let x = 0; x < S; x++) {
    const strand = 0.3 + rng() * 0.7;
    const isHi = rng() > 0.8;
    const isDarkStreak = rng() > 0.8;
    const r = isDarkStreak
      ? 42 + Math.floor(rng() * 24)
      : isHi
        ? 226 + Math.floor(rng() * 22)
        : 132 + Math.floor(strand * 56);
    const g = isDarkStreak
      ? 31 + Math.floor(rng() * 19)
      : isHi
        ? 204 + Math.floor(rng() * 20)
        : 110 + Math.floor(strand * 50);
    const b = isDarkStreak
      ? 20 + Math.floor(rng() * 13)
      : isHi
        ? 144 + Math.floor(rng() * 24)
        : 66 + Math.floor(strand * 40);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, 0, 1, S);

    for (let y = 0; y < S; y++) {
      const wave = Math.sin((y / S) * Math.PI * 2 + x * 0.14) * 0.08;
      height[y * S + x] = strand + wave;
      rough[y * S + x] = isHi ? 0.32 : 0.42 + (1 - strand) * 0.18;
    }
  }

  // Soft organically spaced, vertically tapered lock shadows (avoids uniform barcode striping)
  const grooveCount = 10;
  for (let i = 0; i < grooveCount; i++) {
    const baseX = rng() * S;
    const width = 4 + rng() * 4.5;
    const amp = 2.5 + rng() * 4;
    const phase = rng() * Math.PI * 2;
    const coreAlpha = 0.24 + rng() * 0.1;

    const outerGrad = ctx.createLinearGradient(0, 0, 0, S);
    outerGrad.addColorStop(0.0, 'rgba(46, 34, 20, 0)');
    outerGrad.addColorStop(0.28, 'rgba(46, 34, 20, 0.12)');
    outerGrad.addColorStop(0.72, 'rgba(46, 34, 20, 0.12)');
    outerGrad.addColorStop(1.0, 'rgba(46, 34, 20, 0)');

    const coreGrad = ctx.createLinearGradient(0, 0, 0, S);
    coreGrad.addColorStop(0.0, 'rgba(46, 34, 20, 0)');
    coreGrad.addColorStop(0.28, `rgba(46, 34, 20, ${coreAlpha.toFixed(3)})`);
    coreGrad.addColorStop(0.72, `rgba(46, 34, 20, ${coreAlpha.toFixed(3)})`);
    coreGrad.addColorStop(1.0, 'rgba(46, 34, 20, 0)');

    for (const ox of [-S, 0, S]) {
      const trace = (): void => {
        ctx.beginPath();
        for (let y = 0; y <= S; y += 8) {
          const px = baseX + ox + Math.sin((y / S) * Math.PI * 2 + phase) * amp;
          if (y === 0) ctx.moveTo(px, y);
          else ctx.lineTo(px, y);
        }
      };
      ctx.lineCap = 'round';
      ctx.strokeStyle = outerGrad;
      ctx.lineWidth = width * 1.9;
      trace();
      ctx.stroke();

      ctx.strokeStyle = coreGrad;
      ctx.lineWidth = width * 0.9;
      trace();
      ctx.stroke();
    }

    const halfW = Math.ceil(width * 0.9);
    for (let y = 0; y < S; y++) {
      const vTaper = Math.sin((y / S) * Math.PI);
      const center = baseX + Math.sin((y / S) * Math.PI * 2 + phase) * amp;
      const row = y * S;
      for (let dx = -halfW; dx <= halfW; dx++) {
        const wx = ((Math.round(center + dx) % S) + S) % S;
        const falloff = (1 - Math.abs(dx) / (halfW + 1)) * vTaper;
        height[row + wx] = Math.max(0.0, height[row + wx] - 0.1 * falloff);
      }
    }
  }

  // Soft two-pass sunlit golden-blonde highlight ribbons reinforcing layered bob volume
  const ribbonCount = 8;
  for (let i = 0; i < ribbonCount; i++) {
    const baseX = rng() * S;
    const width = 4 + rng() * 3;
    const amp = 2 + rng() * 3.5;
    const phase = rng() * Math.PI * 2;
    const coreAlpha = 0.24 + rng() * 0.08;

    const outerGrad = ctx.createLinearGradient(0, 0, 0, S);
    outerGrad.addColorStop(0.0, 'rgba(248, 232, 184, 0)');
    outerGrad.addColorStop(0.3, 'rgba(248, 232, 184, 0.14)');
    outerGrad.addColorStop(0.7, 'rgba(248, 232, 184, 0.14)');
    outerGrad.addColorStop(1.0, 'rgba(248, 232, 184, 0)');

    const coreGrad = ctx.createLinearGradient(0, 0, 0, S);
    coreGrad.addColorStop(0.0, 'rgba(248, 232, 184, 0)');
    coreGrad.addColorStop(0.3, `rgba(248, 232, 184, ${coreAlpha.toFixed(3)})`);
    coreGrad.addColorStop(0.7, `rgba(248, 232, 184, ${coreAlpha.toFixed(3)})`);
    coreGrad.addColorStop(1.0, 'rgba(248, 232, 184, 0)');

    for (const ox of [-S, 0, S]) {
      const trace = (): void => {
        ctx.beginPath();
        for (let y = 0; y <= S; y += 8) {
          const px = baseX + ox + Math.sin((y / S) * Math.PI * 2 + phase) * amp;
          if (y === 0) ctx.moveTo(px, y);
          else ctx.lineTo(px, y);
        }
      };
      ctx.lineCap = 'round';
      ctx.strokeStyle = outerGrad;
      ctx.lineWidth = width * 1.9;
      trace();
      ctx.stroke();

      ctx.strokeStyle = coreGrad;
      ctx.lineWidth = width * 0.9;
      trace();
      ctx.stroke();
    }

    const halfW = Math.ceil(width * 0.9);
    for (let y = 0; y < S; y++) {
      const vTaper = Math.sin((y / S) * Math.PI);
      const center = baseX + Math.sin((y / S) * Math.PI * 2 + phase) * amp;
      const row = y * S;
      for (let dx = -halfW; dx <= halfW; dx++) {
        const wx = ((Math.round(center + dx) % S) + S) % S;
        const falloff = (1 - Math.abs(dx) / (halfW + 1)) * vTaper;
        height[row + wx] = Math.min(1.0, height[row + wx] + 0.08 * falloff);
      }
    }
  }

  // Stronger root-depth shading at top, warm golden sheen band, and subtle lower tip shadow
  const rootShade = ctx.createLinearGradient(0, 0, 0, S * 0.28);
  rootShade.addColorStop(0, 'rgba(64, 48, 26, 0.58)');
  rootShade.addColorStop(1, 'rgba(64, 48, 26, 0)');
  ctx.fillStyle = rootShade;
  ctx.fillRect(0, 0, S, S * 0.28);

  const sheen = ctx.createLinearGradient(0, S * 0.28, 0, S * 0.58);
  sheen.addColorStop(0, 'rgba(255, 240, 198, 0)');
  sheen.addColorStop(0.5, 'rgba(255, 244, 206, 0.38)');
  sheen.addColorStop(1, 'rgba(255, 240, 198, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, S * 0.28, S, S * 0.3);

  const tipShade = ctx.createLinearGradient(0, S * 0.82, 0, S);
  tipShade.addColorStop(0, 'rgba(74, 56, 32, 0)');
  tipShade.addColorStop(1, 'rgba(74, 56, 32, 0.28)');
  ctx.fillStyle = tipShade;
  ctx.fillRect(0, S * 0.82, S, S * 0.18);

  return {
    albedo: canvas,
    normal: heightfieldToNormalCanvas(height, S, 0.35, 0.9),
    roughness: heightfieldToRoughnessCanvas(rough, S),
  };
}

function createLeatherMaps(): {
  albedo: HTMLCanvasElement | null;
  normal: HTMLCanvasElement | null;
  roughness: HTMLCanvasElement | null;
} {
  const S = TEX_SIZE;
  const pair = makeCanvas(S, S);
  if (!pair) return { albedo: null, normal: null, roughness: null };
  const [canvas, ctx] = pair;
  const rng = mulberry32(7733);

  // Sleek smooth deep charcoal-espresso combat leather (zero high-freq glitter/static!)
  const g1 = buildTileableNoise(12, 7101);
  const g2 = buildTileableNoise(28, 7102);
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);

  const img = ctx.createImageData(S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const macro = sampleTileable(g1, 12, u, v);
      const fine = sampleTileable(g2, 28, u, v);
      const h = macro * 0.65 + fine * 0.35;
      height[y * S + x] = h;
      // Satin combat leather roughness (~0.52 - 0.64) for clean soft specular highlights
      rough[y * S + x] = 0.58 + (0.5 - h) * 0.11;

      const idx = (y * S + x) * 4;
      // Smooth charcoal-espresso leather (#19181d - #28252e)
      d[idx] = clampByte(25 + h * 15);
      d[idx + 1] = clampByte(24 + h * 13);
      d[idx + 2] = clampByte(29 + h * 17);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Very subtle tailored leather creases & stitched panel lines
  for (let i = 0; i < 18; i++) {
    const y0 = rng() * S;
    ctx.strokeStyle = 'rgba(10, 9, 14, 0.22)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(rng() * S * 0.35, y0);
    ctx.quadraticCurveTo(S * 0.5, y0 + (rng() - 0.5) * 10, S * (0.65 + rng() * 0.35), y0 + (rng() - 0.5) * 8);
    ctx.stroke();
  }

  return {
    albedo: canvas,
    normal: heightfieldToNormalCanvas(height, S, 0.08, 0.12),
    roughness: heightfieldToRoughnessCanvas(rough, S),
  };
}

function createBeretMaps(): {
  albedo: HTMLCanvasElement | null;
  normal: HTMLCanvasElement | null;
  roughness: HTMLCanvasElement | null;
} {
  const S = TEX_SIZE;
  const pair = makeCanvas(S, S);
  if (!pair) return { albedo: null, normal: null, roughness: null };
  const [canvas, ctx] = pair;

  const g1 = buildTileableNoise(24, 9001);
  const g2 = buildTileableNoise(128, 9002);
  const height = new Float32Array(S * S);
  const rough = new Float32Array(S * S);
  const img = ctx.createImageData(S, S);
  const d = img.data;

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const macro = sampleTileable(g1, 24, u, v);
      const fiber = sampleTileable(g2, 128, u, v);
      const h = macro * 0.45 + fiber * 0.55;
      height[y * S + x] = h;
      rough[y * S + x] = 0.85 + (h - 0.5) * 0.1;

      const idx = (y * S + x) * 4;
      // Deep crimson-burgundy wool felt centered around #6B0F17 / #42080D
      d[idx] = clampByte(78 + h * 46);
      d[idx + 1] = clampByte(11 + h * 11);
      d[idx + 2] = clampByte(17 + h * 14);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    albedo: canvas,
    normal: heightfieldToNormalCanvas(height, S, 0.35, 0.95),
    roughness: heightfieldToRoughnessCanvas(rough, S),
  };
}

function createFurCollarMaps(): {
  albedo: HTMLCanvasElement | null;
  normal: HTMLCanvasElement | null;
} {
  const S = TEX_SIZE;
  const pair = makeCanvas(S, S);
  if (!pair) return { albedo: null, normal: null };
  const [canvas, ctx] = pair;
  const rng = mulberry32(31415);

  ctx.fillStyle = '#7c6745';
  ctx.fillRect(0, 0, S, S);

  const height = new Float32Array(S * S);
  const g1 = buildTileableNoise(36, 3142);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      height[y * S + x] = sampleTileable(g1, 36, x / S, y / S) * 0.65;
    }
  }

  for (let i = 0; i < 4200; i++) {
    const fx = rng() * S;
    const fy = rng() * S;
    const len = 10 + rng() * 16;
    const ang = Math.PI * 0.5 + (rng() - 0.5) * 0.9;
    const tone = rng();
    ctx.strokeStyle =
      tone > 0.76
        ? 'rgba(192, 168, 124, 0.76)'
        : tone > 0.34
          ? 'rgba(138, 116, 80, 0.80)'
          : 'rgba(66, 52, 34, 0.82)';
    ctx.lineWidth = 1.2 + rng() * 1.4;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx + Math.cos(ang) * len, fy + Math.sin(ang) * len);
    ctx.stroke();

    const ix = Math.floor(fx) % S;
    const iy = Math.floor(fy) % S;
    height[iy * S + ix] = Math.min(1, height[iy * S + ix] + tone * 0.45);
  }

  return {
    albedo: canvas,
    normal: heightfieldToNormalCanvas(height, S, 0.45, 0.9),
  };
}

function createQuiltedTopMaps(): {
  albedo: HTMLCanvasElement | null;
  normal: HTMLCanvasElement | null;
} {
  const S = TEX_SIZE;
  const pair = makeCanvas(S, S);
  if (!pair) return { albedo: null, normal: null };
  const [canvas, ctx] = pair;
  const height = new Float32Array(S * S);
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const cells = 8;

  for (let y = 0; y < S; y++) {
    const v = (y / S) * cells;
    const fv = v - Math.floor(v);
    for (let x = 0; x < S; x++) {
      const u = (x / S) * cells;
      const fu = u - Math.floor(u);
      // Slight rounded puffy brick-crimson quilted squares with recessed stitched seams
      const dx = Math.abs(fu - 0.5) * 2;
      const dy = Math.abs(fv - 0.5) * 2;
      const pillow = Math.max(0, 1 - Math.pow(dx, 3.2)) * Math.max(0, 1 - Math.pow(dy, 3.2));
      const seam = Math.min(dx, dy) > 0.88 || Math.max(dx, dy) > 0.92 ? 1 : 0;
      const h = seam ? 0.08 : 0.25 + pillow * 0.75;
      height[y * S + x] = h;

      const idx = (y * S + x) * 4;
      const lum = seam ? 0.36 : 0.74 + pillow * 0.36;
      d[idx] = clampByte(143 * lum);
      d[idx + 1] = clampByte(46 * lum);
      d[idx + 2] = clampByte(34 * lum);
      d[idx + 3] = 255;
    }
  }
  // Wide dark olive-brown vertically ribbed knit under-bust hem band (bottom 20% of texture)
  const bandTopY = Math.floor(S * 0.8);
  for (let y = bandTopY; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const rib = 0.5 + 0.5 * Math.sin((x / S) * Math.PI * 108);
      const idx = (y * S + x) * 4;
      const shade = 0.72 + rib * 0.42;
      d[idx] = clampByte(74 * shade);
      d[idx + 1] = clampByte(65 * shade);
      d[idx + 2] = clampByte(54 * shade);
      d[idx + 3] = 255;
      height[y * S + x] = 0.25 + rib * 0.55;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle dark stitch ticks along horizontal/vertical seams (upper quilted area only)
  ctx.strokeStyle = 'rgba(42, 11, 8, 0.72)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= cells; i++) {
    const p = (i / cells) * S;
    if (p < bandTopY) {
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(S, p);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, bandTopY);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(26, 20, 14, 0.88)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, bandTopY);
  ctx.lineTo(S, bandTopY);
  ctx.stroke();

  return {
    albedo: canvas,
    normal: heightfieldToNormalCanvas(height, S, 0.65, 1.15),
  };
}

function createDenimMaps(): {
  albedo: HTMLCanvasElement | null;
  normal: HTMLCanvasElement | null;
} {
  const S = TEX_SIZE;
  const pair = makeCanvas(S, S);
  if (!pair) return { albedo: null, normal: null };
  const [canvas, ctx] = pair;
  const g1 = buildTileableNoise(24, 6201);
  const height = new Float32Array(S * S);
  const img = ctx.createImageData(S, S);
  const d = img.data;

  for (let y = 0; y < S; y++) {
    const v = y / S;
    const fadeBand = 0.5 + 0.5 * Math.sin(v * Math.PI);
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const twill = ((x * 2 + y) & 7) < 3 ? 0.14 : -0.06;
      const wash = sampleTileable(g1, 24, u, v);
      const h = 0.5 + twill + (wash - 0.5) * 0.25;
      height[y * S + x] = h;

      // Medium distressed indigo denim (#3B5778 -> #5A7A9E faded highlights, #25374D grain)
      const f = (wash - 0.35) * 0.35 + fadeBand * 0.22 + twill * 0.25;
      const idx = (y * S + x) * 4;
      d[idx] = clampByte(59 + f * 48);
      d[idx + 1] = clampByte(87 + f * 58);
      d[idx + 2] = clampByte(120 + f * 66);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle golden-ochre double-stitch accents + pocket outlines & distressed fade spot
  ctx.strokeStyle = 'rgba(182, 138, 72, 0.52)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  ctx.beginPath();
  ctx.moveTo(0, S * 0.08);
  ctx.lineTo(S, S * 0.08);
  ctx.moveTo(0, S * 0.9);
  ctx.lineTo(S, S * 0.9);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle back/front stitched pocket silhouettes
  ctx.strokeStyle = 'rgba(30, 44, 62, 0.45)';
  ctx.lineWidth = 2.4;
  ctx.strokeRect(S * 0.14, S * 0.24, S * 0.22, S * 0.34);
  ctx.strokeRect(S * 0.64, S * 0.24, S * 0.22, S * 0.34);
  // Subtle worn circular distressing mark matching reference close-up rear view
  const wear = ctx.createRadialGradient(S * 0.25, S * 0.44, 2, S * 0.25, S * 0.44, 20);
  wear.addColorStop(0, 'rgba(186, 204, 224, 0.52)');
  wear.addColorStop(0.6, 'rgba(142, 168, 198, 0.22)');
  wear.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = wear;
  ctx.fillRect(S * 0.18, S * 0.34, S * 0.14, S * 0.2);

  return {
    albedo: canvas,
    normal: heightfieldToNormalCanvas(height, S, 0.28, 0.65),
  };
}

function createStockingMaps(): {
  albedo: HTMLCanvasElement | null;
  normal: HTMLCanvasElement | null;
} {
  const S = TEX_SIZE;
  const pair = makeCanvas(S, S);
  if (!pair) return { albedo: null, normal: null };
  const [canvas, ctx] = pair;
  const height = new Float32Array(S * S);
  const img = ctx.createImageData(S, S);
  const d = img.data;

  // Semi-opaque dark espresso-brown sheer knit blending subtly over warm skin tone
  // Note: v = 0 is bottom (ankle/boot), v = 1 is top (scalloped dark lace cuff at top 18% of texture)
  for (let y = 0; y < S; y++) {
    const vNorm = 1 - y / S; // 1 = top of thigh stocking
    const isLaceBand = vNorm > 0.8;
    for (let x = 0; x < S; x++) {
      const knit = (((x & 3) === 0) ? 0.14 : 0) + (((y & 3) === 0) ? 0.1 : 0);
      const uNorm = x / S;
      const scallop = Math.sin(uNorm * Math.PI * 16) * 0.025;
      const inLace = vNorm > 0.81 + scallop;
      const lacePattern = inLace
        ? 0.5 + 0.5 * Math.sin(uNorm * Math.PI * 48) * Math.cos(vNorm * Math.PI * 36)
        : 0;
      const sheer = Math.sin(uNorm * Math.PI * 2) * 0.08 + 0.12;
      const idx = (y * S + x) * 4;

      if (inLace) {
        height[y * S + x] = 0.72 + lacePattern * 0.25;
        const alpha = lacePattern > 0.25 ? 0.92 : 0.48;
        d[idx] = clampByte(223 * (1 - alpha) + 26 * alpha);
        d[idx + 1] = clampByte(180 * (1 - alpha) + 18 * alpha);
        d[idx + 2] = clampByte(154 * (1 - alpha) + 16 * alpha);
        d[idx + 3] = 255;
      } else {
        height[y * S + x] = 0.35 + knit;
        const tint = isLaceBand ? 0.82 : 0.68 - sheer * 0.18;
        d[idx] = clampByte(223 * (1 - tint) + 61 * tint);
        d[idx + 1] = clampByte(180 * (1 - tint) + 43 * tint);
        d[idx + 2] = clampByte(154 * (1 - tint) + 36 * tint);
        d[idx + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    albedo: canvas,
    normal: heightfieldToNormalCanvas(height, S, 0.22, 0.52),
  };
}

function createOliveGearMaps(): {
  albedo: HTMLCanvasElement | null;
  normal: HTMLCanvasElement | null;
} {
  const S = TEX_SIZE;
  const pair = makeCanvas(S, S);
  if (!pair) return { albedo: null, normal: null };
  const [canvas, ctx] = pair;
  const rng = mulberry32(8421);
  const g1 = buildTileableNoise(20, 8422);
  const g2 = buildTileableNoise(56, 8423);
  const height = new Float32Array(S * S);
  const img = ctx.createImageData(S, S);
  const d = img.data;

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const macro = sampleTileable(g1, 20, u, v);
      const weave = sampleTileable(g2, 56, u, v);
      const h = macro * 0.6 + weave * 0.4;
      height[y * S + x] = h;
      // Matte dark olive-brown tactical canvas/leather (#3E3C2D / #27261D / #565340)
      const idx = (y * S + x) * 4;
      d[idx] = clampByte(42 + h * 40);
      d[idx + 1] = clampByte(40 + h * 37);
      d[idx + 2] = clampByte(30 + h * 28);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle heavy-duty wear creases & panel stitch lines
  for (let i = 0; i < 22; i++) {
    const y0 = rng() * S;
    ctx.strokeStyle = 'rgba(20, 19, 14, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    ctx.quadraticCurveTo(S * 0.5, y0 + (rng() - 0.5) * 12, S, y0 + (rng() - 0.5) * 10);
    ctx.stroke();
  }

  return {
    albedo: canvas,
    normal: heightfieldToNormalCanvas(height, S, 0.16, 0.28),
  };
}

function createPackPatchCanvas(): HTMLCanvasElement | null {
  const S = 128;
  const pair = makeCanvas(S, S);
  if (!pair) return null;
  const [canvas, ctx] = pair;

  // Original DƏMİR SAHİL dark tactical Velcro patch with crimson-gold chevron & star
  ctx.fillStyle = '#24231c';
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = '#6c6852';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, S - 16, S - 16);

  ctx.strokeStyle = '#c8242c';
  ctx.lineWidth = 9;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(30, 82);
  ctx.lineTo(64, 42);
  ctx.lineTo(98, 82);
  ctx.stroke();

  ctx.strokeStyle = '#f2b632';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(42, 94);
  ctx.lineTo(64, 68);
  ctx.lineTo(86, 94);
  ctx.stroke();

  ctx.fillStyle = '#f2b632';
  ctx.beginPath();
  ctx.arc(64, 28, 6, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}

function createMidriffSkinMap(): HTMLCanvasElement | null {
  const S = TEX_SIZE;
  const pair = makeCanvas(S, S);
  if (!pair) return null;
  const [canvas, ctx] = pair;

  const grad = ctx.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, '#c8957a');
  grad.addColorStop(0.28, '#e3baa1');
  grad.addColorStop(0.65, '#dfb49a');
  grad.addColorStop(1, '#c49279');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  // Remember UV contract: u = 0.5 (cx = 256) faces dead-center +Z!
  const cx = S * 0.5;
  // Soft vertical abdominal linea alba contour & sculpted rib/waist shading
  const linea = ctx.createLinearGradient(cx - 10, S * 0.25, cx + 10, S * 0.25);
  linea.addColorStop(0, 'rgba(154, 98, 78, 0)');
  linea.addColorStop(0.5, 'rgba(154, 98, 78, 0.26)');
  linea.addColorStop(1, 'rgba(154, 98, 78, 0)');
  ctx.fillStyle = linea;
  ctx.fillRect(cx - 10, S * 0.28, 20, S * 0.36);

  // Soft sunlit highlight flanking front torso center
  for (const side of [-1, 1]) {
    const abHi = ctx.createRadialGradient(cx + side * 26, S * 0.55, 4, cx + side * 26, S * 0.55, 42);
    abHi.addColorStop(0, 'rgba(250, 222, 202, 0.26)');
    abHi.addColorStop(1, 'rgba(250, 222, 202, 0)');
    ctx.fillStyle = abHi;
    ctx.fillRect(cx + side * 26 - 44, S * 0.38, 88, S * 0.34);
  }

  // Subtle toned vertical oval navel shadow
  const navel = ctx.createRadialGradient(cx, S * 0.72, 1, cx, S * 0.72, 9);
  navel.addColorStop(0, 'rgba(92, 48, 36, 0.65)');
  navel.addColorStop(0.55, 'rgba(136, 78, 60, 0.28)');
  navel.addColorStop(1, 'rgba(136, 78, 60, 0)');
  ctx.fillStyle = navel;
  ctx.beginPath();
  ctx.ellipse(cx, S * 0.72, 4.5, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}

function createKnitCuffMaps(): {
  albedo: HTMLCanvasElement | null;
  normal: HTMLCanvasElement | null;
} {
  const S = 256;
  const pair = makeCanvas(S, S);
  if (!pair) return { albedo: null, normal: null };
  const [canvas, ctx] = pair;
  const height = new Float32Array(S * S);
  const img = ctx.createImageData(S, S);
  const d = img.data;

  // Warm khaki-brown ribbed sweater knit (#7a6b58 / #524638) matching jacket wrist cuffs
  for (let y = 0; y < S; y++) {
    const knitY = 0.5 + 0.5 * Math.sin((y / S) * Math.PI * 48);
    for (let x = 0; x < S; x++) {
      const rib = 0.5 + 0.5 * Math.sin((x / S) * Math.PI * 44);
      const h = rib * 0.78 + knitY * 0.22;
      height[y * S + x] = h;
      const shade = 0.68 + h * 0.44;
      const idx = (y * S + x) * 4;
      d[idx] = clampByte(118 * shade);
      d[idx + 1] = clampByte(103 * shade);
      d[idx + 2] = clampByte(84 * shade);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  return {
    albedo: canvas,
    normal: heightfieldToNormalCanvas(height, S, 0.45, 0.85),
  };
}

function createAODiscCanvas(): HTMLCanvasElement | null {
  const S = 256;
  const pair = makeCanvas(S, S);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  ctx.clearRect(0, 0, S, S);
  const g = ctx.createRadialGradient(S * 0.5, S * 0.5, 10, S * 0.5, S * 0.5, S * 0.48);
  g.addColorStop(0.0, 'rgba(6, 9, 14, 0.62)');
  g.addColorStop(0.45, 'rgba(8, 12, 18, 0.34)');
  g.addColorStop(0.8, 'rgba(10, 14, 20, 0.08)');
  g.addColorStop(1.0, 'rgba(10, 14, 20, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return canvas;
}

export function createHeroCharacterTexturePack(): HeroCharacterTexturePack {
  const created: THREE.Texture[] = [];
  const register = (tex: THREE.CanvasTexture | null): THREE.Texture | null => {
    if (tex) created.push(tex);
    return tex;
  };

  const faceCanvas = createFaceMap();
  const bodySkinCanvas = createBodySkinMap();
  const skin = createSkinMaps();
  const camo = createCamoMaps();
  const hair = createHairMaps();
  const leather = createLeatherMaps();
  const beret = createBeretMaps();
  const furCollar = createFurCollarMaps();
  const quiltedTop = createQuiltedTopMaps();
  const denim = createDenimMaps();
  const stocking = createStockingMaps();
  const oliveGear = createOliveGearMaps();
  const packPatch = createPackPatchCanvas();
  const midriffCanvas = createMidriffSkinMap();
  const knitCuff = createKnitCuffMaps();
  const aoCanvas = createAODiscCanvas();

  return {
    faceMap: register(faceCanvas ? finalizeTexture(faceCanvas, true, 1, 1, true) : null),
    bodySkinMap: register(bodySkinCanvas ? finalizeTexture(bodySkinCanvas, true, 1, 1) : null),
    skinNormal: register(skin.normal ? finalizeTexture(skin.normal, false, 2, 2) : null),
    skinRoughness: register(skin.roughness ? finalizeTexture(skin.roughness, false, 2, 2) : null),
    camoMap: register(camo.albedo ? finalizeTexture(camo.albedo, true, 1.35, 1.35) : null),
    clothNormal: register(camo.normal ? finalizeTexture(camo.normal, false, 3, 3) : null),
    clothRoughness: register(camo.roughness ? finalizeTexture(camo.roughness, false, 3, 3) : null),
    hairMap: register(hair.albedo ? finalizeTexture(hair.albedo, true, 2, 1) : null),
    hairNormal: register(hair.normal ? finalizeTexture(hair.normal, false, 2, 1) : null),
    hairRoughness: register(hair.roughness ? finalizeTexture(hair.roughness, false, 2, 1) : null),
    leatherMap: register(leather.albedo ? finalizeTexture(leather.albedo, true, 2, 2) : null),
    leatherNormal: register(leather.normal ? finalizeTexture(leather.normal, false, 2, 2) : null),
    leatherRoughness: register(leather.roughness ? finalizeTexture(leather.roughness, false, 2, 2) : null),
    beretMap: register(beret.albedo ? finalizeTexture(beret.albedo, true, 2, 2) : null),
    beretNormal: register(beret.normal ? finalizeTexture(beret.normal, false, 2, 2) : null),
    beretRoughness: register(beret.roughness ? finalizeTexture(beret.roughness, false, 2, 2) : null),
    furCollarMap: register(furCollar.albedo ? finalizeTexture(furCollar.albedo, true, 2.5, 1.2) : null),
    furCollarNormal: register(furCollar.normal ? finalizeTexture(furCollar.normal, false, 2.5, 1.2) : null),
    quiltedTopMap: register(quiltedTop.albedo ? finalizeTexture(quiltedTop.albedo, true, 1.4, 1.1) : null),
    quiltedTopNormal: register(quiltedTop.normal ? finalizeTexture(quiltedTop.normal, false, 1.4, 1.1) : null),
    denimMap: register(denim.albedo ? finalizeTexture(denim.albedo, true, 1.5, 1.0) : null),
    denimNormal: register(denim.normal ? finalizeTexture(denim.normal, false, 1.5, 1.0) : null),
    stockingMap: register(stocking.albedo ? finalizeTexture(stocking.albedo, true, 1.0, 1.0, true) : null),
    stockingNormal: register(stocking.normal ? finalizeTexture(stocking.normal, false, 1.0, 1.0, true) : null),
    oliveGearMap: register(oliveGear.albedo ? finalizeTexture(oliveGear.albedo, true, 1.6, 1.6) : null),
    oliveGearNormal: register(oliveGear.normal ? finalizeTexture(oliveGear.normal, false, 1.6, 1.6) : null),
    packPatchMap: register(packPatch ? finalizeTexture(packPatch, true, 1, 1, true) : null),
    midriffMap: register(midriffCanvas ? finalizeTexture(midriffCanvas, true, 1, 1, true) : null),
    knitCuffMap: register(knitCuff.albedo ? finalizeTexture(knitCuff.albedo, true, 1.4, 1.0) : null),
    knitCuffNormal: register(knitCuff.normal ? finalizeTexture(knitCuff.normal, false, 1.4, 1.0) : null),
    aoDiscMap: register(aoCanvas ? finalizeTexture(aoCanvas, true, 1, 1, true) : null),
    dispose(): void {
      for (const tex of created) {
        tex.dispose();
      }
      created.length = 0;
    },
  };
}
