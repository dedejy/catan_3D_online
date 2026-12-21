import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  BaseResourceType,
  DevCardInstance,
  PlayerId,
  ResourceCardInstance,
} from '../src/catan/types.ts';
import {
  BASE_RESOURCES,
  BUILDING_COSTS,
  DEV_CARD_COMPOSITION,
  INITIAL_BANK,
  PIECE_LIMITS,
  WINNING_VP,
  canAffordCost,
  countResourcesInHand,
} from '../src/catan/rules.ts';
import {
  type GameState,
  beginRollDice,
  buildRoad,
  buildSettlement,
  buyDevCard,
  createInitialGameState,
  distributeResourcesForRoll,
  endTurn,
  getActivePlayer,
  getHarborVertexIds,
  getPlayerTradeRatio,
  getPublicPlayerSummaries,
  getStealPreviewView,
  getValidBuildTargets,
  getViewingPlayer,
  moveRobber,
  placeSetupRoad,
  placeSetupSettlement,
  playDevCard,
  reorderHandCard,
  resolveDiceRoll,
  selectStealTarget,
  stealCardAtIndex,
  submitDiscard,
  tradeWithBank,
  upgradeCity,
} from '../src/catan/gameEngine.ts';

function makeCard(seq: number, resource: BaseResourceType): ResourceCardInstance {
  return { id: `rc-test-${seq}`, resource };
}

function makeHand(resources: readonly BaseResourceType[], startSeq = 1000): ResourceCardInstance[] {
  return resources.map((r, i) => makeCard(startSeq + i, r));
}

function rollNon7ActionPhase(state: GameState): GameState {
  const begun = beginRollDice(state, [1, 2]);
  assert.equal(begun.ok, true);
  assert.equal(begun.state.turnPhase, 'rolling');
  assert.deepEqual(begun.state.pendingRollDice, [1, 2]);
  const resolved = resolveDiceRoll(begun.state);
  assert.equal(resolved.ok, true);
  assert.equal(resolved.state.turnPhase, 'action');
  return resolved.state;
}

function assertNoResourceNamesInCardIds(state: GameState): void {
  const forbidden = ['wood', 'brick', 'sheep', 'wheat', 'ore', 'lumber', 'grain', 'wool'];
  for (const playerId of state.playerOrder) {
    for (const card of state.hands[playerId]) {
      const lower = card.id.toLowerCase();
      for (const word of forbidden) {
        assert.equal(
          lower.includes(word),
          false,
          `Card id "${card.id}" must not encode resource name "${word}"`
        );
      }
    }
  }
}

test('rules.ts exposes official Catan constants and hand helpers', () => {
  assert.deepEqual(BASE_RESOURCES, ['wood', 'brick', 'sheep', 'wheat', 'ore']);
  assert.deepEqual(BUILDING_COSTS.road, { wood: 1, brick: 1 });
  assert.deepEqual(BUILDING_COSTS.settlement, { wood: 1, brick: 1, sheep: 1, wheat: 1 });
  assert.deepEqual(BUILDING_COSTS.city, { wheat: 2, ore: 3 });
  assert.deepEqual(BUILDING_COSTS.dev_card, { sheep: 1, wheat: 1, ore: 1 });

  for (const res of BASE_RESOURCES) {
    assert.equal(INITIAL_BANK[res], 19);
  }

  assert.deepEqual(DEV_CARD_COMPOSITION, {
    knight: 14,
    victory_point: 5,
    road_building: 2,
    year_of_plenty: 2,
    monopoly: 2,
  });
  const totalDevCards = Object.values(DEV_CARD_COMPOSITION).reduce((a, b) => a + b, 0);
  assert.equal(totalDevCards, 25);

  assert.deepEqual(PIECE_LIMITS, { settlements: 5, cities: 4, roads: 15 });
  assert.equal(WINNING_VP, 10);

  const hand = makeHand(['wood', 'brick', 'wood', 'wheat']);
  assert.deepEqual(countResourcesInHand(hand), {
    wood: 2,
    brick: 1,
    sheep: 0,
    wheat: 1,
    ore: 0,
  });
  assert.equal(canAffordCost(hand, BUILDING_COSTS.road), true);
  assert.equal(canAffordCost(hand, BUILDING_COSTS.settlement), false);
});

test('createInitialGameState (quick) sets up valid board, bank invariant, robber on desert, and opaque card IDs', () => {
  const state = createInitialGameState({ setupMode: 'quick' });
  assert.equal(state.turnNumber, 1);
  assert.equal(state.turnPhase, 'awaiting_roll');
  assert.equal(getActivePlayer(state), 'red');
  assert.equal(getViewingPlayer(state), 'red');

  const desertTile = state.tiles.find((t) => t.resource === 'desert');
  assert.ok(desertTile);
  assert.equal(state.robberTileId, desertTile.id);

  // Each player starts with 2 settlements and 2 roads
  for (const p of state.playerOrder) {
    const pBuildings = Object.values(state.buildings).filter((b) => b.playerId === p);
    const pRoads = Object.values(state.roads).filter((r) => r.playerId === p);
    assert.equal(pBuildings.length, 2);
    assert.equal(pRoads.length, 2);
  }

  // Bank + hands == 19 per resource
  for (const res of BASE_RESOURCES) {
    let inHands = 0;
    for (const p of state.playerOrder) {
      inHands += state.hands[p].filter((c) => c.resource === res).length;
    }
    assert.equal(state.bank[res] + inHands, 19);
  }

  assertNoResourceNamesInCardIds(state);
});

