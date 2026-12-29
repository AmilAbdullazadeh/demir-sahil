#!/usr/bin/env node
/**
 * Build standalone high-detail binary GLB weapon models for DEMIR SAHIL.
 *
 * Exports 6 original tactical weapons into public/models/<id>.glb:
 *   - qargi.glb     (bullpup tactical rifle, sleek polymer monoblock chassis)
 *   - leylek.glb    (heavy bolt-action long-range sniper, parkerized steel barrel/shroud/bipod/brake)
 *   - burulgan.glb  (compact low-bore counter-recoil SMG)
 *   - caxmaq.glb    (tactical semi-auto sidearm pistol)
 *   - qarmaq.glb    (forged curved maritime hook blade)
 *   - qumbara.glb   (segmented octagonal tactical frag grenade)
 *
 * Movable sub-part nodes: MagGroup, BoltGroup, MuzzlePoint
 * Mesh naming prefixes: SkinBody_*, SkinAccent_*, SkinDetail_*, Metal_*, Rubber_*, Brass_*, Glass_*, Emissive_*
 * Coordinate space: -Z forward, right-handed Y-up, grip near origin.
 * Zero copyrighted brands, logos, or text markings.
 */

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = buf;
        if (typeof this.onloadend === 'function') this.onloadend();
      });
    }
  };
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUT_DIR = path.resolve(__dirname, '..', 'public', 'models');

const PALETTE = {
  saltWhite: 0xede8dc,
  rust: 0xa8482a,
  sea: 0x1f5c63,
  signalYellow: 0xf2b632,
};

function makeMat(name, color, roughness, metalness, extra = {}) {
  return new THREE.MeshStandardMaterial({
    name,
    color,
    roughness,
    metalness,
    ...extra,
  });
}

// ---------------------------------------------------------------------------
// Per-vertex baked Crevice Ambient Occlusion helpers
// ---------------------------------------------------------------------------

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function ensureColorAttribute(geo, initial = 1.0) {
  let attr = geo.attributes.color;
  if (!attr) {
    const count = geo.attributes.position.count;
    const arr = new Float32Array(count * 3);
    arr.fill(initial);
    attr = new THREE.BufferAttribute(arr, 3);
    geo.setAttribute('color', attr);
  }
  return attr;
}

/**
 * Multiplies every vertex color in `geo` by a uniform crevice AO factor (in linear space).
 * Darkens recessed cavities such as rail slots, bore interiors, shroud vents, and pockets.
 */
function applyVertexCreviceAO(geo, aoFactor = 0.65) {
  const f = clamp01(aoFactor);
  const col = ensureColorAttribute(geo, 1.0);
  for (let i = 0; i < col.count; i++) {
    col.setXYZ(i, col.getX(i) * f, col.getY(i) * f, col.getZ(i) * f);
  }
  col.needsUpdate = true;
  return geo;
}

/**
 * Applies smooth normal-based underside/side crevice shading so hard-surface
 * chamfers, receivers, and polymer shells retain readable volume instead of
 * looking flat or plastic.
 */
function applyNormalCreviceAO(geo, bottomAO = 0.72, sideAO = 0.94, topAO = 1.0) {
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const col = ensureColorAttribute(geo, 1.0);
  for (let i = 0; i < nrm.count; i++) {
    const ny = nrm.getY(i);
    let ao;
    if (ny >= 0) {
      ao = sideAO + (topAO - sideAO) * ny;
    } else {
      ao = sideAO + (bottomAO - sideAO) * (-ny);
    }
    col.setXYZ(i, col.getX(i) * ao, col.getY(i) * ao, col.getZ(i) * ao);
  }
  col.needsUpdate = true;
  return geo;
}

/**
 * Applies a vertical gradient AO ramp along local Y coordinates (ideal for
 * magwells, pistol grip junctions, foregrips, and lower chassis shrouds).
 */
function applyVerticalCavityAO(geo, yMin, yMax, minAO = 0.58, maxAO = 1.0) {
  const pos = geo.attributes.position;
  const col = ensureColorAttribute(geo, 1.0);
  const span = Math.max(1e-5, yMax - yMin);
  for (let i = 0; i < pos.count; i++) {
    const t = clamp01((pos.getY(i) - yMin) / span);
    const ao = minAO + (maxAO - minAO) * (t * t * (3 - 2 * t));
    col.setXYZ(i, col.getX(i) * ao, col.getY(i) * ao, col.getZ(i) * ao);
  }
  col.needsUpdate = true;
  return geo;
}

/**
 * Darkens vertices near any extruded hole contour (e.g. hollow trigger guard
 * opening, skeletonized carry handle cutouts, or forward chassis lightening holes).
 */
function applyHoleContourAO(geo, holesZY, holeAO = 0.52, falloff = 0.024) {
  const pos = geo.attributes.position;
  const col = ensureColorAttribute(geo, 1.0);
  const segments = [];
  for (const pts of holesZY) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      segments.push([a[0], a[1], b[0], b[1]]);
    }
  }
  if (segments.length === 0) return geo;

  for (let i = 0; i < pos.count; i++) {
    const pz = pos.getZ(i);
    const py = pos.getY(i);
    let bestD2 = Infinity;
    for (let s = 0; s < segments.length; s++) {
      const [az, ay, bz, by] = segments[s];
      const dz = bz - az;
      const dy = by - ay;
      const len2 = dz * dz + dy * dy;
      const t = len2 > 1e-10 ? clamp01(((pz - az) * dz + (py - ay) * dy) / len2) : 0;
      const cz = az + dz * t;
      const cy = ay + dy * t;
      const d2 = (pz - cz) * (pz - cz) + (py - cy) * (py - cy);
      if (d2 < bestD2) bestD2 = d2;
    }
    const d = Math.sqrt(bestD2);
    if (d < falloff) {
      const u = clamp01(d / falloff);
      const s = u * u * (3 - 2 * u);
      const ao = holeAO + (1.0 - holeAO) * s;
      col.setXYZ(i, col.getX(i) * ao, col.getY(i) * ao, col.getZ(i) * ao);
    }
  }
  col.needsUpdate = true;
  return geo;
}

/**
 * Convenience wrapper to bake AO on a created mesh's geometry.
 */
function shadeMeshAO(mesh, aoFactor, useNormalRamp = false) {
  if (aoFactor < 0.999) applyVertexCreviceAO(mesh.geometry, aoFactor);
  if (useNormalRamp) applyNormalCreviceAO(mesh.geometry);
  return mesh;
}

// ---------------------------------------------------------------------------
// Geometry & UV helpers (tuned for crisp silhouettes within <2.5 MB budget)
// ---------------------------------------------------------------------------

function normalizeExtrudeUVs(geo, repeatsPerMeter = 3.2) {
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * repeatsPerMeter, uv.getY(i) * repeatsPerMeter);
  }
  uv.needsUpdate = true;
}

function normalizeBoxUVs(geo, w, h, d, repeatsPerMeter = 3.2) {
  const uv = geo.attributes.uv;
  if (!uv || uv.count < 24) return;
  const faceDims = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [uScale, vScale] = faceDims[f];
    const base = f * 4;
    for (let v = 0; v < 4; v++) {
      uv.setXY(
        base + v,
        uv.getX(base + v) * Math.max(0.02, uScale) * repeatsPerMeter,
        uv.getY(base + v) * Math.max(0.02, vScale) * repeatsPerMeter,
      );
    }
  }
  uv.needsUpdate = true;
}

function addMesh(parent, name, geo, mat, x = 0, y = 0, z = 0, ao = 1.0) {
  if (ao < 0.999) applyVertexCreviceAO(geo, ao);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addBox(parent, name, w, h, d, x, y, z, mat, uvScale = 3.2, ao = 1.0) {
  const geo = new THREE.BoxGeometry(w, h, d);
  normalizeBoxUVs(geo, w, h, d, uvScale);
  return addMesh(parent, name, geo, mat, x, y, z, ao);
}

/**
 * Adds a crisp chamfered rectangular prism using curveSegments=1 so straight
 * rail teeth, ribs, and machined blocks remain razor sharp without bloating GLB size.
 */
function addBeveledBox(
  parent,
  name,
  w,
  h,
  d,
  x,
  y,
  z,
  bevel,
  mat,
  bevelSegments = 1,
  uvScale = 3.2,
  ao = 1.0,
) {
  const hw = Math.max(0.0015, w * 0.5 - bevel);
  const hh = Math.max(0.0015, h * 0.5 - bevel);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const innerDepth = Math.max(0.0015, d - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments,
    curveSegments: 1,
  });
  normalizeExtrudeUVs(geo, uvScale);
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.computeVertexNormals();
  return addMesh(parent, name, geo, mat, x, y, z, ao);
}

function addBeveledProfile(
  parent,
  name,
  pointsZY,
  widthX,
  bevel,
  mat,
  offsetX = 0,
  uvScale = 3.2,
  bevelSegments = 2,
  curveSegments = 4,
  ao = 1.0,
) {
  const shape = new THREE.Shape();
  shape.moveTo(-pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i++) {
    shape.lineTo(-pointsZY[i][0], pointsZY[i][1]);
  }
  shape.closePath();

  const innerDepth = Math.max(0.003, widthX - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments,
    curveSegments,
  });
  normalizeExtrudeUVs(geo, uvScale);
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();

  return addMesh(parent, name, geo, mat, offsetX, 0, 0, ao);
}

function addProfileWithHoles(
  parent,
  name,
  outerZY,
  holesZY,
  widthX,
  bevel,
  mat,
  offsetX = 0,
  uvScale = 3.2,
  bevelSegments = 2,
  holeAO = 0.54,
) {
  const shape = new THREE.Shape();
  shape.moveTo(-outerZY[0][0], outerZY[0][1]);
  for (let i = 1; i < outerZY.length; i++) {
    shape.lineTo(-outerZY[i][0], outerZY[i][1]);
  }
  shape.closePath();

  for (const pts of holesZY) {
    const hole = new THREE.Path();
    hole.moveTo(-pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      hole.lineTo(-pts[i][0], pts[i][1]);
    }
    hole.closePath();
    shape.holes.push(hole);
  }

  const innerDepth = Math.max(0.003, widthX - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments,
    curveSegments: 4,
  });
  normalizeExtrudeUVs(geo, uvScale);
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  applyNormalCreviceAO(geo, 0.72, 0.94, 1.0);
  applyHoleContourAO(geo, holesZY, holeAO, 0.02);
  return addMesh(parent, name, geo, mat, offsetX, 0, 0);
}

function addCylinderZ(
  parent,
  name,
  rFront,
  rBack,
  length,
  x,
  y,
  z,
  mat,
  segments = 16,
  openEnded = false,
  ao = 1.0,
) {
  const geo = new THREE.CylinderGeometry(rFront, rBack, length, segments, 1, openEnded);
  // -PI/2 maps +Y (rFront) to -Z (forward muzzle direction) and -Y (rBack) to +Z (rear).
  geo.rotateX(-Math.PI / 2);
  return addMesh(parent, name, geo, mat, x, y, z, ao);
}

function addCylinderY(parent, name, rTop, rBot, height, x, y, z, mat, segments = 12, ao = 1.0) {
  const geo = new THREE.CylinderGeometry(rTop, rBot, height, segments);
  return addMesh(parent, name, geo, mat, x, y, z, ao);
}

function addTopRail(parent, prefix, zStart, zEnd, y, width, mat) {
  const length = Math.abs(zEnd - zStart);
  const centerZ = (zStart + zEnd) * 0.5;
  // Base groove darkened to bake real Picatinny slot occlusion.
  addBeveledBox(parent, `${prefix}_Base`, width, 0.012, length, 0, y, centerZ, 0.0014, mat, 1, 3.8, 0.52);
  const toothCount = Math.max(6, Math.floor(length / 0.024));
  for (let i = 0; i < toothCount; i++) {
    const tz = zStart + ((i + 0.5) / toothCount) * (zEnd - zStart);
    const tooth = addBox(
      parent,
      `${prefix}_Tooth${i}`,
      width + 0.006,
      0.0072,
      0.0115,
      0,
      y + 0.0085,
      tz,
      mat,
      4.5,
      0.98,
    );
    applyNormalCreviceAO(tooth.geometry, 0.62, 0.9, 1.0);
  }
}

function addSideRail(parent, prefix, x, y, zStart, zEnd, height, mat) {
  const length = Math.abs(zEnd - zStart);
  const centerZ = (zStart + zEnd) * 0.5;
  addBox(parent, `${prefix}_Base`, 0.009, height, length, x, y, centerZ, mat, 3.8, 0.52);
  const teeth = Math.max(5, Math.floor(length / 0.028));
  for (let i = 0; i < teeth; i++) {
    const tz = zStart + ((i + 0.5) / teeth) * (zEnd - zStart);
    addBox(
      parent,
      `${prefix}_Tooth${i}`,
      0.013,
      height + 0.004,
      0.01,
      x,
      y,
      tz,
      mat,
      4.5,
      0.96,
    );
  }
}

function addHexPinX(parent, name, radius, spanX, y, z, pinMat, recessMat) {
  const geo = new THREE.CylinderGeometry(radius, radius, spanX, 8);
  geo.rotateZ(Math.PI / 2);
  addMesh(parent, name, geo, pinMat, 0, y, z, 0.95);
  const capGeoL = new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, 0.0022, 6);
  capGeoL.rotateZ(Math.PI / 2);
  const capGeoR = capGeoL.clone();
  addMesh(parent, `${name}_HexL`, capGeoL, recessMat, -spanX * 0.5 - 0.0004, y, z, 0.35);
  addMesh(parent, `${name}_HexR`, capGeoR, recessMat, spanX * 0.5 + 0.0004, y, z, 0.35);
}

function addKnurlZ(parent, namePrefix, radius, length, x, y, z, mat, ribs = 8, ribW = 0.002, ribH = 0.0018) {
  for (let i = 0; i < ribs; i++) {
    const a = (i * Math.PI * 2) / ribs;
    const rib = addBox(
      parent,
      `${namePrefix}_${i}`,
      ribW,
      ribH,
      length,
      x + Math.cos(a) * radius,
      y + Math.sin(a) * radius,
      z,
      mat,
      5.0,
      0.86,
    );
    rib.rotation.z = a + Math.PI / 2;
  }
}

function addKnurlY(parent, namePrefix, radius, height, x, y, z, mat, ribs = 8, ribW = 0.002, ribD = 0.0018) {
  for (let i = 0; i < ribs; i++) {
    const a = (i * Math.PI * 2) / ribs;
    const rib = addBox(
      parent,
      `${namePrefix}_${i}`,
      ribW,
      height,
      ribD,
      x + Math.cos(a) * radius,
      y,
      z + Math.sin(a) * radius,
      mat,
      5.0,
      0.86,
    );
    rib.rotation.y = -a + Math.PI / 2;
  }
}

function addHollowBoreZ(parent, name, radius, x, y, zFront, boreMat, segments = 12) {
  const disk = new THREE.CircleGeometry(radius, segments);
  disk.rotateY(Math.PI);
  return addMesh(parent, name, disk, boreMat, x, y, zFront, 0.25);
}

