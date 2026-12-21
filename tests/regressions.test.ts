import assert from 'node:assert/strict';
import test from 'node:test';
import { getValidSettlementVertices } from '../src/catan/boardGraph';
import {
  beginRollDice,
  buildRoad,
  buildSettlement,
  createInitialGameState,
  endTurn,
  GameState,
  getActivePlayer,
  getPublicPlayerSummaries,
  getValidBuildTargets,
  playDevCard,
  resolveDiceRoll,
} from '../src/catan/gameEngine';
import { PlacedBuilding, PlacedRoad } from '../src/catan/types';

function findEdgePath(
  state: GameState,
  length: number,
  forbiddenVertices: Set<string> = new Set()
): { verts: string[]; edges: string[] } {
  for (const start of state.graph.vertices.keys()) {
    if (forbiddenVertices.has(start)) continue;
    const stack: Array<{
      v: string;
      depth: number;
      pv: string[];
      pe: string[];
    }> = [{ v: start, depth: 0, pv: [start], pe: [] }];

    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (cur.depth === length) {
        return { verts: cur.pv, edges: cur.pe };
      }
      const vObj = state.graph.vertices.get(cur.v)!;
      for (const eId of vObj.adjacentEdgeIds) {
        const edge = state.graph.edges.get(eId)!;
        const nextV = edge.v1 === cur.v ? edge.v2 : edge.v1;
        if (forbiddenVertices.has(nextV) || cur.pv.includes(nextV)) continue;
        stack.push({
          v: nextV,
          depth: cur.depth + 1,
          pv: [...cur.pv, nextV],
          pe: [...cur.pe, eId],
        });
      }
    }
  }
  throw new Error(`No simple edge path of length ${length} found`);
}

test('Regression: player reaching 10 VP off-turn via Longest Road transfer wins when their turn begins', () => {
  let state = createInitialGameState({ setupMode: 'manual' });
  const redChain = findEdgePath(state, 6);

  const forbiddenForBlue = new Set<string>(redChain.verts);
  for (const v of redChain.verts) {
    for (const adj of state.graph.vertices.get(v)!.adjacentVertexIds) {
      forbiddenForBlue.add(adj);
    }
  }
  const blueChain = findEdgePath(state, 5, forbiddenForBlue);

  const buildings: Record<string, PlacedBuilding> = {
    [blueChain.verts[0]]: {
      vertexId: blueChain.verts[0],
      playerId: 'blue',
      type: 'city',
    },
    [blueChain.verts[2]]: {
      vertexId: blueChain.verts[2],
      playerId: 'blue',
      type: 'city',
    },
    [blueChain.verts[4]]: {
      vertexId: blueChain.verts[4],
      playerId: 'blue',
      type: 'city',
    },
  };

  const splitVertex = redChain.verts[3];
  const fourthCityVertex = Array.from(
    getValidSettlementVertices(state.graph, buildings)
  ).find(
    (v) =>
      v !== splitVertex &&
      !state.graph.vertices.get(splitVertex)!.adjacentVertexIds.includes(v)
  )!;
  buildings[fourthCityVertex] = {
    vertexId: fourthCityVertex,
    playerId: 'blue',
    type: 'city',
  };

  const roads: Record<string, PlacedRoad> = {};
  for (const eId of redChain.edges) {
    roads[eId] = { edgeId: eId, playerId: 'red' };
  }
  for (const eId of blueChain.edges) {
    roads[eId] = { edgeId: eId, playerId: 'blue' };
  }

  let seq = state.nextCardSeq;
  const orangeBuildCards = (['wood', 'brick', 'sheep', 'wheat'] as const).map(
    (resource) => ({ id: `rc-${seq++}`, resource })
  );

  state = {
    ...state,
    buildings,
    roads,
    longestRoadPlayer: 'red',
    longestRoadLength: 6,
    currentPlayerIndex: 2, // Orange's turn
    turnNumber: 5,
    turnPhase: 'action',
    hands: {
      ...state.hands,
      orange: orangeBuildCards,
    },
    nextCardSeq: seq,
  };

  // Orange places a settlement at splitVertex, breaking Red's 6-road into 3 + 3
  // and transferring Longest Road (+2 VP) to Blue (8 -> 10 VP).
  const built = buildSettlement(state, splitVertex);
  assert.equal(built.ok, true);
  state = built.state;
  assert.equal(state.longestRoadPlayer, 'blue');
  assert.equal(
    state.winnerId,
    null,
    'Blue must not win during Orange turn'
  );

  // Advance turns: Orange -> White -> Red -> Blue
  state = endTurn(state).state; // White
  state = resolveDiceRoll(beginRollDice(state, [1, 1]).state).state;
  state = endTurn(state).state; // Red
  state = resolveDiceRoll(beginRollDice(state, [1, 1]).state).state;
  state = endTurn(state).state; // Blue's turn begins

  assert.equal(getActivePlayer(state), 'blue');
  const blueSummary = getPublicPlayerSummaries(state).find(
    (s) => s.playerId === 'blue'
  )!;
  assert.equal(blueSummary.totalVpForOwner, 10);
  assert.equal(
    state.winnerId,
    'blue',
    'Player starting their turn with >= 10 VP must immediately win'
  );
  assert.equal(state.turnPhase, 'game_over');
});