test('setupMode manual enforces snake draft, incident setup_road restriction, and 2nd-settlement-only resources', () => {
  let state = createInitialGameState({ setupMode: 'manual' });
  assert.equal(state.turnPhase, 'setup_settlement');
  assert.equal(state.setupStepIndex, 0);
  assert.equal(getActivePlayer(state), 'red');

  const expectedDraftOrder: PlayerId[] = [
    'red', 'blue', 'orange', 'white',
    'white', 'orange', 'blue', 'red',
  ];

  for (let step = 0; step < 8; step++) {
    const player = expectedDraftOrder[step];
    assert.equal(getActivePlayer(state), player);
    assert.equal(state.turnPhase, 'setup_settlement');

    const targets = getValidBuildTargets(state, player);
    const vertexId = Array.from(targets.settlementVertices)[0];
    assert.ok(vertexId, `step ${step} should have valid settlement vertex`);

    const sRes = placeSetupSettlement(state, vertexId);
    assert.equal(sRes.ok, true);
    state = sRes.state;
    assert.equal(state.turnPhase, 'setup_road');
    assert.equal(state.setupLastSettlementVertexId, vertexId);

    // First settlement (step < 4) must grant 0 resources; second settlement (step >= 4) grants adjacent non-desert resources
    const vertex = state.graph.vertices.get(vertexId)!;
    const expectedNonDesert = vertex.adjacentTileIds.filter((tId) => {
      const tile = state.tiles.find((t) => t.id === tId);
      return tile && tile.resource !== 'desert';
    }).length;

    if (step < 4) {
      assert.equal(state.hands[player].length, 0, `first settlement for ${player} must grant 0 cards`);
    } else {
      assert.equal(
        state.hands[player].length,
        expectedNonDesert,
        `second settlement for ${player} must grant ${expectedNonDesert} adjacent resources`
      );
    }

    // setup_road MUST reject an edge not incident to setupLastSettlementVertexId
    const incidentEdges = new Set(vertex.adjacentEdgeIds);
    const nonIncidentEdge = Array.from(state.graph.edges.keys()).find(
      (eId) => !incidentEdges.has(eId) && !state.roads[eId]
    );
    assert.ok(nonIncidentEdge);
    const badRoad = placeSetupRoad(state, nonIncidentEdge);
    assert.equal(badRoad.ok, false, 'setup_road must reject edges not incident to last settlement');

    const roadTargets = getValidBuildTargets(state, player);
    assert.ok(roadTargets.roadEdges.size > 0);
    for (const eId of roadTargets.roadEdges) {
      assert.equal(incidentEdges.has(eId), true, 'valid setup road edges must be incident to last settlement');
    }

    const chosenEdge = Array.from(roadTargets.roadEdges)[0];
    const rRes = placeSetupRoad(state, chosenEdge);
    assert.equal(rRes.ok, true);
    state = rRes.state;
  }

  assert.equal(state.turnNumber, 1);
  assert.equal(state.turnPhase, 'awaiting_roll');
  assert.equal(getActivePlayer(state), 'red');
});