function makeCircleHolePoints(cz, cy, r, segs = 10) {
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = -(i * Math.PI * 2) / segs;
    pts.push([cz + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

// ---------------------------------------------------------------------------
// 1. QARGI: Sleek tactical bullpup rifle with continuous sloped top rail,
//    rectangular hooded holographic sight (red circle+dot reticle),
//    left-side cylindrical red laser module (LaserPoint), angular fluted
//    upper receiver, long 14-ring horizontal-ribbed vertical foregrip,
//    curved smoked translucent waffle mag, and fluted muzzle device.
//    Optical axis: y = 0.126 | SkinBody_* ONLY on lower polymer chassis/stock
// ---------------------------------------------------------------------------

function buildQargi() {
  const root = new THREE.Group();
  root.name = 'qargi';

  // Lower polymer chassis/stock ONLY (recolored by weapon skins; default matches Taktiki Qara)
  const bodyMat = makeMat('SkinBody_Polymer', 0x2a2f35, 0.48, 0.08);
  // Dark matte anodized steel/aluminum hardware (stays dark on EVERY skin)
  const anodizedMat = makeMat('Metal_Anodized', 0x1c2024, 0.33, 0.86);
  const railMat = makeMat('Metal_Rail', 0x2a3137, 0.28, 0.88);
  const barrelMat = makeMat('Metal_Barrel', 0x38414a, 0.27, 0.9);
  const rubberMat = makeMat('Rubber_Grip', 0x171a1d, 0.92, 0.04);
  const boreMat = makeMat('Rubber_BoreRecess', 0x050607, 0.98, 0.02);
  const brassMat = makeMat('Brass_Cartridge', 0xdcb14d, 0.22, 0.94);
  const copperMat = makeMat('Metal_CopperBullet', 0xba6f40, 0.26, 0.9);
  const magShellMat = makeMat('Glass_MagShell', 0x1d2125, 0.24, 0.14, {
    transparent: true,
    opacity: 0.48,
  });
  const holoGlassMat = makeMat('Glass_HoloWindow', 0x203036, 0.05, 0.9, {
    emissive: 0x12080a,
    emissiveIntensity: 0.18,
    transparent: true,
    opacity: 0.32,
  });
  const reticleMat = makeMat('Emissive_Reticle_Qargi', 0xff3535, 0.2, 0.0, {
    emissive: 0xff3535,
    emissiveIntensity: 2.6,
  });
  const laserMat = makeMat('Emissive_LaserLens', 0xff2820, 0.15, 0.0, {
    emissive: 0xff2820,
    emissiveIntensity: 2.8,
  });

  // 1. Sleek lower bullpup polymer chassis & stock sweeping down-back with hollow D-guard
  //    Shape coordinates use (xShape = -z_world, yShape = y_world)
  const stockShape = new THREE.Shape();
  stockShape.moveTo(-0.292, 0.028); // rear buttstock upper heel
  stockShape.bezierCurveTo(-0.24, 0.044, -0.135, 0.054, -0.045, 0.054); // smooth upward slope
  stockShape.lineTo(0.258, 0.050); // forward upper rim meeting anodized upper receiver
  stockShape.bezierCurveTo(0.27, 0.042, 0.274, 0.018, 0.268, -0.002);
  stockShape.bezierCurveTo(0.258, -0.022, 0.24, -0.032, 0.228, -0.046);
  stockShape.bezierCurveTo(0.194, -0.088, 0.168, -0.128, 0.142, -0.153);
  stockShape.bezierCurveTo(0.126, -0.166, 0.106, -0.165, 0.072, -0.158);
  stockShape.bezierCurveTo(0.05, -0.153, 0.044, -0.14, 0.038, -0.12);
  stockShape.bezierCurveTo(0.028, -0.086, 0.016, -0.06, 0.006, -0.048);
  stockShape.lineTo(-0.026, -0.044);
  stockShape.lineTo(-0.118, -0.046);
  stockShape.bezierCurveTo(-0.165, -0.048, -0.192, -0.054, -0.205, -0.072);
  stockShape.bezierCurveTo(-0.214, -0.088, -0.222, -0.102, -0.236, -0.105);
  stockShape.lineTo(-0.28, -0.105);
  stockShape.bezierCurveTo(-0.292, -0.102, -0.295, -0.09, -0.295, -0.076);
  stockShape.lineTo(-0.292, 0.028);

  const triggerHole = new THREE.Path();
  triggerHole.moveTo(0.204, -0.011);
  triggerHole.lineTo(0.102, -0.011);
  triggerHole.bezierCurveTo(0.084, -0.013, 0.074, -0.028, 0.076, -0.048);
  triggerHole.bezierCurveTo(0.08, -0.082, 0.088, -0.11, 0.098, -0.128);
  triggerHole.bezierCurveTo(0.108, -0.144, 0.124, -0.142, 0.138, -0.13);
  triggerHole.bezierCurveTo(0.168, -0.098, 0.194, -0.062, 0.215, -0.028);
  triggerHole.bezierCurveTo(0.219, -0.017, 0.213, -0.011, 0.204, -0.011);
  stockShape.holes.push(triggerHole);

  const stockGeo = new THREE.ExtrudeGeometry(stockShape, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.0085,
    bevelSize: 0.0065,
    bevelSegments: 2,
    curveSegments: 4,
  });
  normalizeExtrudeUVs(stockGeo, 3.0);
  stockGeo.translate(0, 0, -0.025);
  stockGeo.rotateY(Math.PI / 2);
  stockGeo.computeVertexNormals();
  applyNormalCreviceAO(stockGeo, 0.65, 0.94, 1.0);
  const triggerHoleZY = [
    [-0.204, -0.011],
    [-0.102, -0.011],
    [-0.076, -0.048],
    [-0.098, -0.128],
    [-0.138, -0.13],
    [-0.215, -0.028],
  ];
  applyHoleContourAO(stockGeo, [triggerHoleZY], 0.44, 0.026);
  addMesh(root, 'SkinBody_Stock', stockGeo, bodyMat);

  // Subtle chamfered cheekpiece shoulder & pistol grip palm swells
  const cheek = addBeveledProfile(
    root,
    'SkinBody_CheekRest',
    [
      [0.258, 0.046],
      [0.066, 0.058],
      [0.062, 0.016],
      [0.262, 0.004],
    ],
    0.062,
    0.0045,
    bodyMat,
    0,
    3.0,
    1,
    1,
  );
  applyNormalCreviceAO(cheek.geometry, 0.68, 0.95, 1.0);
  const gripPanel = addBeveledBox(root, 'SkinBody_GripPanel', 0.06, 0.088, 0.042, 0, -0.092, -0.056, 0.004, bodyMat, 1, 3.4);
  applyVerticalCavityAO(gripPanel.geometry, -0.044, 0.044, 0.72, 1.0);

  for (let i = 0; i < 4; i++) {
    addBox(root, `Rubber_GripRib${i}`, 0.062, 0.005, 0.026, 0, -0.068 - i * 0.016, -0.056, rubberMat, 4.0, 0.6);
  }

  // Curved trigger shoe inside hollow D-guard + takedown pins + safety + ejection port
  addHexPinX(root, 'Metal_PinRear', 0.005, 0.072, -0.024, 0.236, railMat, boreMat);
  addHexPinX(root, 'Metal_PinMid', 0.005, 0.072, 0.016, 0.048, railMat, boreMat);
  addHexPinX(root, 'Metal_PinTakedown', 0.0065, 0.074, 0.002, -0.175, railMat, boreMat);
  addHexPinX(root, 'Metal_PinTrigger', 0.004, 0.07, -0.022, -0.058, railMat, boreMat);

  addBeveledProfile(
    root,
    'Metal_Trigger',
    [
      [-0.092, -0.008],
      [-0.111, -0.008],
      [-0.117, -0.05],
      [-0.102, -0.055],
      [-0.096, -0.028],
    ],
    0.013,
    0.0018,
    rubberMat,
    0,
    4.0,
    1,
    1,
    0.55,
  );
  const safetyBolt = addCylinderZ(root, 'Metal_SafetyCrossBolt', 0.006, 0.006, 0.074, 0, -0.018, -0.054, rubberMat, 10, false, 0.7);
  safetyBolt.rotation.y = Math.PI / 2;
  addBeveledBox(root, 'Metal_SafetyPlate', 0.07, 0.016, 0.022, 0, -0.022, -0.048, 0.0015, anodizedMat, 1, 3.8, 0.74);

  addBox(root, 'Rubber_EjectionCavity', 0.064, 0.02, 0.088, 0, 0.018, 0.122, boreMat, 3.2, 0.25);
  addBeveledBox(root, 'Rubber_DustCover', 0.069, 0.022, 0.08, 0, 0.018, 0.122, 0.0018, rubberMat, 1, 3.8, 0.84);
  addBeveledBox(root, 'Metal_EjectionDeflector', 0.014, 0.016, 0.022, 0.035, 0.018, 0.174, 0.002, anodizedMat, 1, 3.8, 0.8);
  addBeveledBox(root, 'Metal_MagRelease', 0.04, 0.013, 0.024, 0, -0.048, 0.112, 0.0018, railMat, 1, 3.8, 0.68);
  addBeveledBox(root, 'Metal_TakedownLatch', 0.073, 0.022, 0.016, 0, 0.002, -0.175, 0.0018, anodizedMat, 1, 3.8, 0.8);

  // Curved ribbed rubber buttpad + sling loops
  const butt = addBeveledProfile(
    root,
    'Rubber_Buttpad',
    [
      [0.29, 0.034],
      [0.312, 0.028],
      [0.315, -0.098],
      [0.295, -0.111],
      [0.283, -0.105],
      [0.286, 0.028],
    ],
    0.064,
    0.0045,
    rubberMat,
    0,
    3.5,
    2,
    2,
    0.86,
  );
  applyNormalCreviceAO(butt.geometry, 0.64, 0.92, 1.0);
  for (let i = 0; i < 6; i++) {
    addBox(root, `Rubber_ButtRib${i}`, 0.054, 0.0065, 0.0065, 0, -0.088 + i * 0.022, 0.317, anodizedMat, 4.0, 0.62);
  }
  addCylinderZ(root, 'Metal_RearSlingStud', 0.0085, 0.0085, 0.072, 0, -0.026, 0.256, railMat, 10, false, 0.8);
  const slingGeo = new THREE.TorusGeometry(0.014, 0.0028, 6, 12);
  const rearSling = addMesh(root, 'Metal_RearSlingLoop', slingGeo, railMat, 0.038, -0.032, 0.246, 0.86);
  rearSling.rotation.y = Math.PI / 2;
  rearSling.scale.set(0.65, 1.3, 1.0);

  // 2. Angular chamfered upper receiver with crisp horizontal machined flutes & baked crevice AO
  const upper = addBeveledProfile(
    root,
    'Metal_UpperReceiver',
    [
      [0.096, 0.044],
      [0.068, 0.07],
      [-0.448, 0.07],
      [-0.472, 0.054],
      [-0.472, -0.012],
      [-0.254, -0.012],
      [-0.228, 0.008],
      [0.096, 0.008],
    ],
    0.058,
    0.0042,
    anodizedMat,
    0,
    3.2,
    1,
    1,
  );
  applyNormalCreviceAO(upper.geometry, 0.58, 0.94, 1.0);

  // Sleek chamfered shoulder ribs along upper receiver flanks
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    const shoulder = addBox(
      root,
      `Metal_ReceiverShoulder${tag}`,
      0.009,
      0.014,
      0.47,
      side * 0.031,
      0.052,
      -0.185,
      railMat,
      3.8,
      0.92,
    );
    applyNormalCreviceAO(shoulder.geometry, 0.58, 0.94, 1.0);

    // Three recessed horizontal machined flutes separated by proud anodized rails
    for (let f = 0; f < 3; f++) {
      const fy = 0.038 - f * 0.011;
      const fluteLen = f === 0 ? 0.42 : f === 1 ? 0.36 : 0.28;
      const fluteZ = f === 0 ? -0.21 : f === 1 ? -0.23 : -0.26;
      addBox(
        root,
        `Rubber_ReceiverFlute${tag}${f}`,
        0.005,
        0.0052,
        fluteLen,
        side * 0.0292,
        fy,
        fluteZ,
        boreMat,
        3.6,
        0.22,
      );
      addBox(
        root,
        `Metal_ReceiverRib${tag}${f}`,
        0.0065,
        0.0046,
        fluteLen + 0.018,
        side * 0.0315,
        fy - 0.0052,
        fluteZ,
        railMat,
        4.2,
        0.92,
      );
    }
  }

  // Upper bolt slot accent on left flank behind charging handle
  addBox(root, 'Rubber_BoltTrack', 0.062, 0.012, 0.145, 0, 0.043, -0.175, boreMat, 3.2, 0.24);

  // 3. Full-length continuous sloped top Picatinny rail (rear stock -> receiver -> muzzle forend)
  //    Section A: gently sloped rear bullpup rail ramp (z = 0.285 -> 0.072)
  const rearSlopeLen = 0.216;
  const rearRailBase = addBeveledBox(
    root,
    'Metal_TopRailRearBase',
    0.04,
    0.012,
    rearSlopeLen,
    0,
    0.063,
    0.178,
    0.0014,
    railMat,
    1,
    3.8,
    0.5,
  );
  rearRailBase.rotation.x = -0.102;
  const rearToothCount = 9;
  for (let i = 0; i < rearToothCount; i++) {
    const t = (i + 0.5) / rearToothCount;
    const tz = 0.278 - t * 0.204;
    const ty = 0.059 + t * 0.0235;
    const tooth = addBox(
      root,
      `Metal_TopRailRearTooth${i}`,
      0.046,
      0.0074,
      0.0115,
      0,
      ty,
      tz,
      railMat,
      4.5,
      0.98,
    );
    tooth.rotation.x = -0.102;
    applyNormalCreviceAO(tooth.geometry, 0.58, 0.9, 1.0);
  }
  //    Section B: flat continuous receiver + forward handguard rail (z = 0.072 -> -0.456)
  addTopRail(root, 'Metal_TopRail', 0.072, -0.456, 0.075, 0.04, railMat);

  // 4. Sleek forward quad-rail handguard
  const forend = addBeveledBox(root, 'Metal_Forend', 0.06, 0.052, 0.21, 0, 0.02, -0.358, 0.004, anodizedMat, 1, 3.2);
  applyNormalCreviceAO(forend.geometry, 0.58, 0.92, 1.0);
  addSideRail(root, 'Metal_LeftRail', -0.0345, 0.028, -0.258, -0.456, 0.02, railMat);
  addSideRail(root, 'Metal_RightRail', 0.0345, 0.028, -0.258, -0.456, 0.02, railMat);
  addBox(root, 'Metal_BottomRail', 0.032, 0.011, 0.175, 0, -0.011, -0.352, railMat, 3.8, 0.52);

  // Gas block & regulator plug
  addBeveledBox(root, 'Metal_GasBlock', 0.042, 0.048, 0.056, 0, 0.018, -0.49, 0.003, anodizedMat, 1, 3.4, 0.86);
  addCylinderZ(root, 'Metal_GasCylinder', 0.012, 0.012, 0.064, 0, 0.002, -0.498, railMat, 12, false, 0.86);
  addKnurlZ(root, 'Metal_GasPlugRib', 0.0125, 0.018, 0, 0.002, -0.524, anodizedMat, 8, 0.002, 0.002);

  // 5. Left-side cylindrical tactical red laser module (LaserPoint at -0.044, 0.032, -0.505)
  addBeveledBox(root, 'Metal_LaserClamp', 0.022, 0.026, 0.042, -0.036, 0.03, -0.418, 0.0022, railMat, 1, 3.8, 0.72);
  addBox(root, 'Metal_LaserClampBoltF', 0.008, 0.006, 0.006, -0.034, 0.015, -0.428, anodizedMat, 4.0, 0.68);
  addBox(root, 'Metal_LaserClampBoltR', 0.008, 0.006, 0.006, -0.034, 0.015, -0.408, anodizedMat, 4.0, 0.68);
  addCylinderZ(root, 'Metal_LaserRearCap', 0.0108, 0.0098, 0.018, -0.044, 0.032, -0.39, rubberMat, 14, false, 0.78);
  addCylinderZ(root, 'Metal_LaserBody', 0.012, 0.0128, 0.072, -0.044, 0.032, -0.436, anodizedMat, 16, false, 0.9);
  addCylinderZ(root, 'Metal_LaserCollar', 0.0136, 0.0136, 0.012, -0.044, 0.032, -0.448, railMat, 16, false, 0.94);
  addCylinderZ(root, 'Metal_LaserFrontBezel', 0.0132, 0.013, 0.028, -0.044, 0.032, -0.486, railMat, 16, false, 0.94);
  addKnurlZ(root, 'Metal_LaserBezelRib', 0.0138, 0.02, -0.044, 0.032, -0.486, anodizedMat, 10, 0.0022, 0.0018);
  addHollowBoreZ(root, 'Rubber_LaserBore', 0.009, -0.044, 0.032, -0.5005, boreMat, 12);
  addCylinderZ(root, 'Emissive_LaserLens', 0.0052, 0.0052, 0.004, -0.044, 0.032, -0.5015, laserMat, 10);
  addBox(root, 'Rubber_LaserSwitch', 0.006, 0.009, 0.018, -0.056, 0.032, -0.422, rubberMat, 4.0, 0.74);

  // 6. Left-side folding charging handle paddle (BoltGroup)
  const boltGroup = new THREE.Group();
  boltGroup.name = 'BoltGroup';
  boltGroup.position.set(-0.036, 0.044, -0.275);
  addCylinderZ(boltGroup, 'Metal_ChargingPivot', 0.007, 0.007, 0.018, -0.004, 0, 0, railMat, 10, false, 0.85);
  const chStem = addBox(boltGroup, 'Metal_ChargingStem', 0.024, 0.012, 0.024, -0.011, 0.007, 0, railMat, 3.8, 0.82);
  chStem.rotation.z = -0.38;
  const chTab = addBeveledProfile(
    boltGroup,
    'Metal_ChargingTab',
    [
      [0.014, 0.005],
      [-0.014, 0.005],
      [-0.007, 0.033],
      [0.01, 0.03],
    ],
    0.011,
    0.002,
    anodizedMat,
    -0.021,
    3.8,
    1,
    1,
    0.92,
  );
  chTab.rotation.x = 0.06;
  root.add(boltGroup);

  // 7. Rectangular hooded holographic sight (optical axis y = 0.126, zero logos/text)
  //    Flush rail mount clamp base
  addBeveledBox(root, 'Metal_HoloBase', 0.048, 0.016, 0.132, 0, 0.088, -0.098, 0.002, railMat, 1, 3.8, 0.74);
  addHexPinX(root, 'Metal_HoloClampBoltR', 0.0048, 0.054, 0.088, -0.062, anodizedMat, boreMat);
  addHexPinX(root, 'Metal_HoloClampBoltF', 0.0048, 0.054, 0.088, -0.132, anodizedMat, boreMat);

  //    Stepped forward battery housing sitting flush ahead of the viewing window
  const holoBat = addBeveledProfile(
    root,
    'Metal_HoloBattery',
    [
      [-0.104, 0.092],
      [-0.168, 0.092],
      [-0.172, 0.108],
      [-0.16, 0.119],
      [-0.116, 0.122],
      [-0.104, 0.112],
    ],
    0.044,
    0.0032,
    anodizedMat,
    0,
    3.6,
    1,
    1,
  );
  applyNormalCreviceAO(holoBat.geometry, 0.62, 0.94, 1.0);
  // Subtle rounded battery compartment cap front bevel
  addCylinderZ(root, 'Metal_HoloBatCap', 0.012, 0.012, 0.014, 0, 0.106, -0.172, railMat, 12, false, 0.86);

  //    Lower optical deck beneath rectangular window
  addBeveledBox(root, 'Metal_HoloRearDeck', 0.046, 0.014, 0.084, 0, 0.099, -0.072, 0.002, anodizedMat, 1, 3.8, 0.82);

  //    Rear rubberized control buttons & recessed side adjustment bosses
  addBox(root, 'Rubber_HoloRearPlate', 0.036, 0.012, 0.005, 0, 0.099, -0.031, boreMat, 4.0, 0.35);
  addBox(root, 'Rubber_HoloBtnL', 0.009, 0.0065, 0.006, -0.01, 0.099, -0.029, rubberMat, 4.2, 0.85);
  addBox(root, 'Rubber_HoloBtnR', 0.009, 0.0065, 0.006, 0.01, 0.099, -0.029, rubberMat, 4.2, 0.85);
  addBox(root, 'Rubber_HoloBtnMid', 0.006, 0.0045, 0.0055, 0, 0.095, -0.029, railMat, 4.2, 0.78);
  addBeveledBox(root, 'Rubber_HoloBossL', 0.006, 0.013, 0.018, -0.027, 0.114, -0.076, 0.0012, rubberMat, 1, 4.0, 0.72);
  addBeveledBox(root, 'Rubber_HoloBossR', 0.006, 0.013, 0.018, 0.027, 0.114, -0.076, 0.0012, rubberMat, 1, 4.0, 0.72);
  const holoScrewL = addCylinderZ(root, 'Metal_HoloAdjScrewL', 0.0042, 0.0042, 0.008, -0.0285, 0.114, -0.068, railMat, 10, false, 0.9);
  holoScrewL.rotation.y = Math.PI / 2;
  const holoScrewR = addCylinderZ(root, 'Metal_HoloAdjScrewR', 0.0042, 0.0042, 0.008, 0.0285, 0.114, -0.084, railMat, 10, false, 0.9);
  holoScrewR.rotation.y = Math.PI / 2;

  //    Chamfered U-shaped dark aluminum protective hood (extruded along Z with open window)
  const hoodShape = new THREE.Shape();
  hoodShape.moveTo(-0.0265, 0.096);
  hoodShape.lineTo(0.0265, 0.096);
  hoodShape.lineTo(0.0275, 0.142);
  hoodShape.quadraticCurveTo(0.026, 0.159, 0.012, 0.161);
  hoodShape.lineTo(-0.012, 0.161);
  hoodShape.quadraticCurveTo(-0.026, 0.159, -0.0275, 0.142);
  hoodShape.closePath();

  const windowHole = new THREE.Path();
  windowHole.moveTo(-0.018, 0.105);
  windowHole.lineTo(-0.019, 0.141);
  windowHole.quadraticCurveTo(-0.018, 0.149, -0.009, 0.15);
  windowHole.lineTo(0.009, 0.15);
  windowHole.quadraticCurveTo(0.018, 0.149, 0.019, 0.141);
  windowHole.lineTo(0.018, 0.105);
  windowHole.closePath();
  hoodShape.holes.push(windowHole);

  const hoodGeo = new THREE.ExtrudeGeometry(hoodShape, {
    depth: 0.072,
    bevelEnabled: true,
    bevelThickness: 0.0032,
    bevelSize: 0.0022,
    bevelSegments: 1,
    curveSegments: 4,
  });
  normalizeExtrudeUVs(hoodGeo, 4.0);
  hoodGeo.translate(0, 0, -0.036);
  hoodGeo.computeVertexNormals();
  applyNormalCreviceAO(hoodGeo, 0.62, 0.94, 1.0);
  addMesh(root, 'Metal_HoloHood', hoodGeo, anodizedMat, 0, 0, -0.076);

  // Subtle recessed inner black frame gasket lining the glass window
  addBox(root, 'Rubber_HoloInnerTop', 0.036, 0.0035, 0.07, 0, 0.149, -0.076, boreMat, 4.0, 0.3);
  addBox(root, 'Rubber_HoloInnerL', 0.0035, 0.044, 0.07, -0.019, 0.127, -0.076, boreMat, 4.0, 0.3);
  addBox(root, 'Rubber_HoloInnerR', 0.0035, 0.044, 0.07, 0.019, 0.127, -0.076, boreMat, 4.0, 0.3);

  // Dark tinted rectangular glass window + crisp glowing HDR RED holographic reticle
  const holoWinGeo = new THREE.PlaneGeometry(0.036, 0.044);
  const holoFront = addMesh(root, 'Glass_HoloFront', holoWinGeo, holoGlassMat, 0, 0.126, -0.108);
  holoFront.rotation.y = Math.PI;
  addMesh(root, 'Glass_HoloRear', holoWinGeo.clone(), holoGlassMat, 0, 0.126, -0.044);
  addMesh(root, 'Emissive_Reticle_Qargi', new THREE.PlaneGeometry(0.034, 0.034), reticleMat, 0, 0.126, -0.074);

  // 8. Long cylindrical horizontal-ribbed vertical foregrip (14 crisp machined LatheGeometry rings!)
  addBeveledBox(root, 'Metal_ForegripPivotBlock', 0.034, 0.022, 0.056, 0, -0.023, -0.348, 0.002, railMat, 1, 3.8, 0.72);
  addHexPinX(root, 'Metal_ForegripPivotPin', 0.0054, 0.042, -0.027, -0.348, anodizedMat, boreMat);

  const gripPts = [new THREE.Vector2(0.002, 0.0), new THREE.Vector2(0.0155, 0.003), new THREE.Vector2(0.0182, 0.011)];
  const ringCount = 14;
  const yStart = 0.016;
  const ringPitch = 0.0096;
  for (let i = 0; i < ringCount; i++) {
    const ry = yStart + i * ringPitch;
    gripPts.push(new THREE.Vector2(0.0152, ry));
    gripPts.push(new THREE.Vector2(0.0186, ry + 0.0042));
  }
  const yTop = yStart + ringCount * ringPitch + 0.008;
  gripPts.push(new THREE.Vector2(0.0195, yTop));
  gripPts.push(new THREE.Vector2(0.0195, yTop + 0.007));
  gripPts.push(new THREE.Vector2(0.004, yTop + 0.009));

  const vfgGeo = new THREE.LatheGeometry(gripPts, 12);
  // Bake ring-groove crevice AO directly onto inner groove vertices so every rib pops sharply!
  const vPos = vfgGeo.attributes.position;
  const vCol = ensureColorAttribute(vfgGeo, 1.0);
  for (let i = 0; i < vPos.count; i++) {
    const px = vPos.getX(i);
    const pz = vPos.getZ(i);
    const py = vPos.getY(i);
    const r = Math.hypot(px, pz);
    const grooveFactor = r < 0.0165 && py > 0.014 && py < yTop ? 0.56 : 0.96;
    const vertFactor = 0.78 + 0.22 * clamp01(py / (yTop + 0.009));
    const ao = grooveFactor * vertFactor;
    vCol.setXYZ(i, ao, ao, ao);
  }
  vCol.needsUpdate = true;
  addMesh(root, 'Rubber_Foregrip', vfgGeo, rubberMat, 0, -0.19, -0.348);

  // 9. Slender fluted dark parkerized steel barrel + tactical flash hider/muzzle device (MuzzlePoint)
  addCylinderZ(root, 'Metal_BarrelCore', 0.0115, 0.0145, 0.165, 0, 0.024, -0.525, barrelMat, 16, false, 0.82);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const flute = addBox(
      root,
      `Metal_BarrelFlute${i}`,
      0.003,
      0.0045,
      0.125,
      Math.cos(a) * 0.0138,
      0.024 + Math.sin(a) * 0.0138,
      -0.52,
      anodizedMat,
      4.0,
      0.54,
    );
    flute.rotation.z = a + Math.PI / 2;
  }
  addCylinderZ(root, 'Metal_MuzzleCollar', 0.018, 0.018, 0.018, 0, 0.024, -0.606, railMat, 16, false, 0.9);
  addCylinderZ(root, 'Metal_MuzzleDevice', 0.0165, 0.0165, 0.118, 0, 0.024, -0.672, anodizedMat, 16, false, 0.88);
  addCylinderZ(root, 'Metal_MuzzleCrownRing', 0.0175, 0.0175, 0.014, 0, 0.024, -0.728, barrelMat, 16, false, 0.92);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const tooth = addBox(
      root,
      `Metal_MuzzleProng${i}`,
      0.005,
      0.005,
      0.022,
      Math.cos(a) * 0.0148,
      0.024 + Math.sin(a) * 0.0148,
      -0.735,
      barrelMat,
      4.0,
      0.88,
    );
    tooth.rotation.z = a;
  }
  addHollowBoreZ(root, 'Rubber_BoreRecess', 0.0105, 0, 0.024, -0.7355, boreMat, 12);

  // 10. Curved smoked-translucent waffle magazine (MagGroup) with staggered brass/copper rounds
  const magGroup = new THREE.Group();
  magGroup.name = 'MagGroup';
  magGroup.position.set(0, -0.105, 0.058);
  magGroup.rotation.x = 0.17;

  addBeveledProfile(
    magGroup,
    'Glass_MagBody',
    [
      [0.036, 0.095],
      [-0.036, 0.095],
      [-0.038, -0.002],
      [-0.024, -0.092],
      [0.048, -0.092],
      [0.036, -0.002],
    ],
    0.035,
    0.0025,
    magShellMat,
    0,
    3.5,
    1,
    1,
  );
  for (let r = 0; r < 5; r++) {
    const ry = -0.064 + r * 0.032;
    const rz = r < 2 ? (2 - r) * 0.004 : 0;
    addBox(magGroup, `Rubber_MagRibH${r}`, 0.04, 0.0052, 0.074, 0, ry, rz, rubberMat, 4.0, 0.72);
  }
  for (let c = -1; c <= 1; c++) {
    addBox(magGroup, `Rubber_MagRibV${c + 1}`, 0.04, 0.176, 0.0052, 0, 0, c * 0.022, rubberMat, 4.0, 0.72);
  }
  for (let i = 0; i < 7; i++) {
    const cy = 0.074 - i * 0.022;
    const side = i % 2 === 0 ? -0.0046 : 0.0046;
    const cz = i > 4 ? (i - 4) * 0.0045 : 0;
    addCylinderZ(magGroup, `Brass_Case${i}`, 0.0068, 0.0068, 0.042, side, cy, 0.008 + cz, brassMat, 8);
    addCylinderZ(magGroup, `Metal_CopperTip${i}`, 0.001, 0.0066, 0.017, side, cy, -0.021 + cz, copperMat, 8);
  }
  addBeveledBox(magGroup, 'Metal_MagFloorplate', 0.044, 0.016, 0.082, 0, -0.098, 0.01, 0.0022, anodizedMat, 1, 3.8, 0.72);
  addBox(magGroup, 'Rubber_MagFloorTab', 0.024, 0.008, 0.022, 0, -0.106, 0.014, rubberMat, 4.0, 0.68);
  root.add(magGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'MuzzlePoint';
  muzzlePoint.position.set(0, 0.024, -0.745);
  root.add(muzzlePoint);

  const laserPoint = new THREE.Object3D();
  laserPoint.name = 'LaserPoint';
  laserPoint.position.set(-0.044, 0.032, -0.505);
  root.add(laserPoint);

  return root;
}

