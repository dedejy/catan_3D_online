import {
  BoardGraph,
  PlacedBuilding,
  PlacedRoad,
  PlayerId,
} from './types';

export function computeLongestRoadLength(
  graph: BoardGraph,
  buildings: Record<string, PlacedBuilding>,
  roads: Record<string, PlacedRoad>,
  playerId: PlayerId
): number {
  const adj = new Map<string, Array<{ edgeId: string; to: string }>>();

  for (const road of Object.values(roads)) {
    if (road.playerId !== playerId) continue;
    const edge = graph.edges.get(road.edgeId);
    if (!edge) continue;

    let list1 = adj.get(edge.v1);
    if (!list1) {
      list1 = [];
      adj.set(edge.v1, list1);
    }
    list1.push({ edgeId: edge.id, to: edge.v2 });

    let list2 = adj.get(edge.v2);
    if (!list2) {
      list2 = [];
      adj.set(edge.v2, list2);
    }
    list2.push({ edgeId: edge.id, to: edge.v1 });
  }

  if (adj.size === 0) return 0;

  let maxLen = 0;
  const usedEdges = new Set<string>();

  function dfs(vertexId: string, length: number): void {
    if (length > maxLen) {
      maxLen = length;
    }

    // Opponent settlement/city at an intermediate vertex blocks continuation through it
    if (length > 0) {
      const building = buildings[vertexId];
      if (building && building.playerId !== playerId) {
        return;
      }
    }

    const neighbors = adj.get(vertexId);
    if (!neighbors) return;

    for (const { edgeId, to } of neighbors) {
      if (usedEdges.has(edgeId)) continue;
      usedEdges.add(edgeId);
      dfs(to, length + 1);
      usedEdges.delete(edgeId);
    }
  }

  for (const startVertexId of adj.keys()) {
    dfs(startVertexId, 0);
  }

  return maxLen;
}

export function computeAllLongestRoads(
  graph: BoardGraph,
  buildings: Record<string, PlacedBuilding>,
  roads: Record<string, PlacedRoad>,
  playerOrder: readonly PlayerId[]
): Record<PlayerId, number> {
  const result = {} as Record<PlayerId, number>;
  for (const playerId of playerOrder) {
    result[playerId] = computeLongestRoadLength(graph, buildings, roads, playerId);
  }
  return result;
}

export function resolveLongestRoadHolder(
  lengths: Record<PlayerId, number>,
  currentHolder: PlayerId | null
): { holder: PlayerId | null; length: number } {
  const entries = Object.entries(lengths) as Array<[PlayerId, number]>;
  let maxLen = 0;
  for (const [, len] of entries) {
    if (len > maxLen) maxLen = len;
  }

  if (maxLen < 5) {
    return { holder: null, length: 0 };
  }

  if (currentHolder !== null) {
    const holderLen = lengths[currentHolder] ?? 0;
    if (holderLen >= 5 && holderLen >= maxLen) {
      return { holder: currentHolder, length: holderLen };
    }
  }

  const leaders = entries.filter(([, len]) => len === maxLen).map(([p]) => p);
  if (leaders.length === 1) {
    return { holder: leaders[0], length: maxLen };
  }

  return { holder: null, length: 0 };
}
