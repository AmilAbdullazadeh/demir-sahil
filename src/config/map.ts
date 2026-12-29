import type { SurfaceType } from './palette';

export type Vec3Tuple = readonly [number, number, number];
export type LaneId = 'north' | 'center' | 'south';
export type TeamId = 'alpha' | 'bravo';

export interface MapBlock {
  id: string;
  pos: Vec3Tuple;
  size: Vec3Tuple;
  rot?: Vec3Tuple;
  surface: SurfaceType;
  materialKey: string;
  penetrable?: boolean;
  walkable?: boolean;
  castShadow?: boolean;
  tag?: string;
}

export interface SpawnZone {
  id: string;
  team: TeamId;
  points: readonly Vec3Tuple[];
  lookAt: Vec3Tuple;
}

export interface LaneConnector {
  id: string;
  from: LaneId;
  to: LaneId;
  center: Vec3Tuple;
  width: number;
}

export interface SniperPerchAccess {
  perchId: string;
  eyePoint: Vec3Tuple;
  entrances: readonly { id: string; position: Vec3Tuple }[];
}

export interface TargetSpec {
  id: string;
  label: string;
  position: Vec3Tuple;
  facingYaw: number;
  patrolAxis?: 'x' | 'z';
  patrolRange?: number;
  patrolSpeed?: number;
  zone: LaneId;
}

export interface CoverPoint {
  id: string;
  position: Vec3Tuple;
  zone: LaneId;
}

export interface MapDefinition {
  name: string;
  width: number;
  depth: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  blocks: readonly MapBlock[];
  spawns: readonly SpawnZone[];
  connectors: readonly LaneConnector[];
  sniperPerches: readonly SniperPerchAccess[];
  coverPoints: readonly CoverPoint[];
  botWaypoints: readonly Vec3Tuple[];
  targets: readonly TargetSpec[];
}

/**
 * Helper to create a ramp whose top surface cleanly connects (x1, y1, z1) to (x2, y2, z2)
 * along either the X or Z axis.
 */
function createRampBlockX(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  z: number,
  widthZ: number,
  thickness: number,
  surface: SurfaceType,
  materialKey: string,
): MapBlock {
  // Always orient endpoints along +X so the slope angle stays inside (-PI/2, PI/2)
  // and the box's local +Y normal points upward.
  if (x2 < x1) {
    [x1, x2] = [x2, x1];
    [y1, y2] = [y2, y1];
  }
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  const angleZ = Math.atan2(dy, dx);
  const midX = (x1 + x2) / 2;
  const midY = (y1 + y2) / 2;
  // Offset along negative local +Y normal so the top plane hits both endpoints.
  const cx = midX + Math.sin(angleZ) * (thickness / 2);
  const cy = midY - Math.cos(angleZ) * (thickness / 2);
  return {
    id,
    pos: [cx, cy, z],
    size: [length, thickness, widthZ],
    rot: [0, 0, angleZ],
    surface,
    materialKey,
    walkable: true,
    castShadow: true,
    tag: 'ramp',
  };
}

function createRampBlockZ(
  id: string,
  z1: number,
  y1: number,
  z2: number,
  y2: number,
  x: number,
  widthX: number,
  thickness: number,
  surface: SurfaceType,
  materialKey: string,
): MapBlock {
  // Always orient endpoints along +Z so the slope angle stays inside (-PI/2, PI/2)
  // and the box's local +Y normal points upward.
  if (z2 < z1) {
    [z1, z2] = [z2, z1];
    [y1, y2] = [y2, y1];
  }
  const dz = z2 - z1;
  const dy = y2 - y1;
  const length = Math.hypot(dz, dy);
  // Negative X rotation tilts +Z upward toward +Y.
  const angleX = -Math.atan2(dy, dz);
  const midZ = (z1 + z2) / 2;
  const midY = (y1 + y2) / 2;
  const cy = midY - Math.cos(angleX) * (thickness / 2);
  const cz = midZ - Math.sin(angleX) * (thickness / 2);
  return {
    id,
    pos: [x, cy, cz],
    size: [widthX, thickness, length],
    rot: [angleX, 0, 0],
    surface,
    materialKey,
    walkable: true,
    castShadow: true,
    tag: 'ramp',
  };
}

