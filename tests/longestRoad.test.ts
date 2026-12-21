import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBoardGraph } from '../src/catan/boardGraph.ts';
import { generateCatanBoard } from '../src/catan/boardGenerator.ts';
import type {
  BoardEdge,
  BoardGraph,
  BoardVertex,
  PlacedBuilding,
  PlacedRoad,
  PlayerId,
} from '../src/catan/types.ts';
import {
  computeAllLongestRoads,
  computeLongestRoadLength,
  resolveLongestRoadHolder,
} from '../src/catan/longestRoad.ts';

function makeGraphFromEdges(edgePairs: ReadonlyArray<readonly [string, string]>): BoardGraph {
  const vertices = new Map<string, BoardVertex>();
  const edges = new Map<string, BoardEdge>();

  const ensureVertex = (id: string, idxHint: number): BoardVertex => {
    let v = vertices.get(id);
    if (!v) {
      v = {
        id,
        x: idxHint,
        z: 0,
        adjacentVertexIds: [],
        adjacentEdgeIds: [],
        adjacentTileIds: [],
      };
      vertices.set(id, v);
    }
    return v;
  };

  let idx = 0;
  for (const [a, b] of edgePairs) {
    const v1 = ensureVertex(a, idx++);
    const v2 = ensureVertex(b, idx++);
    const eId = a < b ? `e_${a}_${b}` : `e_${b}_${a}`;

    if (!v1.adjacentVertexIds.includes(b)) v1.adjacentVertexIds.push(b);
    if (!v2.adjacentVertexIds.includes(a)) v2.adjacentVertexIds.push(a);

    if (!edges.has(eId)) {
      edges.set(eId, {
        id: eId,
        v1: a,
        v2: b,
        midX: 0,
        midZ: 0,
        angle: 0,
        length: 1,
      });
    }
    if (!v1.adjacentEdgeIds.includes(eId)) v1.adjacentEdgeIds.push(eId);
    if (!v2.adjacentEdgeIds.includes(eId)) v2.adjacentEdgeIds.push(eId);
  }

  return { vertices, edges };
}

function edgeIdFor(a: string, b: string): string {
  return a < b ? `e_${a}_${b}` : `e_${b}_${a}`;
}

function makeRoads(
  playerId: PlayerId,
  pairs: ReadonlyArray<readonly [string, string]>,
  into: Record<string, PlacedRoad> = {}
): Record<string, PlacedRoad> {
  for (const [a, b] of pairs) {
    const id = edgeIdFor(a, b);
    into[id] = { edgeId: id, playerId };
  }
  return into;
}

test('computeLongestRoadLength handles empty, <5, and >=5 chains', () => {
  const pairs: Array<[string, string]> = [
    ['v0', 'v1'],
    ['v1', 'v2'],
    ['v2', 'v3'],
    ['v3', 'v4'],
    ['v4', 'v5'],
    ['v5', 'v6'],
  ];
  const graph = makeGraphFromEdges(pairs);

  assert.equal(computeLongestRoadLength(graph, {}, {}, 'red'), 0);

  const fourRoads = makeRoads('red', pairs.slice(0, 4));
  assert.equal(computeLongestRoadLength(graph, {}, fourRoads, 'red'), 4);

  const fiveRoads = makeRoads('red', pairs.slice(0, 5));
  assert.equal(computeLongestRoadLength(graph, {}, fiveRoads, 'red'), 5);

  const sixRoads = makeRoads('red', pairs);
  assert.equal(computeLongestRoadLength(graph, {}, sixRoads, 'red'), 6);
});

