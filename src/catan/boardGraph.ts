import { axialToWorld, HEX_RADIUS } from './boardGenerator';
import {
  BoardEdge,
  BoardGraph,
  BoardVertex,
  HexTileData,
  PlacedBuilding,
  PlacedRoad,
  PlayerId,
} from './types';

function quantizeKey(x: number, z: number): string {
  // Quantize to 0.01 world units so shared vertices across adjacent hexes merge reliably
  const qx = Math.round(x * 100);
  const qz = Math.round(z * 100);
  return `v_${qx}_${qz}`;
}

function edgeKey(v1: string, v2: string): string {
  return v1 < v2 ? `e_${v1}__${v2}` : `e_${v2}__${v1}`;
}

/**
 * Builds the 54-vertex, 72-edge topology graph for the 19-hex Catan island.
 * Matches Three.js CylinderGeometry(r, r, h, 6) pointy-top vertex layout:
 * vertex k is at (cx + R * sin(k * pi/3), cz + R * cos(k * pi/3)).
 */
export function buildBoardGraph(tiles: HexTileData[]): BoardGraph {
  const vertices = new Map<string, BoardVertex>();
  const edges = new Map<string, BoardEdge>();

  for (const tile of tiles) {
    const { x: cx, z: cz } = axialToWorld(tile.q, tile.r, HEX_RADIUS);
    const cornerIds: string[] = [];

    for (let k = 0; k < 6; k++) {
      const angle = (k * Math.PI) / 3;
      const vx = cx + HEX_RADIUS * Math.sin(angle);
      const vz = cz + HEX_RADIUS * Math.cos(angle);
      const id = quantizeKey(vx, vz);
      cornerIds.push(id);

      let vertex = vertices.get(id);
      if (!vertex) {
        vertex = {
          id,
          x: vx,
          z: vz,
          adjacentVertexIds: [],
          adjacentEdgeIds: [],
          adjacentTileIds: [],
        };
        vertices.set(id, vertex);
      }
      if (!vertex.adjacentTileIds.includes(tile.id)) {
        vertex.adjacentTileIds.push(tile.id);
      }
    }

    for (let k = 0; k < 6; k++) {
      const v1Id = cornerIds[k];
      const v2Id = cornerIds[(k + 1) % 6];
      const eId = edgeKey(v1Id, v2Id);

      const v1 = vertices.get(v1Id)!;
      const v2 = vertices.get(v2Id)!;

      if (!v1.adjacentVertexIds.includes(v2Id)) v1.adjacentVertexIds.push(v2Id);
      if (!v2.adjacentVertexIds.includes(v1Id)) v2.adjacentVertexIds.push(v1Id);

      if (!edges.has(eId)) {
        const dx = v2.x - v1.x;
        const dz = v2.z - v1.z;
        edges.set(eId, {
          id: eId,
          v1: v1Id,
          v2: v2Id,
          midX: (v1.x + v2.x) / 2,
          midZ: (v1.z + v2.z) / 2,
          angle: Math.atan2(dx, dz),
          length: Math.hypot(dx, dz),
        });
      }

      if (!v1.adjacentEdgeIds.includes(eId)) v1.adjacentEdgeIds.push(eId);
      if (!v2.adjacentEdgeIds.includes(eId)) v2.adjacentEdgeIds.push(eId);
    }
  }

  return { vertices, edges };
}

/**
 * Valid vertices for placing a new Settlement:
 * - Must be unoccupied
 * - Distance Rule: no adjacent vertex may have any settlement or city
 */
export function getValidSettlementVertices(
  graph: BoardGraph,
  buildings: Record<string, PlacedBuilding>
): Set<string> {
  const valid = new Set<string>();
  for (const [vId, vertex] of graph.vertices.entries()) {
    if (buildings[vId]) continue;
    const hasAdjacentBuilding = vertex.adjacentVertexIds.some((adjId) => Boolean(buildings[adjId]));
    if (!hasAdjacentBuilding) {
      valid.add(vId);
    }
  }
  return valid;
}

/**
 * Valid vertices for upgrading a Settlement into a City:
 * - Must currently hold a 'settlement' belonging to the active player
 */
export function getValidCityVertices(
  buildings: Record<string, PlacedBuilding>,
  playerId: PlayerId
): Set<string> {
  const valid = new Set<string>();
  for (const b of Object.values(buildings)) {
    if (b.playerId === playerId && b.type === 'settlement') {
      valid.add(b.vertexId);
    }
  }
  return valid;
}

/**
 * Valid edges for placing a new Road:
 * - Must be unoccupied
 * - If the player already owns any building or road, the edge must connect to one of their
 *   buildings or roads (and cannot pass through an opponent's building).
 * - If the player has no pieces on the board yet, any unoccupied edge is allowed.
 */
export function getValidRoadEdges(
  graph: BoardGraph,
  buildings: Record<string, PlacedBuilding>,
  roads: Record<string, PlacedRoad>,
  playerId: PlayerId
): Set<string> {
  const valid = new Set<string>();

  const playerHasAnyPiece =
    Object.values(buildings).some((b) => b.playerId === playerId) ||
    Object.values(roads).some((r) => r.playerId === playerId);

  for (const [eId, edge] of graph.edges.entries()) {
    if (roads[eId]) continue;

    if (!playerHasAnyPiece) {
      valid.add(eId);
      continue;
    }

    const endpoints = [edge.v1, edge.v2];
    let connected = false;

    for (const vId of endpoints) {
      const building = buildings[vId];
      if (building) {
        if (building.playerId === playerId) {
          connected = true;
          break;
        }
        // Opponent's settlement/city blocks road continuation through this vertex
        continue;
      }

      const vertex = graph.vertices.get(vId);
      if (vertex) {
        const hasOwnRoad = vertex.adjacentEdgeIds.some(
          (adjEdgeId) => roads[adjEdgeId]?.playerId === playerId
        );
        if (hasOwnRoad) {
          connected = true;
          break;
        }
      }
    }

    if (connected) {
      valid.add(eId);
    }
  }

  return valid;
}