test('awaiting_roll blocks build/buy/trade/endTurn; Knight before roll returns to awaiting_roll', () => {
  let state = createInitialGameState({ setupMode: 'quick' });
  const red = getActivePlayer(state);
  assert.equal(state.turnPhase, 'awaiting_roll');

  // Give red abundant resources and a pre-bought Knight card from turn 0
  state = {
    ...state,
    hands: {
      ...state.hands,
      [red]: makeHand(['wood', 'wood', 'wood', 'brick', 'brick', 'sheep', 'wheat', 'ore', 'ore', 'ore']),
    },
    devInventories: {
      ...state.devInventories,
      [red]: [{ id: 'dc-knight-pre', type: 'knight', boughtOnTurn: 0, played: false }],
    },
  };

  // Check action-phase targets on an action copy, then verify awaiting_roll rejects all of them
  const actionState: GameState = { ...state, turnPhase: 'action' };
  const validTargets = getValidBuildTargets(actionState, red);
  const roadEdge = Array.from(validTargets.roadEdges)[0];
  const settVertex = Array.from(validTargets.settlementVertices)[0];
  const cityVertex = Object.values(state.buildings).find(
    (b) => b.playerId === red && b.type === 'settlement'
  )!.vertexId;

  // All action-phase operations blocked during awaiting_roll
  assert.equal(buildRoad(state, roadEdge).ok, false);
  assert.equal(buildSettlement(state, settVertex).ok, false);
  assert.equal(upgradeCity(state, cityVertex).ok, false);
  assert.equal(buyDevCard(state).ok, false);
  assert.equal(tradeWithBank(state, 'wood', 'ore').ok, false);
  assert.equal(endTurn(state).ok, false);

  // Playing Knight BEFORE roll enters robber_move with robberReturnPhase = 'awaiting_roll'
  const kRes = playDevCard(state, 'dc-knight-pre');
  assert.equal(kRes.ok, true);
  assert.equal(kRes.state.turnPhase, 'robber_move');
  assert.equal(kRes.state.robberReturnPhase, 'awaiting_roll');
  assert.equal(kRes.state.playedKnights[red], 1);

  const targetTile = kRes.state.tiles.find((t) => {
    if (t.id === kRes.state.robberTileId) return false;
    const adjOpponents = Array.from(kRes.state.graph.vertices.values()).filter(
      (v) =>
        v.adjacentTileIds.includes(t.id) &&
        kRes.state.buildings[v.id] &&
        kRes.state.buildings[v.id].playerId !== red
    );
    return adjOpponents.length === 0;
  }) ?? kRes.state.tiles.find((t) => t.id !== kRes.state.robberTileId)!;

  const afterMove = moveRobber(kRes.state, targetTile.id);
  assert.equal(afterMove.ok, true);
  let cur = afterMove.state;
  if (cur.turnPhase === 'robber_steal') {
    const target = cur.selectedStealTarget ?? cur.stealEligibleTargets[0];
    if (!cur.selectedStealTarget) {
      cur = selectStealTarget(cur, target).state;
    }
    cur = stealCardAtIndex(cur, red, target, 0).state;
  }

  // Must return to awaiting_roll so roll cannot be skipped
  assert.equal(cur.turnPhase, 'awaiting_roll');
  assert.equal(endTurn(cur).ok, false);
});

test('non-7 roll distributes +1 settlement, +2 city, 0 on robbed tile, and enforces bank scarcity rules', () => {
  let state = createInitialGameState({ setupMode: 'quick' });
  const emptyHands = { red: [], blue: [], orange: [], white: [] };
  const resetBank = { ...INITIAL_BANK };

  const woodTile = state.tiles.find((t) => t.resource === 'wood' && t.numberToken !== null)!;
  const brickTile = state.tiles.find(
    (t) => t.resource === 'brick' && t.numberToken !== null && t.numberToken !== woodTile.numberToken
  )!;

  const noExtraNumberMatch = (v: { adjacentTileIds: string[] }, allowedTileId: string, token1: number, token2: number) =>
    v.adjacentTileIds.every((tId) => {
      if (tId === allowedTileId) return true;
      const t = state.tiles.find((x) => x.id === tId);
      return t?.numberToken !== token1 && t?.numberToken !== token2;
    });

  const woodVertex = Array.from(state.graph.vertices.values()).find(
    (v) =>
      v.adjacentTileIds.includes(woodTile.id) &&
      noExtraNumberMatch(v, woodTile.id, woodTile.numberToken!, brickTile.numberToken!)
  )!;
  const woodVertex2 = Array.from(state.graph.vertices.values()).find(
    (v) =>
      v.adjacentTileIds.includes(woodTile.id) &&
      v.id !== woodVertex.id &&
      !woodVertex.adjacentVertexIds.includes(v.id) &&
      noExtraNumberMatch(v, woodTile.id, woodTile.numberToken!, brickTile.numberToken!)
  )!;
  // Choose a brickVertex that does NOT touch any other tile with brickTile.numberToken
  const brickVertex = Array.from(state.graph.vertices.values()).find(
    (v) =>
      v.adjacentTileIds.includes(brickTile.id) &&
      !v.adjacentTileIds.includes(woodTile.id) &&
      noExtraNumberMatch(v, brickTile.id, brickTile.numberToken!, woodTile.numberToken!)
  )!;

  state = {
    ...state,
    hands: emptyHands,
    bank: resetBank,
    buildings: {
      [woodVertex.id]: { vertexId: woodVertex.id, playerId: 'red', type: 'settlement' },
      [woodVertex2.id]: { vertexId: woodVertex2.id, playerId: 'blue', type: 'city' },
      [brickVertex.id]: { vertexId: brickVertex.id, playerId: 'orange', type: 'settlement' },
    },
    robberTileId: brickTile.id,
  };

  // Distribution on woodTile's number -> red gets +1 wood, blue gets +2 wood
  const afterWood = distributeResourcesForRoll(state, woodTile.numberToken!);
  assert.equal(afterWood.hands.red.filter((c) => c.resource === 'wood').length, 1);
  assert.equal(afterWood.hands.blue.filter((c) => c.resource === 'wood').length, 2);
  assert.equal(afterWood.bank.wood, 16);

  // Robbed brickTile produces 0
  const afterRobbed = distributeResourcesForRoll(afterWood, brickTile.numberToken!);
  assert.equal(afterRobbed.hands.orange.filter((c) => c.resource === 'brick').length, 0);
  assert.equal(afterRobbed.bank.brick, 19);

  // Bank scarcity: 2 players demand total 3 wood when bank only has 2 -> 0 distributed to both!
  const scarceTwoPlayers: GameState = {
    ...state,
    bank: { ...resetBank, wood: 2 },
  };
  const afterScarce2 = distributeResourcesForRoll(scarceTwoPlayers, woodTile.numberToken!);
  assert.equal(afterScarce2.hands.red.filter((c) => c.resource === 'wood').length, 0);
  assert.equal(afterScarce2.hands.blue.filter((c) => c.resource === 'wood').length, 0);
  assert.equal(afterScarce2.bank.wood, 2);

  // Bank scarcity: single player demands 2 (city) when bank only has 1 -> receives remaining 1
  const singleDemanderState: GameState = {
    ...state,
    buildings: {
      [woodVertex2.id]: { vertexId: woodVertex2.id, playerId: 'blue', type: 'city' },
    },
    bank: { ...resetBank, wood: 1 },
  };
  const afterScarce1 = distributeResourcesForRoll(singleDemanderState, woodTile.numberToken!);
  assert.equal(afterScarce1.hands.blue.filter((c) => c.resource === 'wood').length, 1);
  assert.equal(afterScarce1.bank.wood, 0);
});