const BLOCKS: MapBlock[] = [
  // ── Ground slabs (70 x 50 m: X in [-35, 35], Z in [-25, 25]) ──────────────
  {
    id: 'floor-north-salt',
    pos: [0, -0.25, -17.5],
    size: [70, 0.5, 15],
    surface: 'salt',
    materialKey: 'saltFloor',
    walkable: true,
    castShadow: false,
    tag: 'floor',
  },
  {
    id: 'floor-center-concrete',
    pos: [0, -0.25, 0],
    size: [70, 0.5, 20],
    surface: 'concrete',
    materialKey: 'concreteFloor',
    walkable: true,
    castShadow: false,
    tag: 'floor',
  },
  {
    id: 'floor-south-warehouse',
    pos: [0, -0.25, 17.5],
    size: [70, 0.5, 15],
    surface: 'concrete',
    materialKey: 'concreteDarkFloor',
    walkable: true,
    castShadow: false,
    tag: 'floor',
  },

  // ── Perimeter walls (7 m tall) ───────────────────────────────────────────
  {
    id: 'wall-perimeter-north',
    pos: [0, 3.5, -25.5],
    size: [72, 7, 1],
    surface: 'concrete',
    materialKey: 'perimeterWall',
    castShadow: true,
  },
  {
    id: 'wall-perimeter-south',
    pos: [0, 3.5, 25.5],
    size: [72, 7, 1],
    surface: 'concrete',
    materialKey: 'perimeterWall',
    castShadow: true,
  },
  {
    id: 'wall-perimeter-west',
    pos: [-35.5, 3.5, 0],
    size: [1, 7, 50],
    surface: 'concrete',
    materialKey: 'perimeterWall',
    castShadow: true,
  },
  {
    id: 'wall-perimeter-east',
    pos: [35.5, 3.5, 0],
    size: [1, 7, 50],
    surface: 'concrete',
    materialKey: 'perimeterWall',
    castShadow: true,
  },

  // ── Team spawn sightline bulkheads (guarantees spawns cannot see each other)
  {
    id: 'spawn-bulkhead-west',
    pos: [-24, 2.5, 0],
    size: [1.2, 5.0, 14.0],
    surface: 'concrete',
    materialKey: 'concreteWall',
    castShadow: true,
    tag: 'spawn-blocker',
  },
  {
    id: 'spawn-bulkhead-west-stripe',
    pos: [-23.38, 1.35, 0],
    size: [0.08, 0.35, 13.6],
    surface: 'metal',
    materialKey: 'sea',
    castShadow: false,
  },
  {
    id: 'spawn-bulkhead-east',
    pos: [24, 2.5, 0],
    size: [1.2, 5.0, 14.0],
    surface: 'concrete',
    materialKey: 'concreteWall',
    castShadow: true,
    tag: 'spawn-blocker',
  },
  {
    id: 'spawn-bulkhead-east-stripe',
    pos: [23.38, 1.35, 0],
    size: [0.08, 0.35, 13.6],
    surface: 'metal',
    materialKey: 'rust',
    castShadow: false,
  },

  // ── North <-> Center divider wall (Z = -10) with 3 main + 2 flank portals
  {
    id: 'div-nc-1',
    pos: [-23.5, 2.1, -10],
    size: [7, 4.2, 0.8],
    surface: 'concrete',
    materialKey: 'concreteWall',
    castShadow: true,
  },
  {
    id: 'div-nc-2',
    pos: [-9, 2.1, -10],
    size: [12, 4.2, 0.8],
    surface: 'concrete',
    materialKey: 'concreteWall',
    castShadow: true,
  },
  {
    id: 'div-nc-3',
    pos: [9, 2.1, -10],
    size: [12, 4.2, 0.8],
    surface: 'concrete',
    materialKey: 'concreteWall',
    castShadow: true,
  },
  {
    id: 'div-nc-4',
    pos: [23.5, 2.1, -10],
    size: [7, 4.2, 0.8],
    surface: 'concrete',
    materialKey: 'concreteWall',
    castShadow: true,
  },
  // Portal lintel accents for landmark readability
  {
    id: 'portal-nc-center-lintel',
    pos: [0, 4.0, -10],
    size: [6.4, 0.45, 1.0],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: true,
  },

  // ── Center <-> South divider wall (Z = +10) with 3 main portals ──────────
  {
    id: 'div-cs-1',
    pos: [-27.5, 2.1, 10],
    size: [15, 4.2, 0.8],
    surface: 'concrete',
    materialKey: 'concreteWall',
    castShadow: true,
  },
  {
    id: 'div-cs-2',
    pos: [-8.75, 2.1, 10],
    size: [12.5, 4.2, 0.8],
    surface: 'concrete',
    materialKey: 'concreteWall',
    castShadow: true,
  },
  {
    id: 'div-cs-3',
    pos: [8.75, 2.1, 10],
    size: [12.5, 4.2, 0.8],
    surface: 'concrete',
    materialKey: 'concreteWall',
    castShadow: true,
  },
  {
    id: 'div-cs-4',
    pos: [27.5, 2.1, 10],
    size: [15, 4.2, 0.8],
    surface: 'concrete',
    materialKey: 'concreteWall',
    castShadow: true,
  },
  {
    id: 'portal-cs-center-lintel',
    pos: [0, 4.0, 10],
    size: [5.4, 0.45, 1.0],
    surface: 'metal',
    materialKey: 'rust',
    castShadow: true,
  },

  // ── NORTH LANE: Open Salt Yard & Dual Sniper Perches (58 m sightline) ────
  // West sniper perch: top Y = 3.0, X in [-33, -25], Z in [-22, -15]
  {
    id: 'perch-west-deck',
    pos: [-29, 1.5, -18.5],
    size: [8, 3.0, 7.0],
    surface: 'metal',
    materialKey: 'sea',
    walkable: true,
    castShadow: true,
    tag: 'sniper-perch',
  },
  {
    id: 'perch-west-parapet',
    pos: [-25.3, 3.45, -19.8],
    size: [0.6, 0.9, 4.4],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: true,
  },
  // West perch entrance 1: rear ramp from spawn flank
  createRampBlockZ(
    'perch-west-ramp-rear',
    -8.5,
    0,
    -15.0,
    3.0,
    -30.5,
    3.2,
    0.4,
    'metal',
    'steelDark',
  ),
  // West perch entrance 2: inner ramp from North yard
  createRampBlockX(
    'perch-west-ramp-inner',
    -18.5,
    0,
    -25.0,
    3.0,
    -16.2,
    2.4,
    0.4,
    'metal',
    'steelDark',
  ),

  // East sniper perch: top Y = 3.0, X in [25, 33], Z in [-22, -15]
  {
    id: 'perch-east-deck',
    pos: [29, 1.5, -18.5],
    size: [8, 3.0, 7.0],
    surface: 'metal',
    materialKey: 'rust',
    walkable: true,
    castShadow: true,
    tag: 'sniper-perch',
  },
  {
    id: 'perch-east-parapet',
    pos: [25.3, 3.45, -19.8],
    size: [0.6, 0.9, 4.4],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: true,
  },
  // East perch entrance 1: rear ramp from spawn flank
  createRampBlockZ(
    'perch-east-ramp-rear',
    -8.5,
    0,
    -15.0,
    3.0,
    30.5,
    3.2,
    0.4,
    'metal',
    'steelDark',
  ),
  // East perch entrance 2: inner ramp from North yard
  createRampBlockX(
    'perch-east-ramp-inner',
    18.5,
    0,
    25.0,
    3.0,
    -16.2,
    2.4,
    0.4,
    'metal',
    'steelDark',
  ),

  // Low salt mounds & rust cover (kept <= 1.6 m so sniper perch sightline stays wide open)
  {
    id: 'north-salt-mound-1',
    pos: [-11.5, 0.65, -16.0],
    size: [4.2, 1.3, 2.8],
    surface: 'salt',
    materialKey: 'saltMound',
    castShadow: true,
  },
  {
    id: 'north-salt-mound-2',
    pos: [12.5, 0.7, -15.5],
    size: [4.5, 1.4, 2.6],
    surface: 'salt',
    materialKey: 'saltMound',
    castShadow: true,
  },
  {
    id: 'north-salt-mound-3',
    pos: [-3.5, 0.55, -23.2],
    size: [5.5, 1.1, 2.4],
    surface: 'salt',
    materialKey: 'saltMound',
    castShadow: true,
  },
  {
    id: 'north-rust-barrier-1',
    pos: [-8.0, 0.65, -12.5],
    size: [3.4, 1.3, 0.6],
    surface: 'metal',
    materialKey: 'rust',
    castShadow: true,
  },
  {
    id: 'north-rust-barrier-2',
    pos: [9.0, 0.65, -12.5],
    size: [3.4, 1.3, 0.6],
    surface: 'metal',
    materialKey: 'rust',
    castShadow: true,
  },

  // Thin penetrable screens in North yard (Leylek wallbang test targets)
  {
    id: 'north-thin-screen-1',
    pos: [0, 1.5, -14.5],
    size: [0.16, 3.0, 3.6],
    surface: 'metal',
    materialKey: 'penetrableMetal',
    penetrable: true,
    castShadow: true,
    tag: 'penetrable',
  },
  {
    id: 'north-thin-screen-1-top',
    pos: [0, 3.06, -14.5],
    size: [0.22, 0.14, 3.7],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: false,
  },
  {
    id: 'north-thin-screen-2',
    pos: [-10, 1.4, -21.5],
    size: [3.2, 2.8, 0.16],
    surface: 'wood',
    materialKey: 'penetrableWood',
    penetrable: true,
    castShadow: true,
    tag: 'penetrable',
  },

  // ── CENTER LANE: Two-Floor Conveyor Hall ─────────────────────────────────
  // Ground-floor conveyor belt structure
  {
    id: 'conveyor-base',
    pos: [0, 0.5, 0],
    size: [20, 1.0, 2.4],
    surface: 'metal',
    materialKey: 'sea',
    castShadow: true,
  },
  {
    id: 'conveyor-belt-top',
    pos: [0, 1.05, 0],
    size: [19.6, 0.1, 1.8],
    surface: 'metal',
    materialKey: 'steelDark',
    walkable: true,
    castShadow: false,
  },
  {
    id: 'conveyor-rail-north',
    pos: [0, 1.12, -1.15],
    size: [20, 0.24, 0.14],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: false,
  },
  {
    id: 'conveyor-rail-south',
    pos: [0, 1.12, 1.15],
    size: [20, 0.24, 0.14],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: false,
  },

  // Upper floor mezzanine decks (top Y = 3.4, central skylight well open)
  {
    id: 'mezz-deck-north',
    pos: [0, 3.225, -3.8],
    size: [28, 0.35, 3.6],
    surface: 'metal',
    materialKey: 'steelDark',
    walkable: true,
    castShadow: true,
  },
  {
    id: 'mezz-deck-south',
    pos: [0, 3.225, 3.8],
    size: [28, 0.35, 3.6],
    surface: 'metal',
    materialKey: 'steelDark',
    walkable: true,
    castShadow: true,
  },
  {
    id: 'mezz-bridge-west',
    pos: [-12.25, 3.225, 0],
    size: [3.5, 0.35, 4.0],
    surface: 'metal',
    materialKey: 'steelDark',
    walkable: true,
    castShadow: true,
  },
  {
    id: 'mezz-bridge-east',
    pos: [12.25, 3.225, 0],
    size: [3.5, 0.35, 4.0],
    surface: 'metal',
    materialKey: 'steelDark',
    walkable: true,
    castShadow: true,
  },
  // Mezzanine safety rails (low waist-high segments with drop gaps)
  {
    id: 'mezz-rail-n1',
    pos: [-8.5, 3.85, -2.08],
    size: [7.0, 0.9, 0.16],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: true,
  },
  {
    id: 'mezz-rail-n2',
    pos: [8.5, 3.85, -2.08],
    size: [7.0, 0.9, 0.16],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: true,
  },
  {
    id: 'mezz-rail-s1',
    pos: [-8.5, 3.85, 2.08],
    size: [7.0, 0.9, 0.16],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: true,
  },
  {
    id: 'mezz-rail-s2',
    pos: [8.5, 3.85, 2.08],
    size: [7.0, 0.9, 0.16],
    surface: 'metal',
    materialKey: 'signalYellow',
    castShadow: true,
  },
  // Mezzanine support pillars
  { id: 'mezz-pillar-nw', pos: [-11.5, 1.525, -5.2], size: [0.65, 3.05, 0.65], surface: 'metal', materialKey: 'rust', castShadow: true },
  { id: 'mezz-pillar-nc', pos: [-3.5, 1.525, -5.2], size: [0.65, 3.05, 0.65], surface: 'metal', materialKey: 'rust', castShadow: true },
  { id: 'mezz-pillar-ne', pos: [11.5, 1.525, -5.2], size: [0.65, 3.05, 0.65], surface: 'metal', materialKey: 'rust', castShadow: true },
  { id: 'mezz-pillar-sw', pos: [-11.5, 1.525, 5.2], size: [0.65, 3.05, 0.65], surface: 'metal', materialKey: 'rust', castShadow: true },
  { id: 'mezz-pillar-sc', pos: [3.5, 1.525, 5.2], size: [0.65, 3.05, 0.65], surface: 'metal', materialKey: 'rust', castShadow: true },
  { id: 'mezz-pillar-se', pos: [11.5, 1.525, 5.2], size: [0.65, 3.05, 0.65], surface: 'metal', materialKey: 'rust', castShadow: true },

  // Ramps up to mezzanine from both sides (angle ~24.1 deg)
  createRampBlockX(
    'mezz-ramp-west',
    -21.6,
    0,
    -14.0,
    3.4,
    0,
    3.4,
    0.35,
    'metal',
    'steelDark',
  ),
  createRampBlockX(
    'mezz-ramp-east',
    21.6,
    0,
    14.0,
    3.4,
    0,
    3.4,
    0.35,
    'metal',
    'steelDark',
  ),

  // Ground-floor crates in Center Hall
  { id: 'center-crate-1', pos: [-6.5, 0.6, -7.2], size: [1.5, 1.2, 1.5], surface: 'wood', materialKey: 'wood', castShadow: true },
  { id: 'center-crate-2', pos: [6.8, 0.6, -7.6], size: [1.4, 1.2, 1.4], surface: 'wood', materialKey: 'wood', castShadow: true },
  { id: 'center-crate-3', pos: [-8.0, 0.6, 7.2], size: [1.6, 1.2, 1.2], surface: 'wood', materialKey: 'wood', castShadow: true },
  { id: 'center-crate-4', pos: [2.2, 0.6, 7.0], size: [1.3, 1.2, 1.3], surface: 'wood', materialKey: 'wood', castShadow: true },

  // Overhead skylight beams (high visual framing, zero play interference)
  { id: 'roof-beam-1', pos: [-16, 7.2, 0], size: [0.8, 0.6, 20], surface: 'metal', materialKey: 'rust', castShadow: true },
  { id: 'roof-beam-2', pos: [0, 7.2, 0], size: [0.8, 0.6, 20], surface: 'metal', materialKey: 'rust', castShadow: true },
  { id: 'roof-beam-3', pos: [16, 7.2, 0], size: [0.8, 0.6, 20], surface: 'metal', materialKey: 'rust', castShadow: true },

  // ── SOUTH LANE: Narrow Warehouse CQB Corridors ───────────────────────────
  // Parallel shelving walls creating tight 3.5-4.2 m lanes
  { id: 'south-shelf-w1', pos: [-24, 1.7, 16.5], size: [8.0, 3.4, 1.4], surface: 'metal', materialKey: 'rust', castShadow: true },
  { id: 'south-shelf-w2', pos: [-15.5, 1.7, 20.5], size: [1.4, 3.4, 6.0], surface: 'metal', materialKey: 'sea', castShadow: true },
  { id: 'south-shelf-c1', pos: [-6.5, 1.7, 15.8], size: [8.5, 3.4, 1.4], surface: 'metal', materialKey: 'steelDark', castShadow: true },
  { id: 'south-shelf-c2', pos: [6.5, 1.7, 15.8], size: [8.5, 3.4, 1.4], surface: 'metal', materialKey: 'steelDark', castShadow: true },
  { id: 'south-shelf-c3', pos: [-6.5, 1.7, 21.2], size: [7.5, 3.4, 1.4], surface: 'metal', materialKey: 'rust', castShadow: true },
  { id: 'south-shelf-c4', pos: [6.5, 1.7, 21.2], size: [7.5, 3.4, 1.4], surface: 'metal', materialKey: 'rust', castShadow: true },
  { id: 'south-shelf-e1', pos: [15.5, 1.7, 20.5], size: [1.4, 3.4, 6.0], surface: 'metal', materialKey: 'sea', castShadow: true },
  { id: 'south-shelf-e2', pos: [24, 1.7, 16.5], size: [8.0, 3.4, 1.4], surface: 'metal', materialKey: 'rust', castShadow: true },

  // Thin penetrable wood partition in South center corridor
  {
    id: 'south-thin-wood',
    pos: [0, 1.4, 18.5],
    size: [0.16, 2.8, 3.2],
    surface: 'wood',
    materialKey: 'penetrableWood',
    penetrable: true,
    castShadow: true,
    tag: 'penetrable',
  },
  // Low pallet stacks for CQB peek cover
  { id: 'south-pallet-1', pos: [-20, 0.55, 13.0], size: [1.8, 1.1, 1.2], surface: 'wood', materialKey: 'wood', castShadow: true },
  { id: 'south-pallet-2', pos: [20, 0.55, 13.0], size: [1.8, 1.1, 1.2], surface: 'wood', materialKey: 'wood', castShadow: true },
  { id: 'south-pallet-3', pos: [0, 0.5, 23.0], size: [2.2, 1.0, 1.4], surface: 'wood', materialKey: 'wood', castShadow: true },
];