test('computeLongestRoadLength computes loops, forks, and dead-ends without reusing edges', () => {
  // Topology:
  // - 6-cycle: c0-c1-c2-c3-c4-c5-c0 (6 edges)
  // - 2-edge tail attached to c0: t2-t1-c0 (total simple edge path = 2 + 6 = 8)
  // - 1-edge dead-end spur off c3: c3-s1 (can only be used instead of part of cycle, so max remains 8)
  const allPairs: Array<[string, string]> = [
    ['c0', 'c1'],
    ['c1', 'c2'],
    ['c2', 'c3'],
    ['c3', 'c4'],
    ['c4', 'c5'],
    ['c5', 'c0'],
    ['t2', 't1'],
    ['t1', 'c0'],
    ['c3', 's1'],
  ];
  const graph = makeGraphFromEdges(allPairs);
  const roads = makeRoads('red', allPairs);

  // Cycle + tail = 8; spur cannot increase beyond 8 without reusing edges
  assert.equal(computeLongestRoadLength(graph, {}, roads, 'red'), 8);

  // Y-fork only: trunk(3) + left(2) + right(2) -> longest simple path is 3 + 2 = 5 (never 7)
  const forkPairs: Array<[string, string]> = [
    ['k0', 'k1'],
    ['k1', 'k2'],
    ['k2', 'k3'],
    ['k3', 'l1'],
    ['l1', 'l2'],
    ['k3', 'r1'],
    ['r1', 'r2'],
  ];
  const forkGraph = makeGraphFromEdges(forkPairs);
  const forkRoads = makeRoads('blue', forkPairs);
  assert.equal(computeLongestRoadLength(forkGraph, {}, forkRoads, 'blue'), 5);

  // Two 6-cycles sharing 1 edge (c2-c3): total 11 edges, max simple edge path uses shared edge once -> 11?
  // Wait: Eulerian check — vertices c2 and c3 each have degree 3, all others degree 2, so an Eulerian trail starts at c2 and ends at c3 using all 11 edges!
  // Add a 1-edge spur at c0 (making c0 degree 3 as well -> 3 odd-degree vertices, so max trail <= 11 edges).
  const doubleCyclePairs: Array<[string, string]> = [
    ['a0', 'a1'],
    ['a1', 'a2'],
    ['a2', 'a3'],
    ['a3', 'a4'],
    ['a4', 'a5'],
    ['a5', 'a0'],
    ['a2', 'b1'],
    ['b1', 'b2'],
    ['b2', 'b3'],
    ['b3', 'b4'],
    ['b4', 'a3'],
    ['a0', 'spur'],
  ];
  const dcGraph = makeGraphFromEdges(doubleCyclePairs);
  const dcRoads = makeRoads('orange', doubleCyclePairs);
  const dcLen = computeLongestRoadLength(dcGraph, {}, dcRoads, 'orange');
  assert.ok(dcLen <= 11, `expected <= 11 without reusing edges, got ${dcLen}`);
  assert.equal(dcLen, 11);
});

test('computeLongestRoadLength splits on opponent settlement/city but not on own settlement', () => {
  const pairs: Array<[string, string]> = [
    ['v0', 'v1'],
    ['v1', 'v2'],
    ['v2', 'v3'],
    ['v3', 'v4'],
    ['v4', 'v5'],
    ['v5', 'v6'],
    ['v6', 'v7'],
  ];
  const graph = makeGraphFromEdges(pairs);
  const roads = makeRoads('red', pairs);

  // Own settlement at v3 does not break the 7-edge chain
  const ownBuilding: Record<string, PlacedBuilding> = {
    v3: { vertexId: 'v3', playerId: 'red', type: 'settlement' },
  };
  assert.equal(computeLongestRoadLength(graph, ownBuilding, roads, 'red'), 7);

  // Opponent settlement at endpoint v0 does not break the 7-edge chain
  const endpointEnemy: Record<string, PlacedBuilding> = {
    v0: { vertexId: 'v0', playerId: 'blue', type: 'settlement' },
  };
  assert.equal(computeLongestRoadLength(graph, endpointEnemy, roads, 'red'), 7);

  // Opponent settlement at intermediate v3 splits 7 edges into 3 and 4
  const splitSettlement: Record<string, PlacedBuilding> = {
    v3: { vertexId: 'v3', playerId: 'blue', type: 'settlement' },
  };
  assert.equal(computeLongestRoadLength(graph, splitSettlement, roads, 'red'), 4);

  // Opponent city at intermediate v2 splits 7 edges into 2 and 5
  const splitCity: Record<string, PlacedBuilding> = {
    v2: { vertexId: 'v2', playerId: 'white', type: 'city' },
  };
  assert.equal(computeLongestRoadLength(graph, splitCity, roads, 'red'), 5);
});