// ---------------------------------------------------------------------------
// 2. LEYLEK: Heavy bolt-action long-range tactical sniper rifle
//    Optical axis: y = 0.112 (flared ocular bell + Glass_ScopeRear facing viewer)
//    Features under-barrel skeletal carry bridge with 5 circular cutouts (no
//    top carry handle), uninterrupted top Picatinny rail, chunky round rear bolt
//    shroud cap + teardrop knob (BoltGroup @ [0, 0.022, -0.01]), wide oval palm-
//    shelf grip rest, twin-rod telescoping stock + monopod, straight 5-round box
//    magazine, forward bipod (z = -0.625..-0.85, clear of left hand z ≈ -0.39),
//    and cylindrical multi-baffle muzzle brake (3 slots + 3x2 radial side ports).
//    SkinBody_* strictly on receiver shell, under-barrel bridge, cheek riser,
//    grip inlay, and scope main tube sleeve.
// ---------------------------------------------------------------------------

function buildLeylek() {
  const root = new THREE.Group();
  root.name = 'leylek';

  // SkinBody_* ONLY on receiver shell, under-barrel skeletal carry bridge,
  // cheek riser, grip inlay, and scope main tube sleeve.
  const bodyMat = makeMat('SkinBody_Chassis', PALETTE.sea, 0.42, 0.3);
  // Strictly non-skin parkerized steel, chrome bolt, matte rubber, and optic glass
  const steelMat = makeMat('Metal_ParkerizedSteel', 0x22272c, 0.34, 0.86);
  const boltChromeMat = makeMat('Metal_BoltChrome', 0x9aa6b0, 0.18, 0.95);
  const rubberMat = makeMat('Rubber_Grip', 0x171a1d, 0.92, 0.04);
  const boreMat = makeMat('Rubber_BoreRecess', 0x050607, 0.98, 0.02);
  const scopeFrontLensMat = makeMat('Glass_ScopeLens', 0x20b889, 0.05, 0.94, {
    emissive: 0x0a4a38,
    emissiveIntensity: 0.46,
    transparent: true,
    opacity: 0.72,
  });
  // Distinct material signature preserves Glass_ScopeRear node name after merging
  const scopeRearLensMat = makeMat('Glass_ScopeRear', 0x26323a, 0.06, 0.96, {
    emissive: 0x0b161d,
    emissiveIntensity: 0.28,
    transparent: true,
    opacity: 0.88,
  });

  // 1. Blocky machined tactical receiver chassis (SkinBody_*) + side relief & top rail
  const receiver = addBeveledProfile(
    root,
    'SkinBody_Receiver',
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
    0,
    3.0,
    2,
    2,
  );
  applyNormalCreviceAO(receiver.geometry, 0.66, 0.94, 1.0);

  // Left-side stepped bolt-stop / tactical rail plate visible in first-person view
  const sidePlate = addBeveledBox(root, 'SkinBody_LeftSidePlate', 0.016, 0.042, 0.098, -0.041, 0.002, 0.032, 0.0022, bodyMat, 1, 3.6);
  applyNormalCreviceAO(sidePlate.geometry, 0.7, 0.94, 1.0);
  addHexPinX(root, 'Metal_SidePlatePinF', 0.0038, 0.022, 0.002, 0.0, boltChromeMat, boreMat);
  addHexPinX(root, 'Metal_SidePlatePinR', 0.0038, 0.022, 0.002, 0.064, boltChromeMat, boreMat);

  // Right-side recessed ejection port cavity + chamfered steel rail strip + pins
  addBox(root, 'Rubber_EjectionPortCavity', 0.03, 0.032, 0.148, 0.028, 0.024, -0.035, boreMat, 3.2, 0.24);
  for (let i = 0; i < 3; i++) {
    addBox(root, `Rubber_ChassisFluteL${i}`, 0.006, 0.011, 0.064, -0.039, -0.018, -0.205 + i * 0.088, boreMat, 3.5, 0.28);
    addBox(root, `Rubber_ChassisFluteR${i}`, 0.006, 0.011, 0.064, 0.039, -0.018, -0.205 + i * 0.088, boreMat, 3.5, 0.28);
  }
  addBox(root, 'Metal_ChassisRailStrip', 0.079, 0.0085, 0.34, 0, -0.034, -0.078, steelMat, 3.4, 0.72);
  addHexPinX(root, 'Metal_ChassisPinF', 0.0056, 0.082, 0.018, -0.238, boltChromeMat, boreMat);
  addHexPinX(root, 'Metal_ChassisPinM', 0.0056, 0.082, -0.028, -0.055, boltChromeMat, boreMat);
  addHexPinX(root, 'Metal_ChassisPinR', 0.0058, 0.082, 0.002, 0.095, boltChromeMat, boreMat);

  // Stepped front receiver barrel-nut collar bridging into cylindrical free-float shroud
  addCylinderZ(root, 'Metal_ReceiverFrontCollar', 0.041, 0.043, 0.044, 0, 0.016, -0.286, steelMat, 18, false, 0.88);

  // Full-length uninterrupted milled top Picatinny rail directly under the scope
  addTopRail(root, 'Metal_TopRail', 0.1, -0.292, 0.056, 0.042, steelMat);

  // 2. Iconic CheyTac M200 under-barrel skeletal carry bridge (NO top carry handle!)
  //    Lower horizontal beam with 5 circular lightening cutouts + open carry window + front gusset pin hole
  const bridgeOuterZY = [
    [-0.22, -0.016],
    [-0.59, -0.016],
    [-0.59, -0.066],
    [-0.515, -0.095],
    [-0.236, -0.095],
    [-0.22, -0.078],
  ];
  const bridgeHolesZY = [
    // Main open carry-handle window underneath the barrel shroud
    [
      [-0.264, -0.022],
      [-0.494, -0.022],
      [-0.494, -0.061],
      [-0.264, -0.061],
    ],
    // Small circular lightening hole in the front solid trapezoidal gusset
    makeCircleHolePoints(-0.548, -0.046, 0.0078, 10),
    // 5 circular lightening cutouts punched through the lower horizontal beam
    makeCircleHolePoints(-0.28, -0.0785, 0.0092, 10),
    makeCircleHolePoints(-0.33, -0.0785, 0.0092, 10),
    makeCircleHolePoints(-0.38, -0.0785, 0.0092, 10),
    makeCircleHolePoints(-0.43, -0.0785, 0.0092, 10),
    makeCircleHolePoints(-0.48, -0.0785, 0.0092, 10),
  ];
  addProfileWithHoles(
    root,
    'SkinBody_UnderBridge',
    bridgeOuterZY,
    bridgeHolesZY,
    0.04,
    0.0028,
    bodyMat,
    0,
    3.2,
    1,
    0.45,
  );
  // Subtle lower retention tab behind the rear vertical leg
  addBeveledBox(root, 'Metal_BridgeLatch', 0.016, 0.02, 0.01, 0, -0.102, -0.228, 0.0014, steelMat, 1, 4.0, 0.72);

  // 3. Cylindrical free-float barrel shroud (100% dark matte parkerized steel)
  const shroud = addCylinderZ(root, 'Metal_BarrelShroud', 0.033, 0.0355, 0.37, 0, 0.016, -0.47, steelMat, 18, false, 0.9);
  applyNormalCreviceAO(shroud.geometry, 0.64, 0.92, 1.0);
  // Raised machined clamp bands along shroud
  addCylinderZ(root, 'Metal_ShroudBandMid', 0.039, 0.039, 0.018, 0, 0.016, -0.415, steelMat, 16, false, 0.92);
  addCylinderZ(root, 'Metal_ShroudBandBridge', 0.0385, 0.0385, 0.018, 0, 0.016, -0.578, steelMat, 16, false, 0.9);
  // Front bipod yoke block + top indexing lug
  addBeveledBox(root, 'Metal_ShroudCollar', 0.068, 0.046, 0.056, 0, 0.014, -0.635, 0.0028, steelMat, 1, 3.6, 0.88);
  addBeveledBox(root, 'Metal_ShroudTopLug', 0.028, 0.015, 0.052, 0, 0.047, -0.635, 0.002, steelMat, 1, 3.8, 0.92);

  // 4. Chunky round rear bolt shroud cap + proud top cocking lug (prominent in FPS view)
  addCylinderZ(root, 'Metal_BoltShroudCap', 0.0285, 0.0295, 0.048, 0, 0.018, 0.132, steelMat, 20, false, 0.88);
  addCylinderZ(root, 'Metal_BoltShroudRim', 0.025, 0.0265, 0.01, 0, 0.018, 0.159, steelMat, 18, false, 0.78);
  addCylinderZ(root, 'Rubber_BoltShroudRecess', 0.009, 0.009, 0.004, 0, 0.018, 0.163, boreMat, 12, false, 0.28);
  addBeveledBox(root, 'Metal_BoltShroudLug', 0.018, 0.022, 0.036, 0, 0.046, 0.128, 0.0024, steelMat, 1, 3.8, 0.94);

  // 5. Twin-rod telescoping collapsible skeleton stock + contoured cheek riser + rear monopod
  addBeveledBox(root, 'Metal_StockHinge', 0.068, 0.09, 0.046, 0, -0.008, 0.134, 0.0035, steelMat, 1, 3.6, 0.84);
  addCylinderZ(root, 'Metal_StockRodL', 0.0095, 0.0095, 0.295, -0.029, -0.028, 0.282, steelMat, 12, false, 0.92);
  addCylinderZ(root, 'Metal_StockRodR', 0.0095, 0.0095, 0.295, 0.029, -0.028, 0.282, steelMat, 12, false, 0.92);
  for (let i = 0; i < 4; i++) {
    addCylinderZ(root, `Metal_StockNotchL${i}`, 0.0114, 0.0114, 0.006, -0.029, -0.028, 0.21 + i * 0.045, boltChromeMat, 8, false, 0.85);
    addCylinderZ(root, `Metal_StockNotchR${i}`, 0.0114, 0.0114, 0.006, 0.029, -0.028, 0.21 + i * 0.045, boltChromeMat, 8, false, 0.85);
  }
  // Contoured C-shaped cheek riser & rear skeletal buttstock frame (SkinBody_*)
  const stockFrameZY = [
    [0.258, 0.036],
    [0.424, 0.036],
    [0.424, -0.088],
    [0.348, -0.088],
    [0.348, -0.056],
    [0.394, -0.056],
    [0.394, 0.008],
    [0.258, 0.008],
  ];
  const cheek = addBeveledProfile(root, 'SkinBody_CheekRiser', stockFrameZY, 0.054, 0.004, bodyMat, 0, 3.0, 2, 2);
  applyNormalCreviceAO(cheek.geometry, 0.68, 0.95, 1.0);
  addHexPinX(root, 'Metal_CheekAdjBolt', 0.0056, 0.064, 0.022, 0.342, boltChromeMat, boreMat);
  // Thick vertical rubberized buttpad
  addBeveledBox(root, 'Metal_ButtplateFrame', 0.06, 0.146, 0.022, 0, -0.024, 0.426, 0.0035, steelMat, 1, 3.6, 0.84);
  addBeveledBox(root, 'Rubber_Buttpad', 0.064, 0.144, 0.02, 0, -0.024, 0.444, 0.003, rubberMat, 1, 3.6, 0.88);
  for (let i = 0; i < 6; i++) {
    addBox(root, `Rubber_ButtRib${i}`, 0.056, 0.007, 0.006, 0, -0.078 + i * 0.022, 0.454, steelMat, 4.0, 0.65);
  }
  // Compact fold-down rear monopod
  addCylinderY(root, 'Metal_MonopodMount', 0.012, 0.012, 0.022, 0, -0.092, 0.388, steelMat, 10, 0.8);
  addCylinderY(root, 'Metal_MonopodShaft', 0.009, 0.009, 0.044, 0, -0.114, 0.388, steelMat, 10, 0.74);
  addKnurlY(root, 'Metal_MonopodKnurl', 0.0096, 0.018, 0, -0.112, 0.388, boltChromeMat, 8, 0.0016, 0.0016);
  addBeveledBox(root, 'Rubber_MonopodFoot', 0.028, 0.012, 0.028, 0, -0.136, 0.388, 0.002, rubberMat, 1, 4.0, 0.72);

  // 6. Ergonomic pistol grip with SkinBody_* inlay + wide oval palm-shelf heel rest
  const pGrip = addBeveledProfile(
    root,
    'Rubber_Grip',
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
    0,
    3.5,
    2,
    2,
  );
  applyVerticalCavityAO(pGrip.geometry, -0.152, -0.042, 0.68, 0.96);
  addBeveledProfile(
    root,
    'SkinBody_GripInlay',
    [
      [0.092, -0.056],
      [0.056, -0.056],
      [0.08, -0.136],
      [0.108, -0.136],
    ],
    0.044,
    0.002,
    bodyMat,
    0,
    4.0,
    1,
    1,
    0.92,
  );
  // Iconic wide oval palm-shelf heel rest flange at grip bottom (~0.056 x 0.018 x 0.082)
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
  normalizeExtrudeUVs(shelfGeo, 4.0);
  shelfGeo.rotateX(Math.PI / 2);
  shelfGeo.translate(0, 0.007, 0);
  shelfGeo.computeVertexNormals();
  applyNormalCreviceAO(shelfGeo, 0.64, 0.92, 1.0);
  addMesh(root, 'Rubber_GripPalmShelf', shelfGeo, rubberMat, 0, -0.155, 0.104);
  addHexPinX(root, 'Metal_GripShelfBolt', 0.0042, 0.06, -0.155, 0.104, boltChromeMat, boreMat);

  // Trigger guard frame + curved trigger shoe
  addBeveledBox(root, 'Metal_TriggerGuard', 0.024, 0.01, 0.088, 0, -0.072, 0.006, 0.0018, steelMat, 1, 3.8, 0.7);
  addBeveledBox(root, 'Metal_TriggerGuardFront', 0.024, 0.032, 0.01, 0, -0.058, -0.034, 0.0016, steelMat, 1, 3.8, 0.74);
  addBox(root, 'Metal_TriggerShoe', 0.011, 0.025, 0.01, 0, -0.054, 0.012, boltChromeMat, 4.0, 0.78);

  // 7. Twin folding front bipod legs mounted FORWARD underneath shroud front (z = -0.625..-0.85)
  //    100% clear of the left gloved support hand at z ≈ -0.39.
  addBeveledBox(root, 'Metal_BipodYoke', 0.068, 0.028, 0.044, 0, -0.036, -0.625, 0.0025, steelMat, 1, 3.6, 0.8);
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    const leg = addCylinderZ(
      root,
      `Metal_BipodLeg${tag}`,
      0.0102,
      0.0102,
      0.228,
      side * 0.048,
      -0.064,
      -0.735,
      steelMat,
      10,
      false,
      0.86,
    );
    leg.rotation.y = side * 0.065;
    leg.rotation.x = -0.13;
    for (let i = 0; i < 3; i++) {
      const t = (i + 1) / 4;
      addCylinderZ(
        root,
        `Metal_BipodNotch${tag}${i}`,
        0.0135,
        0.0135,
        0.011,
        side * (0.044 + t * 0.012),
        -0.049 - t * 0.029,
        -0.635 - t * 0.21,
        steelMat,
        10,
        false,
        0.94,
      );
    }
    addBeveledBox(
      root,
      `Rubber_BipodFoot${tag}`,
      0.024,
      0.014,
      0.032,
      side * 0.056,
      -0.08,
      -0.848,
      0.002,
      rubberMat,
      1,
      4.0,
      0.78,
    );
  }

  // 8. Long deeply fluted heavy barrel (8 axial flutes) + massive cylindrical multi-baffle brake
  addCylinderZ(root, 'Metal_BarrelMain', 0.019, 0.0245, 0.48, 0, 0.016, -0.87, steelMat, 20, false, 0.9);
  addCylinderZ(root, 'Metal_BarrelStepCollar', 0.0235, 0.026, 0.052, 0, 0.016, -0.775, steelMat, 16, false, 0.92);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const rib = addBox(
      root,
      `Metal_BarrelFlute${i}`,
      0.0048,
      0.0096,
      0.295,
      Math.cos(a) * 0.0205,
      0.016 + Math.sin(a) * 0.0205,
      -0.945,
      steelMat,
      4.0,
      0.56,
    );
    rib.rotation.z = a + Math.PI / 2;
  }

  // Massive cylindrical multi-baffle muzzle brake: 3 transverse baffle slots + 3x2 radial side ports
  addCylinderZ(root, 'Metal_BrakeRearNeck', 0.024, 0.024, 0.03, 0, 0.016, -1.098, steelMat, 16, false, 0.88);
  addCylinderZ(root, 'Metal_BrakeCore', 0.0282, 0.0282, 0.146, 0, 0.016, -1.182, steelMat, 20, false, 0.9);
  // 3 transverse gas baffle slot rings
  for (let i = 0; i < 3; i++) {
    const sz = -1.124 - i * 0.028;
    addCylinderZ(root, `Rubber_BrakeSlot${i}`, 0.0286, 0.0286, 0.011, 0, 0.016, sz, boreMat, 16, true, 0.22);
    addCylinderZ(root, `Metal_BrakeRing${i}`, 0.0298, 0.0298, 0.009, 0, 0.016, sz - 0.012, steelMat, 18, false, 0.95);
  }
  // 3x2 radial circular side ports on both flanks near muzzle face
  const sidePortGeo = new THREE.CircleGeometry(0.0044, 8);
  sidePortGeo.rotateY(Math.PI / 2);
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    for (let c = 0; c < 3; c++) {
      const pz = -1.202 - c * 0.016;
      for (let r = 0; r < 2; r++) {
        const py = 0.016 + (r === 0 ? 0.0075 : -0.0075);
        const port = addMesh(
          root,
          `Rubber_BrakePort${tag}${c}_${r}`,
          sidePortGeo.clone(),
          boreMat,
          side * 0.0285,
          py,
          pz,
          0.22,
        );
        if (side < 0) port.rotation.y = Math.PI;
      }
    }
  }
  sidePortGeo.dispose();
  addCylinderZ(root, 'Metal_BrakeCrown', 0.0265, 0.0285, 0.008, 0, 0.016, -1.252, steelMat, 18, false, 0.92);
  addHollowBoreZ(root, 'Rubber_BrakeBore', 0.0155, 0, 0.016, -1.2565, boreMat, 14);

  // 9. Fluted chrome bolt + angled lever + chunky teardrop knob (BoltGroup pivot exact: 0, 0.022, -0.01)
  const boltGroup = new THREE.Group();
  boltGroup.name = 'BoltGroup';
  boltGroup.position.set(0, 0.022, -0.01);
  addCylinderZ(boltGroup, 'Metal_BoltBody', 0.0168, 0.0168, 0.225, 0, 0, 0, boltChromeMat, 16, false, 0.98);
  addCylinderZ(boltGroup, 'Metal_BoltRearCollar', 0.0205, 0.0205, 0.018, 0, 0, 0.102, steelMat, 14, false, 0.88);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const bf = addBox(
      boltGroup,
      `Metal_BoltFlute${i}`,
      0.0028,
      0.0028,
      0.165,
      Math.cos(a) * 0.0162,
      Math.sin(a) * 0.0162,
      -0.01,
      steelMat,
      4.0,
      0.48,
    );
    bf.rotation.z = a;
  }
  const lever = addBox(boltGroup, 'Metal_BoltLever', 0.082, 0.0145, 0.0145, 0.045, -0.012, 0.056, steelMat, 3.8, 0.9);
  lever.rotation.z = -0.36;
  const knobPts = [
    new THREE.Vector2(0.004, 0.0),
    new THREE.Vector2(0.0095, 0.008),
    new THREE.Vector2(0.0175, 0.024),
    new THREE.Vector2(0.0212, 0.038),
    new THREE.Vector2(0.0155, 0.054),
    new THREE.Vector2(0.002, 0.06),
  ];
  const knob = addMesh(boltGroup, 'Metal_BoltKnob', new THREE.LatheGeometry(knobPts, 12), boltChromeMat, 0.082, -0.028, 0.056, 0.96);
  knob.rotation.z = -0.4;
  root.add(boltGroup);

  // 10. Large straight detachable 5-round steel box magazine (MagGroup)
  const magGroup = new THREE.Group();
  magGroup.name = 'MagGroup';
  magGroup.position.set(0, -0.088, -0.14);
  const magBody = addBeveledBox(magGroup, 'Metal_MagBody', 0.054, 0.128, 0.118, 0, 0, 0, 0.0028, steelMat, 1, 3.4);
  applyVerticalCavityAO(magBody.geometry, -0.064, 0.064, 0.92, 0.56);
  for (let i = 0; i < 4; i++) {
    addBox(magGroup, `Rubber_MagRib${i}`, 0.058, 0.09, 0.007, 0, 0.002, -0.038 + i * 0.025, rubberMat, 4.0, 0.65);
  }
  addBeveledBox(magGroup, 'Metal_MagPlate', 0.06, 0.02, 0.124, 0, -0.06, 0, 0.0022, steelMat, 1, 3.6, 0.78);
  root.add(magGroup);
  addBeveledBox(root, 'Metal_MagReleasePaddle', 0.026, 0.03, 0.012, 0, -0.068, -0.072, 0.0018, steelMat, 1, 3.8, 0.76);

  // 11. Oversized flared variable telescopic scope (optical centerline EXACTLY at y = 0.112)
  addBeveledBox(root, 'Metal_ScopeBridge', 0.044, 0.016, 0.242, 0, 0.064, -0.115, 0.002, steelMat, 1, 3.6, 0.68);
  addBeveledBox(root, 'Metal_ScopeRingRear', 0.048, 0.056, 0.03, 0, 0.084, -0.025, 0.0025, steelMat, 1, 3.6, 0.88);
  addBeveledBox(root, 'Metal_ScopeRingFront', 0.048, 0.056, 0.03, 0, 0.084, -0.205, 0.0025, steelMat, 1, 3.6, 0.88);
  addHexPinX(root, 'Metal_ScopeRingBoltR', 0.0048, 0.056, 0.074, -0.025, boltChromeMat, boreMat);
  addHexPinX(root, 'Metal_ScopeRingBoltF', 0.0048, 0.056, 0.074, -0.205, boltChromeMat, boreMat);

  // Main tube (Metal_*) + optional accent SkinBody_* tube sleeve bands
  addCylinderZ(root, 'Metal_ScopeTube', 0.024, 0.024, 0.275, 0, 0.112, -0.132, steelMat, 18, false, 0.92);
  addCylinderZ(root, 'SkinBody_ScopeSleeveR', 0.0256, 0.0256, 0.044, 0, 0.112, -0.068, bodyMat, 16, false, 0.94);
  addCylinderZ(root, 'SkinBody_ScopeSleeveF', 0.0256, 0.0256, 0.042, 0, 0.112, -0.165, bodyMat, 16, false, 0.94);

  // Wide flared ocular bell facing viewer + recessed dark backing + Glass_ScopeRear (+Z normal)
  // Metal_ScopeOcularBell ends at z = +0.092; backing sits at +0.0925 and Glass_ScopeRear at +0.0942.
  addCylinderZ(root, 'Metal_ScopeOcularBell', 0.024, 0.0365, 0.088, 0, 0.112, 0.048, steelMat, 20, false, 0.94);
  addCylinderZ(root, 'Metal_ScopeOcularRim', 0.0378, 0.0378, 0.016, 0, 0.112, 0.094, steelMat, 20, true, 0.96);
  const ocularLipGeo = new THREE.TorusGeometry(0.0362, 0.0024, 6, 20);
  addMesh(root, 'Metal_ScopeOcularLip', ocularLipGeo, steelMat, 0, 0.112, 0.101, 0.94);
  addCylinderZ(root, 'Rubber_ScopeOcularInner', 0.0345, 0.0345, 0.018, 0, 0.112, 0.093, boreMat, 18, true, 0.24);
  const rearBackingGeo = new THREE.CircleGeometry(0.0348, 20);
  addMesh(root, 'Rubber_ScopeOcularBacking', rearBackingGeo, boreMat, 0, 0.112, 0.0925, 0.22);
  const rearLensGeo = new THREE.CircleGeometry(0.0328, 20);
  addMesh(root, 'Glass_ScopeRear', rearLensGeo, scopeRearLensMat, 0, 0.112, 0.0942);

  // Flared objective bell + sunshade + coated Glass_ScopeFront objective lens
  addCylinderZ(root, 'Metal_ScopeBell', 0.0378, 0.024, 0.132, 0, 0.112, -0.335, steelMat, 20, false, 0.92);
  addCylinderZ(root, 'Metal_ScopeSunshade', 0.0385, 0.0378, 0.082, 0, 0.112, -0.442, steelMat, 20, true, 0.92);
  addCylinderZ(root, 'Rubber_ScopeShadeInner', 0.0355, 0.0355, 0.078, 0, 0.112, -0.44, boreMat, 16, true, 0.25);
  addCylinderZ(root, 'Glass_ScopeFront', 0.033, 0.033, 0.008, 0, 0.112, -0.405, scopeFrontLensMat, 18);

  // Subtle side magnification throw lever
  const throwLever = addBox(root, 'Metal_ScopeThrowLever', 0.008, 0.026, 0.01, 0.027, 0.132, 0.006, steelMat, 4.0, 0.9);
  throwLever.rotation.z = -0.68;

  // Tall knurled elevation, windage, and parallax turrets
  addCylinderY(root, 'Metal_TurretElev', 0.0158, 0.0158, 0.034, 0, 0.146, -0.115, steelMat, 14, 0.94);
  addKnurlY(root, 'Metal_TurretElevKnurl', 0.0164, 0.024, 0, 0.147, -0.115, boltChromeMat, 8, 0.002, 0.002);
  const tSideGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.03, 12);
  tSideGeo.rotateZ(Math.PI / 2);
  addMesh(root, 'Metal_TurretWind', tSideGeo, steelMat, 0.037, 0.112, -0.115, 0.92);
  addMesh(root, 'Metal_TurretParallax', tSideGeo.clone(), steelMat, -0.037, 0.112, -0.115, 0.9);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const kr = addBox(
      root,
      `Metal_TurretWindKnurl${i}`,
      0.02,
      0.002,
      0.002,
      0.04,
      0.112 + Math.cos(a) * 0.0145,
      -0.115 + Math.sin(a) * 0.0145,
      boltChromeMat,
      5.0,
      0.84,
    );
    kr.rotation.x = a;
  }

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'MuzzlePoint';
  muzzlePoint.position.set(0, 0.016, -1.255);
  root.add(muzzlePoint);

  return root;
}

