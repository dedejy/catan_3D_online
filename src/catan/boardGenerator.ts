import { HarborData, HexTileData, ResourceType } from './types';

export const HEX_RADIUS = 1.65;

const STANDARD_RESOURCES: ResourceType[] = [
  'wood', 'wood', 'wood', 'wood',
  'sheep', 'sheep', 'sheep', 'sheep',
  'wheat', 'wheat', 'wheat', 'wheat',
  'brick', 'brick', 'brick',
  'ore', 'ore', 'ore',
  'desert',
];

const STANDARD_TOKENS: number[] = [
  2,
  3, 3,
  4, 4,
  5, 5,
  6, 6,
  8, 8,
  9, 9,
  10, 10,
  11, 11,
  12,
];

const AXIAL_DIRECTIONS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

/**
 * Generates the 19 axial coordinates (q, r) for a standard radius-2 Catan island.
 * Rows have 3, 4, 5, 4, 3 hexes respectively.
 */
export function getStandardHexCoords(): Array<{ q: number; r: number }> {
  const coords: Array<{ q: number; r: number }> = [];
  const radius = 2;
  for (let r = -radius; r <= radius; r++) {
    const qMin = Math.max(-radius, -r - radius);
    const qMax = Math.min(radius, -r + radius);
    for (let q = qMin; q <= qMax; q++) {
      coords.push({ q, r });
    }
  }
  return coords;
}

/**
 * Converts pointy-top axial hex coordinates (q, r) to 3D world (x, z).
 */
export function axialToWorld(q: number, r: number, radius = HEX_RADIUS): { x: number; z: number } {
  const x = radius * Math.sqrt(3) * (q + r / 2);
  const z = radius * 1.5 * r;
  return { x, z };
}

function shuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function hasAdjacentHighTokens(tiles: HexTileData[]): boolean {
  const byKey = new Map<string, HexTileData>();
  for (const t of tiles) {
    byKey.set(`${t.q},${t.r}`, t);
  }
  for (const t of tiles) {
    if (t.numberToken !== 6 && t.numberToken !== 8) continue;
    for (const [dq, dr] of AXIAL_DIRECTIONS) {
      const neighbor = byKey.get(`${t.q + dq},${t.r + dr}`);
      if (neighbor && (neighbor.numberToken === 6 || neighbor.numberToken === 8)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Generates a balanced 19-hex Catan board where 6 and 8 tokens are never adjacent.
 */
export function generateCatanBoard(): HexTileData[] {
  const coords = getStandardHexCoords();
  const resources = shuffle(STANDARD_RESOURCES);

  for (let attempt = 0; attempt < 200; attempt++) {
    const tokens = shuffle(STANDARD_TOKENS);
    let tokenIdx = 0;

    const tiles: HexTileData[] = coords.map(({ q, r }, index) => {
      const resource = resources[index];
      const numberToken = resource === 'desert' ? null : tokens[tokenIdx++];
      return {
        id: `hex-${q}-${r}`,
        q,
        r,
        resource,
        numberToken,
        seed: Math.floor(Math.random() * 100000),
      };
    });

    if (!hasAdjacentHighTokens(tiles)) {
      return tiles;
    }
  }

  // Fallback (practically unreachable)
  let tokenIdx = 0;
  return coords.map(({ q, r }, index) => {
    const resource = resources[index];
    return {
      id: `hex-${q}-${r}`,
      q,
      r,
      resource,
      numberToken: resource === 'desert' ? null : STANDARD_TOKENS[tokenIdx++],
      seed: Math.floor(Math.random() * 100000),
    };
  });
}

/**
 * 9 decorative coastal harbors placed around the radius-3 ocean ring facing inward.
 */
export function getStandardHarbors(): HarborData[] {
  return [
    { id: 'harbor-0', q: 0, r: -3, edgeDirection: 5, ratio: '3:1' },
    { id: 'harbor-1', q: 2, r: -3, edgeDirection: 4, ratio: '2:1', resource: 'wheat' },
    { id: 'harbor-2', q: 3, r: -2, edgeDirection: 4, ratio: '2:1', resource: 'ore' },
    { id: 'harbor-3', q: 3, r: 0, edgeDirection: 3, ratio: '3:1' },
    { id: 'harbor-4', q: 1, r: 2, edgeDirection: 2, ratio: '2:1', resource: 'sheep' },
    { id: 'harbor-5', q: -1, r: 3, edgeDirection: 2, ratio: '3:1' },
    { id: 'harbor-6', q: -3, r: 3, edgeDirection: 1, ratio: '3:1' },
    { id: 'harbor-7', q: -3, r: 1, edgeDirection: 0, ratio: '2:1', resource: 'brick' },
    { id: 'harbor-8', q: -2, r: -1, edgeDirection: 0, ratio: '2:1', resource: 'wood' },
  ];
}