test('computeAllLongestRoads computes lengths for all 4 players on a real Catan board graph', () => {
  const graph = buildBoardGraph(generateCatanBoard());
  const allEdges = Array.from(graph.edges.values());

  // Build a simple connected 5-edge chain for red on the real board
  const visitedEdges: string[] = [];
  let currentV = allEdges[0].v1;
  const usedV = new Set<string>([currentV]);

  for (let step = 0; step < 5; step++) {
    const v = graph.vertices.get(currentV)!;
    const nextEdgeId = v.adjacentEdgeIds.find((eId) => {
      if (visitedEdges.includes(eId)) return false;
      const edge = graph.edges.get(eId)!;
      const other = edge.v1 === currentV ? edge.v2 : edge.v1;
      return !usedV.has(other);
    });
    assert.ok(nextEdgeId, `expected edge at step ${step}`);
    visitedEdges.push(nextEdgeId);
    const edge = graph.edges.get(nextEdgeId)!;
    currentV = edge.v1 === currentV ? edge.v2 : edge.v1;
    usedV.add(currentV);
  }

  const roads: Record<string, PlacedRoad> = {};
  for (const eId of visitedEdges) {
    roads[eId] = { edgeId: eId, playerId: 'red' };
  }

  const lengths = computeAllLongestRoads(graph, {}, roads, ['red', 'blue', 'orange', 'white']);
  assert.equal(lengths.red, 5);
  assert.equal(lengths.blue, 0);
  assert.equal(lengths.orange, 0);
  assert.equal(lengths.white, 0);
});

test('resolveLongestRoadHolder enforces <5 threshold and Catan tie-breaking rules', () => {
  const cases: Array<{
    name: string;
    lengths: Record<PlayerId, number>;
    currentHolder: PlayerId | null;
    expectedPlayer: PlayerId | null;
    expectedLength: number;
  }> = [
    {
      name: 'below 5 cannot claim',
      lengths: { red: 4, blue: 3, orange: 4, white: 0 },
      currentHolder: null,
      expectedPlayer: null,
      expectedLength: 0,
    },
    {
      name: 'unique >= 5 claims Longest Road',
      lengths: { red: 5, blue: 4, orange: 2, white: 0 },
      currentHolder: null,
      expectedPlayer: 'red',
      expectedLength: 5,
    },
    {
      name: 'no current holder and two players tied >= 5 stays unclaimed',
      lengths: { red: 5, blue: 5, orange: 3, white: 0 },
      currentHolder: null,
      expectedPlayer: null,
      expectedLength: 0,
    },
    {
      name: 'current holder keeps on tie',
      lengths: { red: 5, blue: 5, orange: 3, white: 0 },
      currentHolder: 'red',
      expectedPlayer: 'red',
      expectedLength: 5,
    },
    {
      name: 'challenger takes over only when strictly greater',
      lengths: { red: 5, blue: 6, orange: 3, white: 0 },
      currentHolder: 'red',
      expectedPlayer: 'blue',
      expectedLength: 6,
    },
    {
      name: 'holder split below 5 and two opponents tie >= 5 -> vacated',
      lengths: { red: 3, blue: 5, orange: 5, white: 0 },
      currentHolder: 'red',
      expectedPlayer: null,
      expectedLength: 0,
    },
    {
      name: 'holder split below max -> unique opponent >= 5 takes over',
      lengths: { red: 4, blue: 6, orange: 5, white: 0 },
      currentHolder: 'red',
      expectedPlayer: 'blue',
      expectedLength: 6,
    },
    {
      name: 'holder split from 7 to 5 while opponent has 5 -> holder retains on tie',
      lengths: { red: 5, blue: 5, orange: 2, white: 0 },
      currentHolder: 'red',
      expectedPlayer: 'red',
      expectedLength: 5,
    },
    {
      name: 'holder split below 5 and everyone else below 5 -> vacated',
      lengths: { red: 4, blue: 4, orange: 3, white: 2 },
      currentHolder: 'red',
      expectedPlayer: null,
      expectedLength: 0,
    },
  ];

  for (const tc of cases) {
    const resolved = resolveLongestRoadHolder(tc.lengths, tc.currentHolder);
    assert.equal(resolved.holder, tc.expectedPlayer, `${tc.name} (holder)`);
    assert.equal(resolved.length, tc.expectedLength, `${tc.name} (length)`);
  }
});
