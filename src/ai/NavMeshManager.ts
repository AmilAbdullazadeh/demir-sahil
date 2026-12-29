import * as THREE from 'three';
import { init, NavMeshQuery, type NavMesh } from 'recast-navigation';
import { generateSoloNavMesh } from 'recast-navigation/generators';
import type { MapBlock, Vec3Tuple } from '../config/map';
import { BOT_CONFIG } from '../config/match';

let recastInitPromise: Promise<void> | null = null;

function ensureRecastInit(): Promise<void> {
  if (!recastInitPromise) {
    recastInitPromise = init();
  }
  return recastInitPromise;
}

/**
 * Generates and queries a Recast navigation mesh from DUZ ZAVODU MapBlocks.
 * Supports multi-floor pathfinding across ground lanes, sniper perch ramps,
 * and the two-floor conveyor hall mezzanine.
 */
export class NavMeshManager {
  private readonly navMesh: NavMesh | null;
  private readonly query: NavMeshQuery | null;
  private readonly ready: boolean;

  private constructor(navMesh: NavMesh | null) {
    this.navMesh = navMesh;
    this.query = navMesh ? new NavMeshQuery(navMesh, { maxNodes: 2048 }) : null;
    this.ready = Boolean(navMesh && this.query);
  }

  public static async create(blocks: readonly MapBlock[]): Promise<NavMeshManager> {
    await ensureRecastInit();

    const { positions, indices } = buildNavGeometryFromBlocks(blocks);
    const cs = 0.25;
    const ch = 0.15;

    const result = generateSoloNavMesh(positions, indices, {
      cs,
      ch,
      walkableSlopeAngle: 45,
      walkableHeight: Math.ceil(BOT_CONFIG.height / ch),
      walkableClimb: Math.floor(0.45 / ch),
      walkableRadius: Math.ceil(BOT_CONFIG.radius / cs),
      maxEdgeLen: 12,
      maxSimplificationError: 1.1,
      minRegionArea: 4,
      mergeRegionArea: 16,
      maxVertsPerPoly: 6,
      detailSampleDist: 4,
      detailSampleMaxError: 0.5,
    });

    if (!result.success) {
      console.error('Failed to generate NavMesh:', result.error);
      return new NavMeshManager(null);
    }

    return new NavMeshManager(result.navMesh);
  }

  public isReady(): boolean {
    return this.ready;
  }

  public findNearestPoint(point: Vec3Tuple | THREE.Vector3): THREE.Vector3 | null {
    if (!this.query) return null;
    const target = Array.isArray(point)
      ? { x: point[0], y: point[1], z: point[2] }
      : { x: (point as THREE.Vector3).x, y: (point as THREE.Vector3).y, z: (point as THREE.Vector3).z };
    const res = this.query.findClosestPoint(target, { halfExtents: { x: 2.5, y: 2.5, z: 2.5 } });
    if (!res.success) return null;
    return new THREE.Vector3(res.point.x, res.point.y, res.point.z);
  }

  public findPath(
    from: THREE.Vector3,
    to: THREE.Vector3,
  ): THREE.Vector3[] {
    if (!this.query) return [];
    const res = this.query.computePath(
      { x: from.x, y: from.y, z: from.z },
      { x: to.x, y: to.y, z: to.z },
      { halfExtents: { x: 2.5, y: 2.5, z: 2.5 }, maxPathPolys: 256, maxStraightPathPoints: 64 },
    );
    if (!res.success || res.path.length === 0) {
      return [];
    }
    return res.path.map((p) => new THREE.Vector3(p.x, p.y, p.z));
  }

  public findRandomPointAround(center: THREE.Vector3, radius: number): THREE.Vector3 | null {
    if (!this.query) return null;
    const res = this.query.findRandomPointAroundCircle(
      { x: center.x, y: center.y, z: center.z },
      radius,
      { halfExtents: { x: 2.5, y: 2.5, z: 2.5 } },
    );
    if (!res.success) return null;
    return new THREE.Vector3(res.randomPoint.x, res.randomPoint.y, res.randomPoint.z);
  }

  public dispose(): void {
    this.query?.destroy();
    this.navMesh?.destroy();
  }
}

function buildNavGeometryFromBlocks(blocks: readonly MapBlock[]): {
  positions: Float32Array;
  indices: Uint32Array;
} {
  const posList: number[] = [];
  const idxList: number[] = [];

  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const tmpV = new THREE.Vector3();

  for (const block of blocks) {
    // Skip purely decorative ultra-thin trim stripes.
    if (!block.walkable && (block.size[0] < 0.1 || block.size[1] < 0.1 || block.size[2] < 0.1)) {
      continue;
    }

    const box = new THREE.BoxGeometry(block.size[0], block.size[1], block.size[2]);
    pos.set(block.pos[0], block.pos[1], block.pos[2]);
    if (block.rot) {
      euler.set(block.rot[0], block.rot[1], block.rot[2], 'XYZ');
    } else {
      euler.set(0, 0, 0);
    }
    quat.setFromEuler(euler);
    matrix.compose(pos, quat, scale);

    const posAttr = box.getAttribute('position');
    const indexAttr = box.getIndex();
    const baseVertex = posList.length / 3;

    for (let i = 0; i < posAttr.count; i++) {
      tmpV.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      posList.push(tmpV.x, tmpV.y, tmpV.z);
    }

    if (indexAttr) {
      for (let i = 0; i < indexAttr.count; i++) {
        idxList.push(baseVertex + indexAttr.getX(i));
      }
    } else {
      for (let i = 0; i < posAttr.count; i++) {
        idxList.push(baseVertex + i);
      }
    }

    box.dispose();
  }

  return {
    positions: new Float32Array(posList),
    indices: new Uint32Array(idxList),
  };
}
