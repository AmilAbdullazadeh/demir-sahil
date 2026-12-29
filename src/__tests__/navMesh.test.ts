import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NavMeshManager } from '../ai/NavMeshManager';
import { DUZ_ZAVODU_MAP } from '../config/map';

describe('Recast NavMesh generation on DUZ ZAVODU', () => {
  it('generates a connected navmesh spanning ground lanes, mezzanine, and both sniper perches', async () => {
    const nav = await NavMeshManager.create(DUZ_ZAVODU_MAP.blocks);
    expect(nav.isReady()).toBe(true);

    // Alpha spawn -> South warehouse corridor
    const southPath = nav.findPath(
      new THREE.Vector3(-30, 0, 0),
      new THREE.Vector3(0, 0, 18.5),
    );
    expect(southPath.length).toBeGreaterThan(1);

    // Alpha spawn -> Center upper mezzanine (via West ramp)
    const westMezzPath = nav.findPath(
      new THREE.Vector3(-28, 0, 0),
      new THREE.Vector3(0, 3.4, -3.8),
    );
    expect(westMezzPath.length).toBeGreaterThan(1);
    expect(Math.max(...westMezzPath.map((p) => p.y))).toBeGreaterThan(2.5);

    // Bravo flank -> Center upper mezzanine (via East ramp)
    const eastMezzPath = nav.findPath(
      new THREE.Vector3(22, 0, 0),
      new THREE.Vector3(0, 3.4, 3.8),
    );
    expect(eastMezzPath.length).toBeGreaterThan(1);
    expect(Math.max(...eastMezzPath.map((p) => p.y))).toBeGreaterThan(2.5);

    // Alpha spawn flank -> West North sniper perch (via rear ramp)
    const westPerchRear = nav.findPath(
      new THREE.Vector3(-30.5, 0, -5.0),
      new THREE.Vector3(-29, 3.0, -18.5),
    );
    expect(westPerchRear.length).toBeGreaterThan(1);
    expect(Math.max(...westPerchRear.map((p) => p.y))).toBeGreaterThan(2.2);

    // Bravo spawn flank -> East North sniper perch (via rear ramp)
    const eastPerchRear = nav.findPath(
      new THREE.Vector3(30.5, 0, -5.0),
      new THREE.Vector3(29, 3.0, -18.5),
    );
    expect(eastPerchRear.length).toBeGreaterThan(1);
    expect(Math.max(...eastPerchRear.map((p) => p.y))).toBeGreaterThan(2.2);

    nav.dispose();
  });
});