// ---------------------------------------------------------------------------
// 3. BURULGAN (ARI): Reference-exact Kriss S.V. counter-recoil SMG
//    Optical axis: y = 0.104 (hooded rectangular holo sight, red reticle)
//    Articulated folding StockGroup pivoted EXACTLY at (0.022, 0.018, 0.165)
//    SkinBody_* on upper receiver, Super-V lower housing, pistol grip shell,
//    rear frame loop & stock struts; barrel, rails, foregrip, optic & brass
//    strictly non-skin materials.
// ---------------------------------------------------------------------------

function buildBurulgan() {
  const root = new THREE.Group();
  root.name = 'burulgan';

  // SkinBody_* polymer/chassis shell (default sleek matte tactical charcoal matching ref)
  const bodyMat = makeMat('SkinBody_PolymerChassis', 0x262a2f, 0.48, 0.12);
  // Strictly non-skin metallic & rubber hardware
  const steelMat = makeMat('Metal_ParkerizedSteel', 0x1e2227, 0.34, 0.86);
  const barrelSteelMat = makeMat('Metal_BarrelSteel', 0x2f363e, 0.26, 0.92);
  const railSteelMat = makeMat('Metal_RailSteel', 0x3b434b, 0.3, 0.88);
  const rubberMat = makeMat('Rubber_Grip', 0x16191c, 0.92, 0.04);
  const boreMat = makeMat('Rubber_BoreRecess', 0x050607, 0.98, 0.02);
  const brassMat = makeMat('Brass_Cartridge', 0xe0b452, 0.22, 0.94);
  const copperMat = makeMat('Metal_CopperBullet', 0xba6f40, 0.26, 0.9);
  const lensMat = makeMat('Glass_HoloWindow', 0x203036, 0.06, 0.92, {
    emissive: 0x12080a,
    emissiveIntensity: 0.2,
    transparent: true,
    opacity: 0.32,
  });
  const reticleMat = makeMat('Emissive_Reticle_Burulgan', 0xff3535, 0.2, 0.0, {
    emissive: 0xff3535,
    emissiveIntensity: 2.5,
  });

  // 1. Sleek chamfered upper receiver shell spanning rear hinge to front muzzle block
  const upperReceiver = addBeveledProfile(
    root,
    'SkinBody_UpperReceiver',
    [
      [0.162, 0.056],
      [-0.312, 0.056],
      [-0.318, 0.012],
      [0.162, 0.012],
    ],
    0.048,
    0.0038,
    bodyMat,
    0,
    3.2,
    1,
    1,
  );
  applyNormalCreviceAO(upperReceiver.geometry, 0.68, 0.95, 1.0);

  // Mid bridge connecting upper receiver to Super-V lower housing and pistol grip
  const midReceiver = addBeveledProfile(
    root,
    'SkinBody_MidReceiver',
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
    0,
    3.2,
    1,
    1,
  );
  applyNormalCreviceAO(midReceiver.geometry, 0.62, 0.92, 1.0);

  // 2. Deep stepped Super-V recoil-mitigation lower housing (angled ~19° front chute)
  const superV = addBeveledProfile(
    root,
    'SkinBody_SuperVHousing',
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
    0,
    3.0,
    1,
    2,
  );
  applyNormalCreviceAO(superV.geometry, 0.64, 0.95, 1.0);

  // Forward recoil chute block housing the vertical foregrip & handstop shroud
  const foreShroud = addBeveledProfile(
    root,
    'SkinBody_ForeShroud',
    [
      [-0.204, -0.016],
      [-0.312, -0.016],
      [-0.312, -0.052],
      [-0.212, -0.052],
    ],
    0.046,
    0.0032,
    bodyMat,
    0,
    3.4,
    1,
    1,
  );
  applyNormalCreviceAO(foreShroud.geometry, 0.62, 0.92, 1.0);

  // Side recessed trapezoidal panel reliefs + molded takedown bosses + ejection port
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    // Raised bevel border frame + recessed dark relief panel on Super-V flank
    const relief = addBeveledProfile(
      root,
      `Rubber_SideRelief${tag}`,
      [
        [-0.088, -0.036],
        [-0.146, -0.036],
        [-0.168, -0.108],
        [-0.102, -0.108],
      ],
      0.006,
      0.001,
      boreMat,
      side * 0.0248,
      3.8,
      1,
      1,
      0.34,
    );
    relief.scale.set(1, 1, 1);

    // Molded secondary angled flank strip forward of relief
    addBeveledProfile(
      root,
      `Metal_SideSeam${tag}`,
      [
        [-0.064, -0.034],
        [-0.078, -0.034],
        [-0.072, -0.112],
        [-0.058, -0.112],
      ],
      0.004,
      0.0008,
      steelMat,
      side * 0.0252,
      4.0,
      1,
      1,
      0.56,
    );

    // Ambidextrous selector & safety switch
    const sBoss = addCylinderZ(
      root,
      `Metal_SafetyBoss${tag}`,
      0.0068,
      0.0068,
      0.007,
      side * 0.027,
      0.006,
      0.032,
      steelMat,
      10,
      false,
      0.84,
    );
    sBoss.rotation.y = Math.PI / 2;
    const sLever = addBox(
      root,
      `Rubber_SafetySwitch${tag}`,
      0.006,
      0.0065,
      0.022,
      side * 0.029,
      0.009,
      0.022,
      rubberMat,
      4.0,
      0.8,
    );
    sLever.rotation.x = 0.25;
    const fLever = addBox(
      root,
      `Metal_Selector${tag}`,
      0.006,
      0.0065,
      0.022,
      side * 0.029,
      0.032,
      -0.012,
      railSteelMat,
      4.0,
      0.9,
    );
    fLever.rotation.x = -0.22;
  }

  // Right-side horizontal ejection port recess & case deflector
  addBox(root, 'Rubber_EjectionCavity', 0.012, 0.019, 0.098, 0.0225, 0.026, -0.175, boreMat, 3.4, 0.24);
  addBeveledBox(root, 'Metal_EjectionDeflector', 0.009, 0.02, 0.015, 0.0275, 0.026, -0.122, 0.0014, steelMat, 1, 3.8, 0.84);

  // Molded circular pin/bolt bosses matching reference cluster
  addHexPinX(root, 'Metal_PinUpperFront', 0.0056, 0.058, 0.028, -0.258, railSteelMat, boreMat);
  addHexPinX(root, 'Metal_PinMidFront', 0.0058, 0.058, -0.026, -0.252, railSteelMat, boreMat);
  addHexPinX(root, 'Metal_PinUpperRear', 0.0054, 0.058, 0.028, 0.132, railSteelMat, boreMat);
  addHexPinX(root, 'Metal_PinLowerFront', 0.0054, 0.058, -0.118, -0.156, railSteelMat, boreMat);
  addHexPinX(root, 'Metal_PinLowerRear', 0.0054, 0.058, -0.118, -0.068, railSteelMat, boreMat);
  addBeveledBox(root, 'Metal_MagRelease', 0.008, 0.022, 0.036, 0.027, -0.024, -0.178, 0.0014, railSteelMat, 1, 4.0, 0.84);

  // 3. Full-length continuous top Picatinny rail + compact flip-up BUIS (strictly Metal_*)
  addTopRail(root, 'Metal_TopRail', 0.155, -0.308, 0.061, 0.038, railSteelMat);
  // Front & rear flip-up backup iron sight blocks
  addBeveledBox(root, 'Metal_FrontBUISBase', 0.028, 0.013, 0.03, 0, 0.075, -0.276, 0.0015, steelMat, 1, 3.8, 0.88);
  addBox(root, 'Metal_FrontBUISTab', 0.018, 0.008, 0.012, 0, 0.083, -0.276, railSteelMat, 4.0, 0.92);
  addBeveledBox(root, 'Metal_RearBUISBase', 0.03, 0.013, 0.034, 0, 0.075, 0.088, 0.0015, steelMat, 1, 3.8, 0.88);
  addBox(root, 'Metal_RearBUISLeaf', 0.02, 0.009, 0.014, 0, 0.083, 0.088, railSteelMat, 4.0, 0.92);

  // 4. Left-side recessed folding charging handle (BoltGroup)
  const boltGroup = new THREE.Group();
  boltGroup.name = 'BoltGroup';
  boltGroup.position.set(-0.029, 0.028, -0.19);
  addBeveledBox(boltGroup, 'Metal_BoltSlide', 0.01, 0.014, 0.062, 0, 0, 0, 0.0014, railSteelMat, 1, 3.8, 0.72);
  addCylinderZ(boltGroup, 'Metal_ChargingPivot', 0.0058, 0.0058, 0.012, -0.006, 0, -0.022, railSteelMat, 10, false, 0.9);
  addBeveledBox(boltGroup, 'Metal_BoltHandle', 0.02, 0.01, 0.012, -0.016, 0, -0.022, 0.0014, railSteelMat, 1, 3.8, 0.94);
  root.add(boltGroup);

  // 5. Upper front muzzle collar/shroud + thin protruding dark-steel barrel (strictly Metal_*)
  addCylinderZ(root, 'Metal_MuzzleShroud', 0.0155, 0.016, 0.036, 0, 0.034, -0.328, steelMat, 16, false, 0.86);
  addCylinderZ(root, 'Metal_MuzzleShroudRim', 0.0128, 0.0138, 0.008, 0, 0.034, -0.347, barrelSteelMat, 14, false, 0.82);
  addHollowBoreZ(root, 'Rubber_ShroudCap', 0.0105, 0, 0.034, -0.3515, boreMat, 12);

  // Thin protruding barrel extending cleanly forward past muzzle block
  addCylinderZ(root, 'Metal_Barrel', 0.0082, 0.0092, 0.092, 0, -0.002, -0.348, barrelSteelMat, 14, false, 0.92);
  addCylinderZ(root, 'Metal_BarrelCrown', 0.0088, 0.0082, 0.01, 0, -0.002, -0.391, steelMat, 14, false, 0.9);
  addHollowBoreZ(root, 'Rubber_BoreRecess', 0.0056, 0, -0.002, -0.3965, boreMat, 12);

  // Front handstop lip under muzzle + short lower Picatinny rail + compact ribbed vertical foregrip
  const handstop = addBeveledProfile(
    root,
    'Metal_HandstopLip',
    [
      [-0.284, -0.048],
      [-0.312, -0.048],
      [-0.306, -0.078],
      [-0.296, -0.078],
    ],
    0.022,
    0.0018,
    steelMat,
    0,
    3.8,
    1,
    1,
    0.84,
  );
  applyNormalCreviceAO(handstop.geometry, 0.6, 0.9, 1.0);
  addBeveledBox(root, 'Metal_UnderRail', 0.026, 0.01, 0.088, 0, -0.056, -0.25, 0.0012, railSteelMat, 1, 3.8, 0.6);

  const vfgPts = [
    new THREE.Vector2(0.003, 0.0),
    new THREE.Vector2(0.0172, 0.003),
    new THREE.Vector2(0.0178, 0.016),
    new THREE.Vector2(0.0148, 0.032),
    new THREE.Vector2(0.0142, 0.062),
    new THREE.Vector2(0.0162, 0.084),
    new THREE.Vector2(0.0182, 0.094),
    new THREE.Vector2(0.003, 0.098),
  ];
  const vfgGeo = new THREE.LatheGeometry(vfgPts, 14);
  applyVerticalCavityAO(vfgGeo, 0.0, 0.098, 0.72, 0.96);
  addMesh(root, 'Rubber_Foregrip', vfgGeo, rubberMat, 0, -0.156, -0.248);
  const vfgRibGeo = new THREE.TorusGeometry(0.0156, 0.0016, 4, 12);
  vfgRibGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    addMesh(root, `Metal_VfgRib${i}`, vfgRibGeo.clone(), steelMat, 0, -0.134 + i * 0.015, -0.248, 0.64);
  }

  // 6. Forward-raked extended stick magazine with witness slots & brass tips (MagGroup)
  //    MagGroup.rotation.x stays -0.19 (matching ViewmodelRig.ts); inner geometry adds -0.14
  //    for a crisp ~19° real-world Kriss S.V. rake matching the reference side view.
  const magGroup = new THREE.Group();
  magGroup.name = 'MagGroup';
  magGroup.position.set(0, -0.118, -0.150);
  magGroup.rotation.x = -0.19;

  const extraRake = -0.14;
  const tiltMatrix = new THREE.Matrix4().makeRotationX(extraRake);
  const addMagMesh = (name, geo, mat, lx, ly, lz, ao = 1.0) => {
    const m = addMesh(magGroup, name, geo, mat, 0, 0, 0, ao);
    m.geometry.translate(lx, ly, lz);
    m.geometry.applyMatrix4(tiltMatrix);
    m.geometry.computeVertexNormals();
    return m;
  };

  const magBodyGeo = new THREE.BoxGeometry(0.032, 0.198, 0.048);
  normalizeBoxUVs(magBodyGeo, 0.032, 0.198, 0.048, 3.6);
  applyVerticalCavityAO(magBodyGeo, -0.099, 0.099, 0.88, 0.6);
  addMagMesh('Metal_MagBody', magBodyGeo, steelMat, 0, -0.042, 0.0, 0.9);

  // Witness slot recesses on both flanks + top feed lip cutaway
  for (let i = 0; i < 5; i++) {
    const wy = -0.008 - i * 0.025;
    const slotGeo = new THREE.BoxGeometry(0.034, 0.008, 0.006);
    addMagMesh(`Rubber_MagWitness${i}`, slotGeo, boreMat, 0, wy, 0.012, 0.25);
  }
  // Exposed top brass cartridges visible at the magazine feed lips
  for (let i = 0; i < 2; i++) {
    const cy = 0.056 - i * 0.012;
    const caseGeo = new THREE.CylinderGeometry(0.0056, 0.0056, 0.028, 8);
    caseGeo.rotateX(-Math.PI / 2);
    addMagMesh(`Brass_TopRound${i}`, caseGeo, brassMat, i === 0 ? -0.004 : 0.004, cy, 0.003, 1.0);
    const tipGeo = new THREE.CylinderGeometry(0.001, 0.0054, 0.012, 8);
    tipGeo.rotateX(-Math.PI / 2);
    addMagMesh(`Metal_TopTip${i}`, tipGeo, copperMat, i === 0 ? -0.004 : 0.004, cy, -0.016, 1.0);
  }
  const magBaseGeo = new THREE.BoxGeometry(0.036, 0.016, 0.056);
  normalizeBoxUVs(magBaseGeo, 0.036, 0.016, 0.056, 3.8);
  addMagMesh('Metal_MagBase', magBaseGeo, steelMat, 0, -0.144, 0.0, 0.85);
  const magBumpGeo = new THREE.BoxGeometry(0.034, 0.007, 0.052);
  addMagMesh('Rubber_MagBumper', magBumpGeo, rubberMat, 0, -0.155, 0.0, 0.72);
  root.add(magGroup);

  // 7. Contoured pistol grip, trigger guard & signature rear angled frame loop
  const gripShell = addBeveledProfile(
    root,
    'SkinBody_PistolGrip',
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
    0,
    3.4,
    1,
    2,
  );
  applyVerticalCavityAO(gripShell.geometry, -0.128, -0.012, 0.72, 0.98);

  // Side rubberized grip texture panels on pistol grip
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    addBeveledProfile(
      root,
      `Rubber_GripPanel${tag}`,
      [
        [0.096, -0.026],
        [0.058, -0.026],
        [0.076, -0.106],
        [0.116, -0.098],
      ],
      0.006,
      0.0012,
      rubberMat,
      side * 0.0175,
      4.5,
      1,
      2,
      0.86,
    );
  }
  addBeveledBox(root, 'Rubber_GripBaseCap', 0.038, 0.01, 0.05, 0, -0.127, 0.092, 0.0018, rubberMat, 1, 4.0, 0.76);

  // Angled trigger guard + inner curved trigger blade
  const trigGuard = addBeveledProfile(
    root,
    'SkinBody_TriggerGuard',
    [
      [0.054, -0.062],
      [-0.048, -0.062],
      [-0.044, -0.072],
      [0.056, -0.072],
    ],
    0.022,
    0.0016,
    bodyMat,
    0,
    3.8,
    1,
    1,
    0.72,
  );
  applyNormalCreviceAO(trigGuard.geometry, 0.62, 0.9, 1.0);
  addBeveledProfile(
    root,
    'Metal_Trigger',
    [
      [0.028, -0.014],
      [0.01, -0.014],
      [0.004, -0.054],
      [0.018, -0.056],
      [0.024, -0.032],
    ],
    0.01,
    0.0012,
    steelMat,
    0,
    4.0,
    1,
    1,
    0.66,
  );

  // Characteristic Kriss S.V. rear angled frame loop connecting bottom heel of Super-V to grip base
  const frameLoop = addBeveledProfile(
    root,
    'SkinBody_FrameLoop',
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
    0,
    3.6,
    1,
    2,
  );
  applyNormalCreviceAO(frameLoop.geometry, 0.62, 0.9, 1.0);

  // 8. Rectangular hooded holographic optic sight seated centrally on top rail
  //    Optical reticle centered EXACTLY at y = 0.104 (matches ADS_POSES.burulgan)
  addBeveledBox(root, 'Metal_OpticBase', 0.046, 0.014, 0.098, 0, 0.074, -0.068, 0.0018, steelMat, 1, 3.8, 0.74);
  addBeveledBox(root, 'Metal_OpticClamp', 0.01, 0.011, 0.028, -0.025, 0.073, -0.068, 0.0014, railSteelMat, 1, 4.0, 0.9);
  addCylinderZ(root, 'Metal_OpticClampNut', 0.0055, 0.0055, 0.008, 0.026, 0.073, -0.068, railSteelMat, 8, false, 0.9);
  // Forward battery housing lump
  addBeveledBox(root, 'Metal_OpticBattery', 0.036, 0.022, 0.038, 0, 0.088, -0.104, 0.0032, steelMat, 1, 3.8, 0.88);
  // Protective rounded rectangular hood surrounding y = 0.104 eye-line window
  const hoodArch = addProfileWithHoles(
    root,
    'Metal_OpticHood',
    [
      [0.024, 0.08],
      [0.024, 0.122],
      [0.018, 0.131],
      [-0.018, 0.131],
      [-0.024, 0.122],
      [-0.024, 0.08],
    ],
    [
      [
        [0.0175, 0.086],
        [-0.0175, 0.086],
        [-0.0175, 0.122],
        [0.0175, 0.122],
      ],
    ],
    0.048,
    0.0018,
    steelMat,
    0,
    3.8,
    1,
    0.6,
  );
  hoodArch.rotation.y = Math.PI / 2;
  hoodArch.position.set(0, 0, -0.064);
  // Windage / brightness side knob
  const adjKnobGeo = new THREE.CylinderGeometry(0.0058, 0.0058, 0.01, 8);
  adjKnobGeo.rotateZ(Math.PI / 2);
  addMesh(root, 'Metal_OpticWindKnob', adjKnobGeo, railSteelMat, 0.027, 0.095, -0.056, 0.88);
  // Tinted transparent lens glass + collimated glowing red reticle centered at y = 0.104
  const lens = addMesh(root, 'Glass_HoloWindow', new THREE.PlaneGeometry(0.034, 0.034), lensMat, 0, 0.104, -0.086);
  lens.rotation.x = 0.06;
  addMesh(root, 'Emissive_Reticle_Burulgan', new THREE.PlaneGeometry(0.03, 0.026), reticleMat, 0, 0.104, -0.080);

  // 9. Stationary rear hinge block + Articulated Folding StockGroup
  //    CRITICAL: StockGroup pivot sits EXACTLY at (0.022, 0.018, 0.165)
  addBeveledBox(root, 'Metal_StockHingeMount', 0.048, 0.062, 0.024, 0, 0.02, 0.162, 0.003, steelMat, 1, 3.6, 0.88);
  addCylinderY(root, 'Metal_StockHingePin', 0.009, 0.009, 0.058, 0.022, 0.018, 0.165, railSteelMat, 12, 0.88);

  const stockGroup = new THREE.Group();
  stockGroup.name = 'StockGroup';
  stockGroup.position.set(0.022, 0.018, 0.165);

  // Hinge knuckle arm offsetting cleanly from right-side pivot (0,0,0) to centerline (lx=-0.020)
  addBeveledBox(stockGroup, 'Metal_StockKnuckle', 0.032, 0.042, 0.028, -0.008, 0.002, 0.012, 0.0025, steelMat, 1, 3.8, 0.86);

  // Upper angled skeletonized strut extending rearward (+Z) with subtle ~10° downward slope
  const upperStrut = addBeveledProfile(
    stockGroup,
    'SkinBody_StockTopStrut',
    [
      [0.016, 0.024],
      [0.244, -0.018],
      [0.244, -0.042],
      [0.016, -0.002],
    ],
    0.024,
    0.0028,
    bodyMat,
    -0.018,
    3.4,
    1,
    1,
  );
  applyNormalCreviceAO(upperStrut.geometry, 0.68, 0.94, 1.0);

  // Recessed side slot along upper stock arm
  addBox(stockGroup, 'Rubber_StockArmSlot', 0.026, 0.008, 0.128, -0.018, 0.001, 0.105, rubberMat, 3.8, 0.25);

  // Lower thin angled diagonal brace joining underside of upper arm to bottom of buttplate
  const lowerStrut = addBeveledProfile(
    stockGroup,
    'SkinBody_StockBotStrut',
    [
      [0.184, -0.024],
      [0.204, -0.028],
      [0.236, -0.142],
      [0.22, -0.142],
    ],
    0.016,
    0.002,
    bodyMat,
    -0.018,
    3.8,
    1,
    1,
  );
  applyNormalCreviceAO(lowerStrut.geometry, 0.64, 0.92, 1.0);

  // Thin vertical rubberized buttplate connecting upper & lower struts
  addBeveledProfile(
    stockGroup,
    'Metal_StockPlate',
    [
      [0.236, -0.016],
      [0.252, -0.018],
      [0.242, -0.148],
      [0.222, -0.146],
    ],
    0.036,
    0.0026,
    steelMat,
    -0.018,
    3.6,
    1,
    1,
    0.86,
  );
  addBeveledProfile(
    stockGroup,
    'Rubber_StockButtpad',
    [
      [0.25, -0.018],
      [0.262, -0.02],
      [0.252, -0.146],
      [0.24, -0.148],
    ],
    0.04,
    0.0024,
    rubberMat,
    -0.018,
    4.0,
    1,
    1,
    0.84,
  );
  for (let i = 0; i < 4; i++) {
    addBox(
      stockGroup,
      `Metal_StockButtRib${i}`,
      0.032,
      0.006,
      0.005,
      -0.018,
      -0.042 - i * 0.026,
      0.261 - i * 0.002,
      steelMat,
      4.0,
      0.62,
    );
  }
  root.add(stockGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'MuzzlePoint';
  muzzlePoint.position.set(0, -0.002, -0.398);
  root.add(muzzlePoint);

  return root;
}