export const DUZ_ZAVODU_MAP: MapDefinition = {
  name: 'DUZ ZAVODU',
  width: 70,
  depth: 50,
  minX: -35,
  maxX: 35,
  minZ: -25,
  maxZ: 25,
  blocks: BLOCKS,
  spawns: [
    {
      id: 'spawn-alpha',
      team: 'alpha',
      points: [
        [-31.5, 0, -4.0],
        [-31.5, 0, -1.5],
        [-31.5, 0, 1.0],
        [-31.5, 0, 3.5],
        [-28.5, 0, -3.5],
        [-28.5, 0, -1.0],
        [-28.5, 0, 1.5],
        [-28.5, 0, 4.0],
      ],
      lookAt: [-20, 1.6, -12],
    },
    {
      id: 'spawn-bravo',
      team: 'bravo',
      points: [
        [31.5, 0, -4.0],
        [31.5, 0, -1.5],
        [31.5, 0, 1.0],
        [31.5, 0, 3.5],
        [28.5, 0, -3.5],
        [28.5, 0, -1.0],
        [28.5, 0, 1.5],
        [28.5, 0, 4.0],
      ],
      lookAt: [20, 1.6, -12],
    },
  ],
  coverPoints: [
    { id: 'cov-n-salt-w', position: [-13.8, 0, -16.0], zone: 'north' },
    { id: 'cov-n-salt-e', position: [14.8, 0, -15.5], zone: 'north' },
    { id: 'cov-n-rust-w', position: [-8.0, 0, -11.4], zone: 'north' },
    { id: 'cov-n-rust-e', position: [9.0, 0, -11.4], zone: 'north' },
    { id: 'cov-n-mound-c', position: [-3.5, 0, -21.2], zone: 'north' },
    { id: 'cov-n-perch-w', position: [-27.2, 3.0, -19.8], zone: 'north' },
    { id: 'cov-n-perch-e', position: [27.2, 3.0, -19.8], zone: 'north' },
    { id: 'cov-c-crate-nw', position: [-8.2, 0, -7.2], zone: 'center' },
    { id: 'cov-c-crate-ne', position: [8.4, 0, -7.6], zone: 'center' },
    { id: 'cov-c-crate-sw', position: [-9.8, 0, 7.2], zone: 'center' },
    { id: 'cov-c-crate-se', position: [3.8, 0, 7.0], zone: 'center' },
    { id: 'cov-c-pillar-nw', position: [-11.5, 0, -6.5], zone: 'center' },
    { id: 'cov-c-pillar-se', position: [11.5, 0, 6.5], zone: 'center' },
    { id: 'cov-c-mezz-n', position: [-6.0, 3.4, -3.8], zone: 'center' },
    { id: 'cov-c-mezz-s', position: [6.0, 3.4, 3.8], zone: 'center' },
    { id: 'cov-s-shelf-w', position: [-13.5, 0, 18.2], zone: 'south' },
    { id: 'cov-s-shelf-c1', position: [-6.5, 0, 13.5], zone: 'south' },
    { id: 'cov-s-shelf-c2', position: [6.5, 0, 13.5], zone: 'south' },
    { id: 'cov-s-shelf-e', position: [13.5, 0, 18.2], zone: 'south' },
    { id: 'cov-s-pallet-w', position: [-20.0, 0, 11.6], zone: 'south' },
    { id: 'cov-s-pallet-e', position: [20.0, 0, 11.6], zone: 'south' },
  ],
  botWaypoints: [
    // North salt yard
    [-16, 0, -14],
    [-6, 0, -18],
    [0, 0, -19],
    [6, 0, -18],
    [16, 0, -14],
    // Center ground floor
    [-17, 0, -6.5],
    [-6, 0, -6.0],
    [0, 0, -6.5],
    [6, 0, -6.0],
    [17, 0, -6.5],
    [-17, 0, 6.5],
    [-6, 0, 6.0],
    [0, 0, 6.5],
    [6, 0, 6.0],
    [17, 0, 6.5],
    // Center upper mezzanine
    [-8, 3.4, -3.8],
    [0, 3.4, -3.8],
    [8, 3.4, -3.8],
    [-8, 3.4, 3.8],
    [0, 3.4, 3.8],
    [8, 3.4, 3.8],
    // South warehouse corridors
    [-17.5, 0, 13.0],
    [-11, 0, 18.5],
    [-2.5, 0, 13.0],
    [2.5, 0, 13.0],
    [11, 0, 18.5],
    [17.5, 0, 13.0],
    [0, 0, 23.2],
  ],
  connectors: [
    { id: 'nc-west', from: 'north', to: 'center', center: [-17.5, 0, -10], width: 5 },
    { id: 'nc-center', from: 'north', to: 'center', center: [0, 0, -10], width: 6 },
    { id: 'nc-east', from: 'north', to: 'center', center: [17.5, 0, -10], width: 5 },
    { id: 'cs-west', from: 'center', to: 'south', center: [-17.5, 0, 10], width: 5 },
    { id: 'cs-center', from: 'center', to: 'south', center: [0, 0, 10], width: 5 },
    { id: 'cs-east', from: 'center', to: 'south', center: [17.5, 0, 10], width: 5 },
  ],
  sniperPerches: [
    {
      perchId: 'perch-west-deck',
      eyePoint: [-29, 4.6, -19.5],
      entrances: [
        { id: 'perch-west-ramp-rear', position: [-30.5, 0, -8.5] },
        { id: 'perch-west-ramp-inner', position: [-18.5, 0, -16.2] },
      ],
    },
    {
      perchId: 'perch-east-deck',
      eyePoint: [29, 4.6, -19.5],
      entrances: [
        { id: 'perch-east-ramp-rear', position: [30.5, 0, -8.5] },
        { id: 'perch-east-ramp-inner', position: [18.5, 0, -16.2] },
      ],
    },
  ],
  targets: [
    // North sniper & penetration range
    { id: 'target-north-25', label: 'North · 25m', position: [-4, 0, -21.0], facingYaw: -Math.PI / 2, zone: 'north' },
    { id: 'target-north-45', label: 'North · 45m', position: [16, 0, -21.0], facingYaw: -Math.PI / 2, zone: 'north' },
    { id: 'target-north-58', label: 'Sniper · 58m', position: [29, 3.0, -19.5], facingYaw: -Math.PI / 2, zone: 'north' },
    { id: 'target-pierce-1', label: 'Collateral Pair #1', position: [5.0, 0, -19.0], facingYaw: -Math.PI / 2, zone: 'north' },
    { id: 'target-pierce-2', label: 'Collateral Pair #2', position: [7.6, 0, -19.0], facingYaw: -Math.PI / 2, zone: 'north' },
    { id: 'target-wallbang', label: 'Behind Cover', position: [3.5, 0, -14.5], facingYaw: -Math.PI / 2, zone: 'north' },

    // Center conveyor hall (ground + upper mezzanine)
    {
      id: 'target-center-g1',
      label: 'Conveyor · Moving',
      position: [-2, 0, -7.2],
      facingYaw: -Math.PI / 2,
      patrolAxis: 'x',
      patrolRange: 3.5,
      patrolSpeed: 2.0,
      zone: 'center',
    },
    { id: 'target-center-g2', label: 'Conveyor · Lower', position: [6, 0, 7.2], facingYaw: -Math.PI / 2, zone: 'center' },
    { id: 'target-center-m1', label: 'Floor 2 · North', position: [0, 3.4, -3.8], facingYaw: -Math.PI / 2, zone: 'center' },
    { id: 'target-center-m2', label: 'Floor 2 · South', position: [4, 3.4, 3.8], facingYaw: -Math.PI / 2, zone: 'center' },

    // South CQB corridors
    { id: 'target-south-1', label: 'Storage · West', position: [-11, 0, 14.5], facingYaw: -Math.PI / 2, zone: 'south' },
    { id: 'target-south-2', label: 'Storage · East', position: [11, 0, 21.0], facingYaw: -Math.PI / 2, zone: 'south' },
  ],
};

export function getLaneForPosition(z: number): LaneId {
  if (z < -10) return 'north';
  if (z > 10) return 'south';
  return 'center';
}

/**
 * Resolves the surface underfoot for surface-accurate 3D footsteps.
 */
export function getSurfaceUnderPosition(x: number, y: number, z: number): SurfaceType {
  // Elevated mezzanine decks and sniper perches are steel grating
  if (y > 2.2) return 'metal';
  // On ramps leading up to sniper perches or mezzanine
  if (y > 0.25) return 'metal';
  // Standing on the central conveyor belt
  if (Math.abs(x) <= 10.2 && Math.abs(z) <= 1.35) return 'metal';
  // North open salt yard
  if (z < -10) return 'salt';
  // Center hall and South warehouse floors
  return 'concrete';
}