test('roll 7 triggers robber_discard (floor(n/2)), blocks same-tile robber move, and computes steal targets', () => {
  let state = createInitialGameState({ setupMode: 'quick' });

  const targetTile = state.tiles.find((t) => t.id !== state.robberTileId && t.resource !== 'desert')!;
  const tileVertices = Array.from(state.graph.vertices.values()).filter((v) =>
    v.adjacentTileIds.includes(targetTile.id)
  );
  const vBlue = tileVertices[0];
  const vOrange = tileVertices.find(
    (v) => v.id !== vBlue.id && !vBlue.adjacentVertexIds.includes(v.id)
  )!;
  const vWhite = tileVertices.find(
    (v) =>
      v.id !== vBlue.id &&
      v.id !== vOrange.id &&
      !vBlue.adjacentVertexIds.includes(v.id) &&
      !vOrange.adjacentVertexIds.includes(v.id)
  )!;

  state = {
    ...state,
    buildings: {
      [vBlue.id]: { vertexId: vBlue.id, playerId: 'blue', type: 'settlement' },
      [vOrange.id]: { vertexId: vOrange.id, playerId: 'orange', type: 'settlement' },
      [vWhite.id]: { vertexId: vWhite.id, playerId: 'white', type: 'settlement' },
    },
    hands: {
      red: makeHand(['wood', 'brick', 'sheep', 'wheat', 'ore', 'wood', 'brick', 'sheep', 'wheat'], 100), // 9 -> discard 4
      blue: makeHand(['ore', 'wheat', 'wood', 'brick', 'sheep', 'ore', 'wheat'], 200), // 7 -> no discard
      orange: makeHand(['wood', 'wood', 'brick', 'brick', 'sheep', 'sheep', 'wheat', 'wheat'], 300), // 8 -> discard 4
      white: [], // 0 cards -> not eligible steal target despite adjacent settlement
    },
  };

  const begun = beginRollDice(state, [3, 4]);
  assert.equal(begun.ok, true);
  const resolved = resolveDiceRoll(begun.state);
  assert.equal(resolved.ok, true);
  state = resolved.state;

  assert.equal(state.turnPhase, 'robber_discard');
  assert.deepEqual(
    state.discardQueue.map((d) => ({ playerId: d.playerId, requiredCount: d.requiredCount })),
    [
      { playerId: 'red', requiredCount: 4 },
      { playerId: 'orange', requiredCount: 4 },
    ]
  );

  // Viewing player must be the discarding player
  assert.equal(getViewingPlayer(state), 'red');

  // Wrong count rejected
  assert.equal(submitDiscard(state, 'red', [0]).ok, false);
  // Wrong player rejected
  assert.equal(submitDiscard(state, 'orange', [0, 1, 2, 3]).ok, false);

  // Red discards indices 0, 2, 4, 6 -> remaining cards preserve relative order
  const redKeepIds = [1, 3, 5, 7, 8].map((i) => state.hands.red[i].id);
  const d1 = submitDiscard(state, 'red', [0, 2, 4, 6]);
  assert.equal(d1.ok, true);
  state = d1.state;
  assert.deepEqual(state.hands.red.map((c) => c.id), redKeepIds);

  // Now orange's turn to discard; viewing player switches to orange
  assert.equal(state.turnPhase, 'robber_discard');
  assert.equal(getViewingPlayer(state), 'orange');

  const d2 = submitDiscard(state, 'orange', [0, 1, 2, 3]);
  assert.equal(d2.ok, true);
  state = d2.state;

  assert.equal(state.turnPhase, 'robber_move');
  assert.equal(getViewingPlayer(state), 'red');

  // Moving robber onto current robberTileId must be blocked
  assert.equal(moveRobber(state, state.robberTileId).ok, false);

  // Move robber to targetTile -> eligible steal targets are blue and orange (NOT white with 0 cards, NOT red)
  const moved = moveRobber(state, targetTile.id);
  assert.equal(moved.ok, true);
  state = moved.state;
  assert.equal(state.robberTileId, targetTile.id);
  assert.equal(state.turnPhase, 'robber_steal');
  assert.deepEqual([...state.stealEligibleTargets].sort(), ['blue', 'orange']);
});