test('Boundary: road_building with 14/15 roads or 1 valid edge never soft-locks freeRoadsRemaining', () => {
  let state = createInitialGameState({ setupMode: 'manual' });
  const targetV1 = Array.from(state.graph.vertices.values()).find(
    (v) => v.adjacentEdgeIds.length === 3
  )!;
  const [eA, eB, eC] = targetV1.adjacentEdgeIds;
  const edgeB = state.graph.edges.get(eB)!;
  const edgeC = state.graph.edges.get(eC)!;
  const otherB = edgeB.v1 === targetV1.id ? edgeB.v2 : edgeB.v1;
  const otherC = edgeC.v1 === targetV1.id ? edgeC.v2 : edgeC.v1;

  state = {
    ...state,
    turnNumber: 2,
    turnPhase: 'action',
    buildings: {
      [targetV1.id]: {
        vertexId: targetV1.id,
        playerId: 'red',
        type: 'settlement',
      },
      [otherB]: { vertexId: otherB, playerId: 'blue', type: 'settlement' },
      [otherC]: { vertexId: otherC, playerId: 'orange', type: 'settlement' },
    },
    roads: {
      [eA]: { edgeId: eA, playerId: 'blue' },
      [eB]: { edgeId: eB, playerId: 'red' },
    },
    devInventories: {
      ...state.devInventories,
      red: [
        {
          id: 'dc-rb-single',
          type: 'road_building',
          boughtOnTurn: 1,
          played: false,
        },
      ],
    },
  };

  assert.deepEqual(Array.from(getValidBuildTargets(state, 'red').roadEdges), [
    eC,
  ]);

  const played = playDevCard(state, 'dc-rb-single');
  assert.equal(played.ok, true);
  assert.equal(played.state.freeRoadsRemaining, 2);

  const placed = buildRoad(played.state, eC);
  assert.equal(placed.ok, true);
  assert.equal(
    placed.state.freeRoadsRemaining,
    0,
    'Exhausting all valid road edges after 1st free road must clear freeRoadsRemaining'
  );
  assert.equal(endTurn(placed.state).ok, true);
});

test('Boundary: year_of_plenty rejects empty-bank or 0-grant requests without consuming card, and grants 1 card when only 1 matches', () => {
  const base = createInitialGameState({ setupMode: 'quick' });
  const baseWithCard: GameState = {
    ...base,
    turnNumber: 2,
    turnPhase: 'action',
    devInventories: {
      ...base.devInventories,
      red: [
        {
          id: 'dc-yop-empty',
          type: 'year_of_plenty',
          boughtOnTurn: 1,
          played: false,
        },
      ],
    },
  };

  // 1) Completely empty bank -> must fail cleanly without consuming card
  const emptyBankState: GameState = {
    ...baseWithCard,
    bank: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 },
  };
  const rEmpty = playDevCard(emptyBankState, 'dc-yop-empty', {
    resources: ['wood', 'brick'],
  });
  assert.equal(rEmpty.ok, false);
  assert.equal(rEmpty.reason, 'insufficient_bank_supply');
  assert.equal(rEmpty.state.devInventories.red[0].played, false);
  assert.equal(rEmpty.state.playedDevCardThisTurn, false);

  // 2) Only 1 wood in bank, requesting ['brick', 'ore'] -> 0 granted, must fail cleanly
  const oneWoodState: GameState = {
    ...baseWithCard,
    bank: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
  };
  const rZeroMatch = playDevCard(oneWoodState, 'dc-yop-empty', {
    resources: ['brick', 'ore'],
  });
  assert.equal(rZeroMatch.ok, false);
  assert.equal(rZeroMatch.reason, 'insufficient_bank_supply');
  assert.equal(rZeroMatch.state.devInventories.red[0].played, false);
  assert.equal(rZeroMatch.state.bank.wood, 1);

  // 3) Only 1 wood in bank, requesting ['wood', 'brick'] -> grants 1 wood gracefully
  const rPartial = playDevCard(oneWoodState, 'dc-yop-empty', {
    resources: ['wood', 'brick'],
  });
  assert.equal(rPartial.ok, true);
  assert.equal(rPartial.state.bank.wood, 0);
  assert.equal(
    rPartial.state.hands.red.length,
    oneWoodState.hands.red.length + 1
  );
  assert.equal(rPartial.state.devInventories.red[0].played, true);
});