// ---------------------------------------------------------------------------
// 4. CAXMAQ: Tactical semi-auto sidearm pistol
// ---------------------------------------------------------------------------

function buildCaxmaq() {
  const root = new THREE.Group();
  root.name = 'caxmaq';

  const steelMat = makeMat('Metal_Frame', 0x262c31, 0.34, 0.86);
  const barrelMat = makeMat('Metal_Barrel', 0x626b73, 0.24, 0.92);
  const detailMat = makeMat('SkinDetail_Slide', PALETTE.rust, 0.36, 0.65);
  const bodyMat = makeMat('SkinBody_GripPanel', PALETTE.saltWhite, 0.44, 0.12);
  const accentMat = makeMat('SkinAccent_MagBase', PALETTE.signalYellow, 0.36, 0.28);
  const sightDotMat = makeMat('Emissive_TritiumDot', 0x62f2df, 0.15, 0.0, {
    emissive: 0x3ef2dc,
    emissiveIntensity: 2.2,
  });

  const frame = addBeveledBox(root, 'Metal_LowerFrame', 0.042, 0.04, 0.245, 0, -0.012, -0.085, 0.0038, steelMat, 1, 3.4);
  applyNormalCreviceAO(frame.geometry, 0.66, 0.92, 1.0);
  for (let i = 0; i < 3; i++) {
    addBox(root, `Metal_UnderRailTooth${i}`, 0.032, 0.007, 0.014, 0, -0.035, -0.145 - i * 0.024, steelMat, 4.0, 0.72);
  }

  const gripCore = addBeveledProfile(
    root,
    'Metal_GripCore',
    [
      [0.026, -0.024],
      [-0.026, -0.024],
      [-0.004, -0.156],
      [0.052, -0.148],
    ],
    0.038,
    0.0045,
    steelMat,
    0,
    3.5,
    1,
    2,
  );
  applyVerticalCavityAO(gripCore.geometry, -0.156, -0.024, 0.72, 0.96);

  const gripInlay = addBeveledProfile(
    root,
    'SkinBody_GripInlay',
    [
      [0.02, -0.042],
      [-0.018, -0.042],
      [0.002, -0.136],
      [0.04, -0.13],
    ],
    0.044,
    0.0028,
    bodyMat,
    0,
    4.0,
    1,
    2,
  );
  applyNormalCreviceAO(gripInlay.geometry, 0.74, 0.96, 1.0);

  addBox(root, 'Metal_TriggerGuardBot', 0.02, 0.01, 0.068, 0, -0.052, -0.06, steelMat, 3.8, 0.68);
  addBox(root, 'Metal_TriggerGuardFront', 0.02, 0.026, 0.01, 0, -0.042, -0.092, steelMat, 3.8, 0.72);
  addBeveledProfile(
    root,
    'Metal_Trigger',
    [
      [-0.048, -0.024],
      [-0.056, -0.024],
      [-0.054, -0.046],
      [-0.044, -0.048],
    ],
    0.01,
    0.0014,
    steelMat,
    0,
    4.0,
    1,
    1,
    0.66,
  );

  const boltGroup = new THREE.Group();
  boltGroup.name = 'BoltGroup';
  boltGroup.position.set(0, 0.026, -0.09);
  const slide = addBeveledProfile(
    boltGroup,
    'SkinDetail_Slide',
    [
      [0.125, -0.02],
      [0.125, 0.02],
      [-0.128, 0.02],
      [-0.132, -0.02],
    ],
    0.046,
    0.0038,
    detailMat,
    0,
    3.2,
    2,
    2,
  );
  applyNormalCreviceAO(slide.geometry, 0.74, 0.94, 1.0);
  for (let i = 0; i < 5; i++) {
    addBox(boltGroup, `Metal_RearSerr${i}`, 0.049, 0.028, 0.004, 0, 0.0, 0.068 + i * 0.011, steelMat, 4.0, 0.56);
  }
  for (let i = 0; i < 4; i++) {
    addBox(boltGroup, `Metal_FrontSerr${i}`, 0.049, 0.028, 0.004, 0, 0.0, -0.078 - i * 0.011, steelMat, 4.0, 0.56);
  }
  addCylinderZ(boltGroup, 'Metal_BarrelTip', 0.01, 0.01, 0.032, 0, 0.003, -0.126, barrelMat, 14, false, 0.95);
  addBox(boltGroup, 'Metal_FrontSight', 0.008, 0.014, 0.012, 0, 0.026, -0.114, steelMat, 4.0, 0.92);
  addBox(boltGroup, 'Emissive_FrontDot', 0.0045, 0.0045, 0.004, 0, 0.028, -0.108, sightDotMat);
  addBox(boltGroup, 'Metal_RearSight', 0.03, 0.014, 0.012, 0, 0.026, 0.112, steelMat, 4.0, 0.92);
  addBox(boltGroup, 'Emissive_RearDotL', 0.0045, 0.0045, 0.004, -0.009, 0.028, 0.118, sightDotMat);
  addBox(boltGroup, 'Emissive_RearDotR', 0.0045, 0.0045, 0.004, 0.009, 0.028, 0.118, sightDotMat);
  root.add(boltGroup);

  const magGroup = new THREE.Group();
  magGroup.name = 'MagGroup';
  magGroup.position.set(0, -0.11, 0.015);
  addBox(magGroup, 'Metal_MagBody', 0.032, 0.11, 0.048, 0, 0, 0, steelMat, 3.6, 0.72);
  addBeveledBox(magGroup, 'SkinAccent_MagFloorplate', 0.036, 0.018, 0.054, 0, -0.056, 0, 0.0028, accentMat, 1, 3.8, 0.86);
  root.add(magGroup);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'MuzzlePoint';
  muzzlePoint.position.set(0, 0.026, -0.25);
  root.add(muzzlePoint);

  return root;
}