test('reorderHandCard updates order and persists across draws, discards, and turn transitions', () => {
  let state = createInitialGameState({ setupMode: 'quick' });
  state = {
    ...state,
    hands: {
      ...state.hands,
      red: makeHand(['wood', 'brick', 'sheep', 'wheat', 'ore', 'wood', 'brick', 'sheep'], 500), // 8 cards
    },
  };

  // Move index 4 ('ore') to index 1
  const r1 = reorderHandCard(state, 'red', 4, 1);
  assert.equal(r1.ok, true);
  state = r1.state;
  assert.deepEqual(
    state.hands.red.map((c) => c.resource),
    ['wood', 'ore', 'brick', 'sheep', 'wheat', 'wood', 'brick', 'sheep']
  );
  const savedOrderIds = state.hands.red.map((c) => c.id);

  // Roll non-7 and endTurn around the table back to red
  state = rollNon7ActionPhase(state);
  for (const expected of ['blue', 'orange', 'white', 'red'] as PlayerId[]) {
    const et = endTurn(state);
    assert.equal(et.ok, true);
    state = et.state;
    assert.equal(getActivePlayer(state), expected);
    if (expected !== 'red') {
      state = rollNon7ActionPhase(state);
    }
  }

  // Reordered prefix persists across turn transitions (even if rolls distributed new cards)
  assert.deepEqual(
    state.hands.red.slice(0, savedOrderIds.length).map((c) => c.id),
    savedOrderIds
  );

  // Roll 7 on red's turn -> discard trailing requiredCount cards from red -> remaining prefix preserves exact customized order
  const r7 = resolveDiceRoll(beginRollDice(state, [3, 4]).state);
  assert.equal(r7.ok, true);
  state = r7.state;
  assert.equal(state.turnPhase, 'robber_discard');
  if (state.discardQueue[0].playerId === 'red') {
    const req = state.discardQueue[0].requiredCount;
    const keepCount = state.hands.red.length - req;
    const expectedKept = state.hands.red.slice(0, keepCount).map((c) => c.id);
    const discardIndices = Array.from({ length: req }, (_, i) => keepCount + i);
    const disc = submitDiscard(state, 'red', discardIndices);
    assert.equal(disc.ok, true);
    state = disc.state;
    assert.deepEqual(state.hands.red.map((c) => c.id), expectedKept);
  }

  // Subsequent distribution appends without re-sorting existing cards
  const preDrawIds = state.hands.red.map((c) => c.id);
  const redSettlement = Object.values(state.buildings).find((b) => b.playerId === 'red')!;
  const redAdjTile = state.tiles.find(
    (t) =>
      state.graph.vertices.get(redSettlement.vertexId)!.adjacentTileIds.includes(t.id) &&
      t.numberToken !== null &&
      t.id !== state.robberTileId
  );
  if (redAdjTile && redAdjTile.numberToken !== null) {
    state = distributeResourcesForRoll(state, redAdjTile.numberToken);
    assert.deepEqual(
      state.hands.red.slice(0, preDrawIds.length).map((c) => c.id),
      preDrawIds
    );
  }
});

test('getStealPreviewView leaks zero resource types or IDs; stealCardAtIndex transfers exact k-th card', () => {
  let state = createInitialGameState({ setupMode: 'quick' });
  const targetTile = state.tiles.find((t) => t.id !== state.robberTileId && t.resource !== 'desert')!;
  const vBlue = Array.from(state.graph.vertices.values()).find((v) =>
    v.adjacentTileIds.includes(targetTile.id)
  )!;

  state = {
    ...state,
    turnPhase: 'robber_move',
    robberReturnPhase: 'action',
    buildings: {
      [vBlue.id]: { vertexId: vBlue.id, playerId: 'blue', type: 'settlement' },
    },
    hands: {
      ...state.hands,
      red: makeHand(['wood'], 700),
      blue: makeHand(['ore', 'wheat', 'brick', 'sheep'], 800),
    },
  };

  // Blue reorders hand before steal: move index 3 ('sheep') to 0 -> ['sheep', 'ore', 'wheat', 'brick']
  state = reorderHandCard(state, 'blue', 3, 0).state;
  const blueOrderedSnapshot = [...state.hands.blue];

  const moved = moveRobber(state, targetTile.id);
  assert.equal(moved.ok, true);
  state = moved.state;
  assert.equal(state.turnPhase, 'robber_steal');

  const preview = getStealPreviewView(state, 'blue');
  assert.equal(preview.targetPlayerId, 'blue');
  assert.equal(preview.cardCount, 4);
  assert.deepEqual(preview.slots, [{ index: 0 }, { index: 1 }, { index: 2 }, { index: 3 }]);

  // Strict zero-leak check on preview object
  const serialized = JSON.stringify(preview).toLowerCase();
  for (const word of ['wood', 'brick', 'sheep', 'wheat', 'ore', 'rc-test']) {
    assert.equal(serialized.includes(word), false, `StealPreview leaked "${word}"`);
  }
  for (const slot of preview.slots) {
    assert.deepEqual(Object.keys(slot), ['index']);
  }

  // Steal exact card at index 2 ('wheat', id 'rc-test-802')
  const stolenRes = stealCardAtIndex(state, 'red', 'blue', 2);
  assert.equal(stolenRes.ok, true);
  state = stolenRes.state;

  assert.equal(state.turnPhase, 'action');
  assert.equal(state.hands.red.length, 2);
  assert.equal(state.hands.red[1].id, blueOrderedSnapshot[2].id);
  assert.equal(state.hands.red[1].resource, 'wheat');
  assert.deepEqual(
    state.hands.blue.map((c) => c.id),
    [blueOrderedSnapshot[0].id, blueOrderedSnapshot[1].id, blueOrderedSnapshot[3].id]
  );
  assert.deepEqual(state.lastStolenEvent, {
    stealerId: 'red',
    targetId: 'blue',
    cardIndex: 2,
  });
});

test('PIECE_LIMITS enforced (5 settlements, 4 cities, 15 roads) and city upgrade frees 1 settlement', () => {
  let state = createInitialGameState({ setupMode: 'quick' });
  state = rollNon7ActionPhase(state);
  const red = 'red';

  const chosenSettlements: string[] = [];
  for (const v of state.graph.vertices.values()) {
    const blocked =
      chosenSettlements.includes(v.id) ||
      v.adjacentVertexIds.some((adj) => chosenSettlements.includes(adj));
    if (!blocked) {
      chosenSettlements.push(v.id);
      if (chosenSettlements.length === 5) break;
    }
  }
  assert.equal(chosenSettlements.length, 5);

  const buildings: GameState['buildings'] = {};
  for (const vId of chosenSettlements) {
    buildings[vId] = { vertexId: vId, playerId: red, type: 'settlement' };
  }

  state = {
    ...state,
    buildings,
    roads: {},
    hands: {
      ...state.hands,
      [red]: makeHand([
        'wood', 'brick', 'sheep', 'wheat',
        'wood', 'brick', 'sheep', 'wheat',
        'wheat', 'wheat', 'ore', 'ore', 'ore',
      ]),
    },
  };

  // At 5 settlements: valid settlement targets empty & buildSettlement fails
  const targetsAt5 = getValidBuildTargets(state, red);
  assert.equal(targetsAt5.settlementVertices.size, 0);
  const anyEmptyVertex = Array.from(state.graph.vertices.keys()).find((id) => !state.buildings[id])!;
  assert.equal(buildSettlement(state, anyEmptyVertex).ok, false);

  // Upgrade 1 settlement to city -> frees 1 settlement piece!
  const upg = upgradeCity(state, chosenSettlements[0]);
  assert.equal(upg.ok, true);
  state = upg.state;

  const targetsAfterCity = getValidBuildTargets(state, red);
  assert.ok(targetsAfterCity.settlementVertices.size > 0, 'upgrading to city must free a settlement slot');
  const nextSettVertex = Array.from(targetsAfterCity.settlementVertices)[0];
  assert.equal(buildSettlement(state, nextSettVertex).ok, true);

  // At 4 cities: valid city targets empty & upgradeCity fails
  const buildings4Cities: GameState['buildings'] = {
    [chosenSettlements[0]]: { vertexId: chosenSettlements[0], playerId: red, type: 'city' },
    [chosenSettlements[1]]: { vertexId: chosenSettlements[1], playerId: red, type: 'city' },
    [chosenSettlements[2]]: { vertexId: chosenSettlements[2], playerId: red, type: 'city' },
    [chosenSettlements[3]]: { vertexId: chosenSettlements[3], playerId: red, type: 'city' },
    [chosenSettlements[4]]: { vertexId: chosenSettlements[4], playerId: red, type: 'settlement' },
  };
  const state4Cities: GameState = { ...state, buildings: buildings4Cities };
  assert.equal(getValidBuildTargets(state4Cities, red).cityVertices.size, 0);
  assert.equal(upgradeCity(state4Cities, chosenSettlements[4]).ok, false);

  // At 15 roads: valid road targets empty & buildRoad fails
  const allEdges = Array.from(state.graph.edges.keys());
  const fifteenRoads: GameState['roads'] = {};
  for (let i = 0; i < 15; i++) {
    fifteenRoads[allEdges[i]] = { edgeId: allEdges[i], playerId: red };
  }
  const state15Roads: GameState = { ...state, roads: fifteenRoads };
  assert.equal(getValidBuildTargets(state15Roads, red).roadEdges.size, 0);
  assert.equal(buildRoad(state15Roads, allEdges[15]).ok, false);
});