// ---------------------------------------------------------------------------
// 5. QARMAQ: Curved Tactical Kukri Machete
//    Forward-sweeping blade (~0.365 m) + contoured cord-wrapped handle (~0.135 m)
//    pointing forward/upward along weapon local -Z.
//    Lofted true wedge cross-section separating forged blade flats (SkinBody_*)
//    from bright razor honed cutting edge bevel (Metal_HonedEdge).
//    Zero blood markings, zero copyrighted brand marks.
// ---------------------------------------------------------------------------

function buildLoftedKukriBlade(stations) {
  const flatPos = [];
  const flatUv = [];
  const flatCol = [];
  const edgePos = [];
  const edgeUv = [];
  const edgeCol = [];

  const pushTri = (posArr, uvArr, colArr, a, b, c, aoA = 1, aoB = 1, aoC = 1) => {
    posArr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    uvArr.push(a[2] * -3.5, a[1] * 3.5, b[2] * -3.5, b[1] * 3.5, c[2] * -3.5, c[1] * 3.5);
    colArr.push(aoA, aoA, aoA, aoB, aoB, aoB, aoC, aoC, aoC);
  };

  for (let i = 0; i < stations.length - 1; i++) {
    const s0 = stations[i];
    const s1 = stations[i + 1];
    const ao0 = 0.8 + 0.2 * (i / (stations.length - 1));
    const ao1 = 0.8 + 0.2 * ((i + 1) / (stations.length - 1));

    const SR0 = [s0.tS * 0.5, s0.yS, s0.zS];
    const SL0 = [-s0.tS * 0.5, s0.yS, s0.zS];
    const RR0 = [s0.tR * 0.5, s0.yR, s0.zR];
    const RL0 = [-s0.tR * 0.5, s0.yR, s0.zR];

    const SR1 = [s1.tS * 0.5, s1.yS, s1.zS];
    const SL1 = [-s1.tS * 0.5, s1.yS, s1.zS];
    const RR1 = [s1.tR * 0.5, s1.yR, s1.zR];
    const RL1 = [-s1.tR * 0.5, s1.yR, s1.zR];

    // Forged blade flat right (+X) and left (-X) faces
    pushTri(flatPos, flatUv, flatCol, SR0, SR1, RR1, ao0 * 0.9, ao1 * 0.9, ao1);
    pushTri(flatPos, flatUv, flatCol, SR0, RR1, RR0, ao0 * 0.9, ao1, ao0);
    pushTri(flatPos, flatUv, flatCol, SL0, RL1, SL1, ao0 * 0.9, ao1, ao1 * 0.9);
    pushTri(flatPos, flatUv, flatCol, SL0, RL0, RL1, ao0 * 0.9, ao0, ao1);

    // Flat lower spine edge (-Y outward normal)
    pushTri(flatPos, flatUv, flatCol, SL0, SL1, SR1, 0.72, 0.76, 0.76);
    pushTri(flatPos, flatUv, flatCol, SL0, SR1, SR0, 0.72, 0.76, 0.72);

    // Honed cutting edge bevel ribbon (starts cleanly past bolster heel choil)
    if (s0.hasEdge && s1.hasEdge) {
      const ER0 = [s0.tE * 0.5, s0.yE, s0.zE];
      const EL0 = [-s0.tE * 0.5, s0.yE, s0.zE];
      const ER1 = [s1.tE * 0.5, s1.yE, s1.zE];
      const EL1 = [-s1.tE * 0.5, s1.yE, s1.zE];

      pushTri(edgePos, edgeUv, edgeCol, RR0, RR1, ER1, 0.95, 0.96, 1.0);
      pushTri(edgePos, edgeUv, edgeCol, RR0, ER1, ER0, 0.95, 1.0, 1.0);
      pushTri(edgePos, edgeUv, edgeCol, RL0, EL1, RL1, 0.95, 1.0, 0.96);
      pushTri(edgePos, edgeUv, edgeCol, RL0, EL0, EL1, 0.95, 1.0, 1.0);

      // Narrow razor edge micro-seam (+Y outward normal)
      pushTri(edgePos, edgeUv, edgeCol, EL0, ER1, EL1, 1.0, 1.0, 1.0);
      pushTri(edgePos, edgeUv, edgeCol, EL0, ER0, ER1, 1.0, 1.0, 1.0);
    } else {
      // Unsharpened choil top strip right in front of bolster
      pushTri(flatPos, flatUv, flatCol, RL0, RR1, RL1, 0.65, 0.65, 0.65);
      pushTri(flatPos, flatUv, flatCol, RL0, RR0, RR1, 0.65, 0.65, 0.65);
    }
  }

  // Close blade heel cap facing bolster (+Z)
  const f = stations[0];
  pushTri(
    flatPos,
    flatUv,
    flatCol,
    [-f.tS * 0.5, f.yS, f.zS],
    [f.tS * 0.5, f.yS, f.zS],
    [f.tR * 0.5, f.yR, f.zR],
    0.72,
    0.72,
    0.72,
  );
  pushTri(
    flatPos,
    flatUv,
    flatCol,
    [-f.tS * 0.5, f.yS, f.zS],
    [f.tR * 0.5, f.yR, f.zR],
    [-f.tR * 0.5, f.yR, f.zR],
    0.72,
    0.72,
    0.72,
  );

  const flatGeo = new THREE.BufferGeometry();
  flatGeo.setAttribute('position', new THREE.Float32BufferAttribute(flatPos, 3));
  flatGeo.setAttribute('uv', new THREE.Float32BufferAttribute(flatUv, 2));
  flatGeo.setAttribute('color', new THREE.Float32BufferAttribute(flatCol, 3));
  flatGeo.computeVertexNormals();

  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgePos, 3));
  edgeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(edgeUv, 2));
  edgeGeo.setAttribute('color', new THREE.Float32BufferAttribute(edgeCol, 3));
  edgeGeo.computeVertexNormals();

  return { flatGeo, edgeGeo };
}