test('Dev cards: same-turn block, 1/turn limit, VP secrecy & 10-VP auto-win, Knight/Largest Army, Road Building, Year of Plenty, Monopoly', () => {
  let state = createInitialGameState({ setupMode: 'quick' });
  state = rollNon7ActionPhase(state);
  const red = 'red';

  // 1. Buying a dev card sets boughtOnTurn = turnNumber and blocks playing non-VP card same turn
  state = {
    ...state,
    devDeck: ['year_of_plenty', 'monopoly', 'road_building', 'knight'],
    hands: {
      ...state.hands,
      [red]: makeHand(['sheep', 'wheat', 'ore', 'wood', 'brick']),
    },
  };
  const bought = buyDevCard(state);
  assert.equal(bought.ok, true);
  state = bought.state;
  const boughtCard = state.devInventories[red][state.devInventories[red].length - 1];
  assert.equal(boughtCard.boughtOnTurn, state.turnNumber);
  assert.equal(playDevCard(state, boughtCard.id, { resources: ['wood', 'brick'] }).ok, false);

  // 2. Next turn: 1 non-VP card per turn limit, Year of Plenty, Monopoly
  const prevTurnCards: DevCardInstance[] = [
    { id: 'dc-yop', type: 'year_of_plenty', boughtOnTurn: 0, played: false },
    { id: 'dc-mono', type: 'monopoly', boughtOnTurn: 0, played: false },
  ];
  state = {
    ...state,
    turnNumber: 2,
    playedDevCardThisTurn: false,
    devInventories: { ...state.devInventories, [red]: prevTurnCards },
    hands: {
      ...state.hands,
      [red]: makeHand(['wood']),
      blue: makeHand(['ore', 'wood', 'ore'], 2000),
      orange: makeHand(['wheat', 'ore'], 3000),
      white: makeHand(['sheep'], 4000),
    },
  };

  const yopRes = playDevCard(state, 'dc-yop', { resources: ['wheat', 'sheep'] });
  assert.equal(yopRes.ok, true);
  state = yopRes.state;
  assert.equal(state.playedDevCardThisTurn, true);
  assert.equal(countResourcesInHand(state.hands[red]).wheat, 1);
  assert.equal(countResourcesInHand(state.hands[red]).sheep, 1);

  // Second non-VP card in same turn blocked
  assert.equal(playDevCard(state, 'dc-mono', { monopolyResource: 'ore' }).ok, false);

  // Reset playedDevCardThisTurn (simulate next turn) and play Monopoly on 'ore'
  state = { ...state, turnNumber: 3, playedDevCardThisTurn: false };
  const monoRes = playDevCard(state, 'dc-mono', { monopolyResource: 'ore' });
  assert.equal(monoRes.ok, true);
  state = monoRes.state;
  assert.equal(countResourcesInHand(state.hands[red]).ore, 3);
  assert.deepEqual(state.hands.blue.map((c) => c.resource), ['wood']);
  assert.deepEqual(state.hands.orange.map((c) => c.resource), ['wheat']);

  // 3. Road Building: grants up to 2 free roads; clears freeRoadsRemaining cleanly if 0 valid edges remain
  const rbState: GameState = {
    ...state,
    playedDevCardThisTurn: false,
    devInventories: {
      ...state.devInventories,
      [red]: [{ id: 'dc-rb', type: 'road_building', boughtOnTurn: 0, played: false }],
    },
  };
  const rbPlay = playDevCard(rbState, 'dc-rb');
  assert.equal(rbPlay.ok, true);
  assert.equal(rbPlay.state.freeRoadsRemaining, 2);
  const edge1 = Array.from(getValidBuildTargets(rbPlay.state, red).roadEdges)[0];
  const r1 = buildRoad(rbPlay.state, edge1);
  assert.equal(r1.ok, true);
  assert.equal(r1.state.freeRoadsRemaining, 1);
  assert.equal(r1.state.hands[red].length, rbState.hands[red].length);

  // Road Building with 14 existing roads only grants 1 free road (respects PIECE_LIMITS.roads = 15)
  const allEdges = Array.from(state.graph.edges.keys());
  const fourteenRoads: GameState['roads'] = {};
  for (let i = 0; i < 14; i++) {
    fourteenRoads[allEdges[i]] = { edgeId: allEdges[i], playerId: red };
  }
  const rbLimitState: GameState = {
    ...rbState,
    roads: fourteenRoads,
  };
  const rbLimitPlay = playDevCard(rbLimitState, 'dc-rb');
  assert.equal(rbLimitPlay.ok, true);
  assert.equal(rbLimitPlay.state.freeRoadsRemaining, 1);

  // 4. Knight -> Largest Army at >= 3, tie retention, strict surpass
  const knightState: GameState = {
    ...state,
    turnPhase: 'action',
    playedDevCardThisTurn: false,
    playedKnights: { red: 2, blue: 0, orange: 0, white: 0 },
    largestArmyPlayer: null,
    largestArmySize: 0,
    devInventories: {
      ...state.devInventories,
      [red]: [{ id: 'dc-k3', type: 'knight', boughtOnTurn: 0, played: false }],
    },
  };
  const k3 = playDevCard(knightState, 'dc-k3');
  assert.equal(k3.ok, true);
  assert.equal(k3.state.playedKnights.red, 3);
  assert.equal(k3.state.largestArmyPlayer, 'red');
  assert.equal(k3.state.largestArmySize, 3);

  // 5. Victory Point card secrecy & 10-VP auto-win on owner's turn
  const vList = Array.from(state.graph.vertices.keys());
  const vpState8Public: GameState = {
    ...state,
    turnPhase: 'action',
    buildings: {
      [vList[0]]: { vertexId: vList[0], playerId: red, type: 'city' },
      [vList[5]]: { vertexId: vList[5], playerId: red, type: 'city' },
      [vList[10]]: { vertexId: vList[10], playerId: red, type: 'city' }, // 6 public + 2 longestRoad = 8 public VP
    },
    longestRoadPlayer: 'red',
    longestRoadLength: 5,
    largestArmyPlayer: null,
    largestArmySize: 0,
    devDeck: ['victory_point', 'victory_point'],
    devInventories: {
      ...state.devInventories,
      [red]: [{ id: 'dc-vp-1', type: 'victory_point', boughtOnTurn: 0, played: false }],
    },
    hands: {
      ...state.hands,
      [red]: makeHand(['sheep', 'wheat', 'ore']),
    },
  };
  const preSummaries = getPublicPlayerSummaries(vpState8Public);
  const redPre = preSummaries.find((s) => s.playerId === red)!;
  assert.equal(redPre.publicVp, 8);
  assert.equal(redPre.totalVpForOwner, 9);
  assert.equal(playDevCard(vpState8Public, 'dc-vp-1').ok, false, 'victory_point cannot be manually played');

  // Buying a 2nd VP card brings totalVpForOwner to 10 -> auto-win on owner's turn while publicVp remains 8!
  const winBuy = buyDevCard(vpState8Public);
  assert.equal(winBuy.ok, true);
  assert.equal(winBuy.state.turnPhase, 'game_over');
  assert.equal(winBuy.state.winnerId, red);
  const postRed = getPublicPlayerSummaries(winBuy.state).find((s) => s.playerId === red)!;
  assert.equal(postRed.publicVp, 8);
  assert.equal(postRed.totalVpForOwner, 10);
});