function buildQarmaq() {
  const root = new THREE.Group();
  root.name = 'qarmaq';

  // Brushed dark forged steel flat (SkinBody_* so skins paint blade flats cleanly while edge stays bright steel!)
  const bladeFlatMat = makeMat('SkinBody_BladeFlat', 0x4f565d, 0.36, 0.62);
  // Distinct bright honed steel cutting edge bevel (strictly metallic, never painted by skins)
  const honedEdgeMat = makeMat('Metal_HonedEdge', 0xe2e8ee, 0.16, 0.94);
  const gunmetalMat = makeMat('Metal_Gunmetal', 0x282e34, 0.32, 0.88);
  const brassMat = makeMat('Brass_Bolster', 0xc99a46, 0.25, 0.92);
  const cordUnderMat = makeMat('Rubber_GripUnder', 0x1a1d1f, 0.92, 0.04);
  const cordWrapMat = makeMat('SkinDetail_CordWrap', 0x9b9178, 0.78, 0.08);
  const grooveMat = makeMat('Rubber_SpineGroove', 0x14171a, 0.96, 0.02);

  // 1. Lofted forward-curved Kukri blade (~0.365 m long, narrow neck -> broad belly -> needle tip)
  const stations = [
    { zS: -0.016, yS: -0.032, zR: -0.016, yR: -0.002, zE: -0.016, yE: -0.002, tS: 0.0092, tR: 0.0056, tE: 0.0008, hasEdge: false },
    { zS: -0.036, yS: -0.035, zR: -0.036, yR: -0.004, zE: -0.036, yE: 0.001, tS: 0.0092, tR: 0.0054, tE: 0.0008, hasEdge: true },
    { zS: -0.072, yS: -0.037, zR: -0.072, yR: -0.005, zE: -0.074, yE: 0.002, tS: 0.0090, tR: 0.0052, tE: 0.0007, hasEdge: true },
    { zS: -0.118, yS: -0.034, zR: -0.116, yR: 0.003, zE: -0.120, yE: 0.012, tS: 0.0088, tR: 0.0050, tE: 0.0007, hasEdge: true },
    { zS: -0.172, yS: -0.024, zR: -0.164, yR: 0.021, zE: -0.170, yE: 0.031, tS: 0.0084, tR: 0.0048, tE: 0.0006, hasEdge: true },
    { zS: -0.228, yS: 0.010, zR: -0.214, yR: 0.056, zE: -0.224, yE: 0.068, tS: 0.0078, tR: 0.0044, tE: 0.0006, hasEdge: true },
    { zS: -0.282, yS: 0.054, zR: -0.264, yR: 0.095, zE: -0.276, yE: 0.107, tS: 0.0068, tR: 0.0038, tE: 0.0006, hasEdge: true },
    { zS: -0.334, yS: 0.102, zR: -0.320, yR: 0.126, zE: -0.330, yE: 0.136, tS: 0.0050, tR: 0.0028, tE: 0.0005, hasEdge: true },
    { zS: -0.382, yS: 0.150, zR: -0.380, yR: 0.151, zE: -0.383, yE: 0.152, tS: 0.0008, tR: 0.0006, tE: 0.0004, hasEdge: true },
  ];
  const { flatGeo, edgeGeo } = buildLoftedKukriBlade(stations);
  addMesh(root, 'SkinBody_BladeFlat', flatGeo, bladeFlatMat);
  addMesh(root, 'Metal_HonedEdge', edgeGeo, honedEdgeMat);

  // Subtle stepped spine ridge + recessed fuller groove + 14 crisp jimping notches near neck spine
  const spineRidge = addBeveledProfile(
    root,
    'Metal_SpineRidge',
    [
      [-0.020, -0.029],
      [-0.120, -0.031],
      [-0.172, -0.021],
      [-0.220, 0.008],
      [-0.214, 0.014],
      [-0.168, -0.014],
      [-0.118, -0.024],
      [-0.020, -0.022],
    ],
    0.0108,
    0.001,
    gunmetalMat,
    0,
    4.0,
    1,
    1,
    0.84,
  );
  applyNormalCreviceAO(spineRidge.geometry, 0.72, 0.94, 1.0);

  // Narrow dark fuller groove hugging the inner spine bevel
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'L' : 'R';
    addBeveledProfile(
      root,
      `Rubber_SpineGroove${tag}`,
      [
        [-0.030, -0.021],
        [-0.118, -0.023],
        [-0.168, -0.013],
        [-0.210, 0.014],
        [-0.207, 0.017],
        [-0.166, -0.009],
        [-0.117, -0.019],
        [-0.030, -0.017],
      ],
      0.0022,
      0.0004,
      grooveMat,
      side * 0.0048,
      4.5,
      1,
      1,
      0.26,
    );
  }

  // 14 crisp jimping notches machined along neck spine
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const jz = -0.038 - t * 0.122;
    const jy = t < 0.65 ? -0.0355 + t * 0.002 : -0.034 + (t - 0.65) * 0.024;
    const notch = addBox(
      root,
      `Metal_SpineJimping${i}`,
      0.0114,
      0.0032,
      0.004,
      0,
      jy,
      jz,
      honedEdgeMat,
      4.5,
      0.78,
    );
    notch.rotation.x = t < 0.65 ? -0.04 : -0.22;
  }

  // 2. Angled brass/bronze bolster collar transitioning smoothly from blade heel to handle
  const bolster = addBeveledProfile(
    root,
    'Brass_Bolster',
    [
      [0.012, -0.038],
      [-0.020, -0.035],
      [-0.022, 0.006],
      [0.008, 0.004],
    ],
    0.024,
    0.0032,
    brassMat,
    0,
    3.6,
    2,
    2,
    0.96,
  );
  applyNormalCreviceAO(bolster.geometry, 0.72, 0.96, 1.0);
  addBeveledBox(root, 'Metal_BolsterLip', 0.026, 0.046, 0.008, 0, -0.015, -0.020, 0.0014, gunmetalMat, 1, 3.8, 0.85);
  addHexPinX(root, 'Brass_BolsterPin', 0.0032, 0.026, -0.016, -0.004, gunmetalMat, grooveMat);

  // 3. Contoured slightly flared tactical handle with woven paracord wrap bands (~0.132 m)
  const handleGroup = new THREE.Matrix4().compose(
    new THREE.Vector3(0, -0.036, 0.068),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0.32, 0, 0)),
    new THREE.Vector3(0.76, 1.0, 1.18),
  );
  const handleCoreGeo = new THREE.CapsuleGeometry(0.0185, 0.112, 6, 14);
  handleCoreGeo.rotateX(Math.PI / 2);
  handleCoreGeo.applyMatrix4(handleGroup);
  applyNormalCreviceAO(handleCoreGeo, 0.68, 0.94, 1.0);
  addMesh(root, 'Rubber_HandleCore', handleCoreGeo, cordUnderMat);

  // Criss-crossed woven paracord wrap bands along grip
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
    addMesh(root, `SkinDetail_CordBandA${i}`, bandA, cordWrapMat, 0, 0, 0, 0.88);

    const bandB = new THREE.TorusGeometry(0.0198 * swell, 0.0028, 4, 10);
    bandB.scale(0.82, 1.05, 1.0);
    bandB.rotateX(0.32 - 0.36);
    bandB.rotateY(-0.18);
    bandB.translate(0, py, pz);
    addMesh(root, `SkinDetail_CordBandB${i}`, bandB, cordWrapMat, 0, 0, 0, 0.82);
  }

  // Flared metallic butt-cap pommel + lanyard ring loop
  const buttGeo = new THREE.CylinderGeometry(0.019, 0.024, 0.022, 12);
  buttGeo.rotateX(Math.PI / 2 + 0.32);
  buttGeo.scale(0.84, 1.12, 1.0);
  addMesh(root, 'Metal_ButtCap', buttGeo, gunmetalMat, 0, -0.058, 0.132, 0.88);
  const lanyardGeo = new THREE.TorusGeometry(0.012, 0.0028, 6, 14);
  const lanyard = addMesh(root, 'Metal_LanyardRing', lanyardGeo, honedEdgeMat, 0, -0.068, 0.148, 0.94);
  lanyard.rotation.y = Math.PI / 2;

  // Rig contract nodes
  const magGroup = new THREE.Group();
  magGroup.name = 'MagGroup';
  const boltGroup = new THREE.Group();
  boltGroup.name = 'BoltGroup';
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'MuzzlePoint';
  muzzlePoint.position.set(0, 0.152, -0.383);
  root.add(magGroup, boltGroup, muzzlePoint);

  return root;
}

// ---------------------------------------------------------------------------
// 6. QUMBARA: Segmented octagonal tactical fragmentation grenade
// ---------------------------------------------------------------------------

function buildQumbara() {
  const root = new THREE.Group();
  root.name = 'qumbara';

  const bodyMat = makeMat('SkinBody_Shell', PALETTE.sea, 0.44, 0.3);
  const accentMat = makeMat('SkinAccent_Spoon', PALETTE.signalYellow, 0.36, 0.28);
  const detailMat = makeMat('SkinDetail_Bands', PALETTE.rust, 0.42, 0.56);
  const steelMat = makeMat('Metal_FuseSteel', 0x8f9ba6, 0.22, 0.92);

  const core = addCylinderY(root, 'SkinBody_Core', 0.044, 0.042, 0.115, 0, -0.01, -0.02, bodyMat, 8);
  applyNormalCreviceAO(core.geometry, 0.72, 0.94, 1.0);
  const topDome = addCylinderY(root, 'SkinBody_TopDome', 0.028, 0.044, 0.028, 0, 0.06, -0.02, bodyMat, 8);
  applyNormalCreviceAO(topDome.geometry, 0.76, 0.96, 1.0);
  const botDome = addCylinderY(root, 'SkinBody_BotDome', 0.042, 0.028, 0.026, 0, -0.08, -0.02, bodyMat, 8);
  applyNormalCreviceAO(botDome.geometry, 0.62, 0.9, 1.0);

  for (let i = 0; i < 3; i++) {
    const isCenter = i === 1;
    addCylinderY(
      root,
      isCenter ? 'SkinAccent_CenterBand' : `SkinDetail_GripBand${i}`,
      0.0485,
      0.0485,
      0.014,
      0,
      -0.04 + i * 0.032,
      -0.02,
      isCenter ? accentMat : detailMat,
      8,
      isCenter ? 0.94 : 0.72,
    );
  }

  addCylinderY(root, 'Metal_FuseNeck', 0.018, 0.024, 0.036, 0, 0.088, -0.02, steelMat, 14, 0.84);
  addBeveledBox(root, 'Metal_FuseHead', 0.046, 0.024, 0.034, 0, 0.11, -0.02, 0.0035, steelMat, 1, 3.8, 0.94);

  addBeveledProfile(
    root,
    'SkinAccent_SpoonArm',
    [
      [-0.016, 0.122],
      [0.034, 0.118],
      [0.052, 0.092],
      [0.048, 0.008],
      [0.038, -0.02],
      [0.028, -0.016],
      [0.036, 0.014],
      [0.04, 0.088],
      [0.028, 0.106],
      [-0.016, 0.11],
    ],
    0.024,
    0.0022,
    accentMat,
    0,
    4.0,
    1,
    2,
    0.92,
  );

  const boltGroup = new THREE.Group();
  boltGroup.name = 'BoltGroup';
  boltGroup.position.set(-0.028, 0.108, -0.02);
  addBox(boltGroup, 'Metal_SafetyPin', 0.022, 0.006, 0.006, 0.012, 0, 0, steelMat, 4.0, 0.9);
  const pullRing = addMesh(
    boltGroup,
    'Metal_PullRing',
    new THREE.TorusGeometry(0.022, 0.0038, 8, 16),
    steelMat,
    -0.012,
    -0.01,
    0,
    0.96,
  );
  pullRing.rotation.y = Math.PI / 2;
  root.add(boltGroup);

  const magGroup = new THREE.Group();
  magGroup.name = 'MagGroup';
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.name = 'MuzzlePoint';
  muzzlePoint.position.set(0, 0.06, -0.12);
  root.add(magGroup, muzzlePoint);

  return root;
}

// ---------------------------------------------------------------------------
// Role-aware geometry merging (preserves vertex color AO cleanly!)
// ---------------------------------------------------------------------------

const ROLE_PREFIXES = [
  'Emissive_Reticle',
  'Emissive_Tritium',
  'Emissive',
  'SkinBody',
  'SkinAccent',
  'SkinDetail',
  'Glass',
  'Rubber',
  'Brass',
  'Metal',
];

function getRolePrefix(meshName, matName) {
  for (const prefix of ROLE_PREFIXES) {
    if (meshName.startsWith(prefix)) {
      if (prefix === 'Emissive' && matName.startsWith('Emissive_Tritium')) {
        return 'Emissive_Tritium';
      }
      if (prefix === 'Emissive' && matName.startsWith('Emissive_Reticle')) {
        return 'Emissive_Reticle';
      }
      return prefix;
    }
  }
  for (const prefix of ROLE_PREFIXES) {
    if (matName.startsWith(prefix)) {
      return prefix;
    }
  }
  return 'Metal';
}

function getMaterialSignature(mat) {
  const color = mat.color ? mat.color.getHexString() : 'ffffff';
  const roughness = typeof mat.roughness === 'number' ? mat.roughness.toFixed(4) : '0.5000';
  const metalness = typeof mat.metalness === 'number' ? mat.metalness.toFixed(4) : '0.0000';
  const transparent = mat.transparent ? '1' : '0';
  const opacity = typeof mat.opacity === 'number' ? mat.opacity.toFixed(4) : '1.0000';
  const emissive = mat.emissive ? mat.emissive.getHexString() : '000000';
  const emissiveIntensity =
    typeof mat.emissiveIntensity === 'number' ? mat.emissiveIntensity.toFixed(4) : '0.0000';
  const side = typeof mat.side === 'number' ? String(mat.side) : String(THREE.FrontSide);
  return `${color}|r${roughness}|m${metalness}|t${transparent}|o${opacity}|e${emissive}|ei${emissiveIntensity}|s${side}`;
}

function normalizeGeometryForMerge(mesh) {
  const cloned = mesh.geometry.clone();
  const geo = cloned.index ? cloned.toNonIndexed() : cloned;
  if (geo !== cloned) {
    cloned.dispose();
  }

  mesh.updateMatrix();
  geo.applyMatrix4(mesh.matrix);

  // Preserve position, normal, uv, AND vertex color AO attribute.
  const keepAttrs = new Set(['position', 'normal', 'uv', 'color']);
  for (const attrName of Object.keys(geo.attributes)) {
    if (!keepAttrs.has(attrName)) {
      geo.deleteAttribute(attrName);
    }
  }

  if (!geo.attributes.position) {
    geo.dispose();
    throw new Error(`Mesh "${mesh.name}" is missing a position attribute.`);
  }

  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }

  if (!geo.attributes.uv) {
    const pos = geo.attributes.position;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = pos.getZ(i) * 3.2;
      uvs[i * 2 + 1] = pos.getY(i) * 3.2;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }

  return geo;
}

/**
 * Merges direct THREE.Mesh children inside a container grouped by
 * (rolePrefix, materialSignature) without crossing MagGroup/BoltGroup/MuzzlePoint boundaries.
 * Guarantees vertex colors are never dropped by filling (1, 1, 1) on non-AO siblings.
 */
function mergeContainerByRoleAndMaterial(container) {
  const directMeshes = container.children.filter(
    (child) => child instanceof THREE.Mesh && !Array.isArray(child.material),
  );
  if (directMeshes.length < 2) return;

  const groups = new Map();
  for (const mesh of directMeshes) {
    const mat = mesh.material;
    const rolePrefix = getRolePrefix(mesh.name || '', mat.name || '');
    const sig = getMaterialSignature(mat);
    const key = `${rolePrefix}::${sig}`;
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = { rolePrefix, meshes: [] };
      groups.set(key, bucket);
    }
    bucket.meshes.push(mesh);
  }

  const roleCounters = new Map();
  for (const bucket of groups.values()) {
    if (bucket.meshes.length < 2) continue;

    const first = bucket.meshes[0];
    const geos = bucket.meshes.map((mesh) => normalizeGeometryForMerge(mesh));

    // If any sibling in the merge bucket carries baked vertex Crevice AO colors,
    // ensure every sibling has a color attribute (filled with 1,1,1) so mergeGeometries
    // preserves vertex colors cleanly.
    const anyColor = geos.some((g) => Boolean(g.attributes.color));
    if (anyColor) {
      for (const g of geos) {
        if (!g.attributes.color) {
          ensureColorAttribute(g, 1.0);
        }
      }
    }

    const mergedGeo = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();

    if (!mergedGeo) {
      throw new Error(
        `mergeGeometries failed in container "${container.name}" for role "${bucket.rolePrefix}".`,
      );
    }

    const idx = roleCounters.get(bucket.rolePrefix) ?? 0;
    roleCounters.set(bucket.rolePrefix, idx + 1);

    const mergedMesh = new THREE.Mesh(mergedGeo, first.material);
    mergedMesh.name = `${bucket.rolePrefix}_Merged_${idx}`;
    mergedMesh.userData.skinRole =
      typeof first.userData.skinRole === 'string' ? first.userData.skinRole : bucket.rolePrefix;

    for (const mesh of bucket.meshes) {
      container.remove(mesh);
      mesh.geometry.dispose();
    }
    container.add(mergedMesh);
  }
}

function countMeshes(root) {
  let count = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) count += 1;
  });
  return count;
}

const BUILDERS = [
  ['qargi', buildQargi],
  ['leylek', buildLeylek],
  ['burulgan', buildBurulgan],
  ['caxmaq', buildCaxmaq],
  ['qarmaq', buildQarmaq],
  ['qumbara', buildQumbara],
];

async function exportAll() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const exporter = new GLTFExporter();
  let totalBytes = 0;

  console.log(`Exporting binary GLB weapon models to ${OUT_DIR}:`);
  for (const [id, builder] of BUILDERS) {
    const model = builder();
    const beforeMeshes = countMeshes(model);

    mergeContainerByRoleAndMaterial(model);
    const magGroup = model.getObjectByName('MagGroup');
    if (magGroup) mergeContainerByRoleAndMaterial(magGroup);
    const boltGroup = model.getObjectByName('BoltGroup');
    if (boltGroup) mergeContainerByRoleAndMaterial(boltGroup);
    const stockGroup = model.getObjectByName('StockGroup');
    if (stockGroup) mergeContainerByRoleAndMaterial(stockGroup);

    const afterMeshes = countMeshes(model);
    const hasMag = Boolean(model.getObjectByName('MagGroup'));
    const hasBolt = Boolean(model.getObjectByName('BoltGroup'));
    const hasMuzzle = Boolean(model.getObjectByName('MuzzlePoint'));
    const laserNode = model.getObjectByName('LaserPoint');
    if (!hasMag || !hasBolt || !hasMuzzle) {
      throw new Error(
        `Missing required node(s) in ${id}: MagGroup=${hasMag}, BoltGroup=${hasBolt}, MuzzlePoint=${hasMuzzle}`,
      );
    }
    if (id === 'qargi' && !laserNode) {
      throw new Error('Missing required LaserPoint node in qargi');
    }
    if (id === 'burulgan' && !stockGroup) {
      throw new Error('Missing required StockGroup node in burulgan');
    }

    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const glb = await exporter.parseAsync(model, { binary: true });
    const buffer = Buffer.from(glb);
    const magic = buffer.subarray(0, 4).toString('ascii');
    if (magic !== 'glTF') {
      throw new Error(`Invalid GLB magic header for ${id}.glb: got "${magic}"`);
    }
    const version = buffer.readUInt32LE(4);
    if (version !== 2) {
      throw new Error(`Invalid GLB version for ${id}.glb: expected 2, got ${version}`);
    }
    const outPath = path.join(OUT_DIR, `${id}.glb`);
    fs.writeFileSync(outPath, buffer);
    totalBytes += buffer.length;
    console.log(
      `  ${id}.glb${' '.repeat(12 - id.length)}${(buffer.length / 1024).toFixed(1).padStart(7)} KB  meshes ${String(beforeMeshes).padStart(3)}->${String(afterMeshes).padStart(2)}  size=(${size.x.toFixed(2)}, ${size.y.toFixed(2)}, ${size.z.toFixed(2)})  ctr=(${center.x.toFixed(2)}, ${center.y.toFixed(2)}, ${center.z.toFixed(2)})  v${version} ${magic}`,
    );
  }
  console.log(`Total GLB size: ${(totalBytes / 1024).toFixed(1)} KB (${(totalBytes / (1024 * 1024)).toFixed(3)} MB)`);
}

exportAll().catch((err) => {
  console.error('GLB export failed:', err);
  process.exit(1);
});