test('tradeWithBank and getPlayerTradeRatio enforce 4:1, 3:1, and 2:1 harbor ratios', () => {
  let state = createInitialGameState({ setupMode: 'quick' });
  state = rollNon7ActionPhase(state);
  const red = 'red';

  const harbor31 = state.harbors.find((h) => h.ratio === '3:1')!;
  const harbor21Wheat = state.harbors.find((h) => h.ratio === '2:1' && h.resource === 'wheat')!;
  const v31 = getHarborVertexIds(harbor31, state.graph);
  const v21Wheat = getHarborVertexIds(harbor21Wheat, state.graph);
  assert.equal(v31.length, 2);
  assert.equal(v21Wheat.length, 2);

  const allHarborVerts = new Set(
    state.harbors.flatMap((h) => getHarborVertexIds(h, state.graph))
  );
  const inlandVertex = Array.from(state.graph.vertices.keys()).find((id) => !allHarborVerts.has(id))!;

  // Baseline 4:1
  const state41: GameState = {
    ...state,
    buildings: {
      [inlandVertex]: { vertexId: inlandVertex, playerId: red, type: 'settlement' },
    },
    hands: {
      ...state.hands,
      [red]: makeHand(['wood', 'wood', 'wood', 'wood', 'ore'], 9000),
    },
  };
  assert.equal(getPlayerTradeRatio(state41, red, 'wood'), 4);
  assert.equal(tradeWithBank(state41, 'wood', 'wood').ok, false);
  assert.equal(tradeWithBank(state41, 'ore', 'brick').ok, false);

  const traded41 = tradeWithBank(state41, 'wood', 'brick');
  assert.equal(traded41.ok, true);
  assert.deepEqual(traded41.state.hands[red].map((c) => c.resource), ['ore', 'brick']);
  assert.equal(traded41.state.bank.wood, state41.bank.wood + 4);
  assert.equal(traded41.state.bank.brick, state41.bank.brick - 1);

  // 3:1 harbor reduces all resource ratios to 3
  const state31: GameState = {
    ...state41,
    buildings: {
      [v31[0]]: { vertexId: v31[0], playerId: red, type: 'settlement' },
    },
  };
  for (const res of BASE_RESOURCES) {
    assert.equal(getPlayerTradeRatio(state31, red, res), 3);
  }
  const traded31 = tradeWithBank(state31, 'wood', 'sheep');
  assert.equal(traded31.ok, true);
  assert.deepEqual(traded31.state.hands[red].map((c) => c.resource), ['wood', 'ore', 'sheep']);

  // 2:1 wheat harbor reduces wheat to 2 while keeping wood at 4
  const state21: GameState = {
    ...state41,
    buildings: {
      [v21Wheat[0]]: { vertexId: v21Wheat[0], playerId: red, type: 'settlement' },
    },
    hands: {
      ...state.hands,
      [red]: makeHand(['wheat', 'wheat', 'wood'], 9100),
    },
  };
  assert.equal(getPlayerTradeRatio(state21, red, 'wheat'), 2);
  assert.equal(getPlayerTradeRatio(state21, red, 'wood'), 4);
  const traded21 = tradeWithBank(state21, 'wheat', 'ore');
  assert.equal(traded21.ok, true);
  assert.deepEqual(traded21.state.hands[red].map((c) => c.resource), ['wood', 'ore']);
});
