import {
  axialToWorld,
  generateCatanBoard,
  getStandardHarbors,
  HEX_RADIUS,
} from './boardGenerator';
import {
  buildBoardGraph,
  getValidCityVertices,
  getValidRoadEdges,
  getValidSettlementVertices,
} from './boardGraph';
import {
  computeAllLongestRoads,
  resolveLongestRoadHolder,
} from './longestRoad';
import {
  BASE_RESOURCES,
  BUILDING_COSTS,
  canAffordCost,
  countResourcesInHand,
  DEV_CARD_COMPOSITION,
  INITIAL_BANK,
  PIECE_LIMITS,
  WINNING_VP,
} from './rules';
import {
  BaseResourceType,
  BoardGraph,
  DevCardInstance,
  DevCardType,
  DiceRollResult,
  getTokenPips,
  HarborData,
  HexTileData,
  PendingDiscardEntry,
  PlacedBuilding,
  PlacedRoad,
  PlayerId,
  PublicPlayerSummary,
  ResourceCardInstance,
  ResourceCost,
  SetupMode,
  StealTargetPreview,
  TurnPhase,
} from './types';

export interface GameState {
  tiles: HexTileData[];
  harbors: HarborData[];
  graph: BoardGraph;
  buildings: Record<string, PlacedBuilding>;
  roads: Record<string, PlacedRoad>;
  playerOrder: PlayerId[];
  currentPlayerIndex: number;
  turnNumber: number;
  turnPhase: TurnPhase;
  setupMode: SetupMode;
  setupStepIndex: number;
  setupLastSettlementVertexId: string | null;
  hands: Record<PlayerId, ResourceCardInstance[]>;
  devInventories: Record<PlayerId, DevCardInstance[]>;
  bank: Record<BaseResourceType, number>;
  devDeck: DevCardType[];
  nextCardSeq: number;
  lastRoll: DiceRollResult | null;
  pendingRollDice: [number, number] | null;
  robberTileId: string;
  robberReturnPhase: 'awaiting_roll' | 'action';
  discardQueue: PendingDiscardEntry[];
  stealEligibleTargets: PlayerId[];
  selectedStealTarget: PlayerId | null;
  playedKnights: Record<PlayerId, number>;
  longestRoadPlayer: PlayerId | null;
  longestRoadLength: number;
  largestArmyPlayer: PlayerId | null;
  largestArmySize: number;
  playedDevCardThisTurn: boolean;
  freeRoadsRemaining: number;
  winnerId: PlayerId | null;
  lastDistributionLog: Array<{
    playerId: PlayerId;
    resource: BaseResourceType;
    count: number;
  }>;
  lastStolenEvent: {
    stealerId: PlayerId;
    targetId: PlayerId;
    cardIndex: number;
  } | null;
}

export type EngineResult =
  | { ok: true; state: GameState }
  | { ok: false; reason: string; state: GameState };

const DEFAULT_PLAYER_ORDER: PlayerId[] = ['red', 'blue', 'orange', 'white'];
const SNAKE_DRAFT_ORDER: readonly number[] = [0, 1, 2, 3, 3, 2, 1, 0];

const AXIAL_DIRECTIONS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

function ok(state: GameState): EngineResult {
  return { ok: true, state };
}

function fail(state: GameState, reason: string): EngineResult {
  return { ok: false, reason, state };
}

function createShuffledDevDeck(rng: () => number): DevCardType[] {
  const deck: DevCardType[] = [];
  const types: DevCardType[] = [
    'knight',
    'victory_point',
    'road_building',
    'year_of_plenty',
    'monopoly',
  ];
  for (const t of types) {
    const count = DEV_CARD_COMPOSITION[t];
    for (let i = 0; i < count; i++) {
      deck.push(t);
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function mintResourceCard(
  nextCardSeq: number,
  resource: BaseResourceType
): { card: ResourceCardInstance; nextCardSeq: number } {
  return {
    card: {
      id: `rc-${nextCardSeq}`,
      resource,
    },
    nextCardSeq: nextCardSeq + 1,
  };
}

function spendFromHand(
  hand: readonly ResourceCardInstance[],
  bank: Record<BaseResourceType, number>,
  cost: ResourceCost
): {
  nextHand: ResourceCardInstance[];
  nextBank: Record<BaseResourceType, number>;
} {
  const remainingToSpend: Record<BaseResourceType, number> = {
    wood: cost.wood ?? 0,
    brick: cost.brick ?? 0,
    sheep: cost.sheep ?? 0,
    wheat: cost.wheat ?? 0,
    ore: cost.ore ?? 0,
  };
  const nextBank = { ...bank };
  const nextHand: ResourceCardInstance[] = [];

  for (const card of hand) {
    if (remainingToSpend[card.resource] > 0) {
      remainingToSpend[card.resource] -= 1;
      nextBank[card.resource] += 1;
    } else {
      nextHand.push(card);
    }
  }

  return { nextHand, nextBank };
}

function countPlayerPieces(
  buildings: Record<string, PlacedBuilding>,
  roads: Record<string, PlacedRoad>,
  playerId: PlayerId
): { settlements: number; cities: number; roads: number } {
  let settlements = 0;
  let cities = 0;
  let roadCount = 0;

  for (const b of Object.values(buildings)) {
    if (b.playerId !== playerId) continue;
    if (b.type === 'settlement') settlements += 1;
    else if (b.type === 'city') cities += 1;
  }

  for (const r of Object.values(roads)) {
    if (r.playerId === playerId) roadCount += 1;
  }

  return { settlements, cities, roads: roadCount };
}

function recomputeLongestRoad(state: GameState): GameState {
  const lengths = computeAllLongestRoads(
    state.graph,
    state.buildings,
    state.roads,
    state.playerOrder
  );
  const { holder, length } = resolveLongestRoadHolder(
    lengths,
    state.longestRoadPlayer
  );
  if (
    holder === state.longestRoadPlayer &&
    length === state.longestRoadLength
  ) {
    return state;
  }
  return {
    ...state,
    longestRoadPlayer: holder,
    longestRoadLength: length,
  };
}

function computeTotalVpForPlayer(state: GameState, playerId: PlayerId): number {
  const counts = countPlayerPieces(state.buildings, state.roads, playerId);
  const publicVp =
    counts.settlements * 1 +
    counts.cities * 2 +
    (state.longestRoadPlayer === playerId ? 2 : 0) +
    (state.largestArmyPlayer === playerId ? 2 : 0);
  const vpCards = state.devInventories[playerId].filter(
    (c) => c.type === 'victory_point'
  ).length;
  return publicVp + vpCards;
}

function checkVictoryForActivePlayer(state: GameState): GameState {
  const activePlayer = getActivePlayer(state);
  const totalVp = computeTotalVpForPlayer(state, activePlayer);
  if (totalVp >= WINNING_VP) {
    return {
      ...state,
      winnerId: activePlayer,
      turnPhase: 'game_over',
      freeRoadsRemaining: 0,
    };
  }
  return state;
}

function grantInitialSettlementResources(
  graph: BoardGraph,
  tilesById: Map<string, HexTileData>,
  vertexId: string,
  hand: ResourceCardInstance[],
  bank: Record<BaseResourceType, number>,
  nextCardSeq: number
): {
  nextHand: ResourceCardInstance[];
  nextBank: Record<BaseResourceType, number>;
  nextCardSeq: number;
} {
  const vertex = graph.vertices.get(vertexId);
  if (!vertex) {
    return { nextHand: hand, nextBank: bank, nextCardSeq };
  }

  const nextHand = [...hand];
  const nextBank = { ...bank };
  let seq = nextCardSeq;

  for (const tileId of vertex.adjacentTileIds) {
    const tile = tilesById.get(tileId);
    if (!tile || tile.resource === 'desert') continue;
    const res = tile.resource;
    if (nextBank[res] > 0) {
      nextBank[res] -= 1;
      const minted = mintResourceCard(seq, res);
      nextHand.push(minted.card);
      seq = minted.nextCardSeq;
    }
  }

  return { nextHand, nextBank, nextCardSeq: seq };
}

function chooseQuickSetupVertex(
  graph: BoardGraph,
  buildings: Record<string, PlacedBuilding>,
  tilesById: Map<string, HexTileData>,
  rng: () => number
): string | null {
  const valid = Array.from(getValidSettlementVertices(graph, buildings));
  if (valid.length === 0) return null;

  const scored = valid.map((vId) => {
    const vertex = graph.vertices.get(vId)!;
    let numberedCount = 0;
    let totalPips = 0;
    for (const tileId of vertex.adjacentTileIds) {
      const tile = tilesById.get(tileId);
      if (tile && tile.resource !== 'desert' && tile.numberToken !== null) {
        numberedCount += 1;
        totalPips += getTokenPips(tile.numberToken);
      }
    }
    return {
      vId,
      hasNumbered: numberedCount > 0 ? 1 : 0,
      totalPips,
      adjTileCount: vertex.adjacentTileIds.length,
      jitter: rng(),
    };
  });

  scored.sort((a, b) => {
    if (b.hasNumbered !== a.hasNumbered) return b.hasNumbered - a.hasNumbered;
    if (b.totalPips !== a.totalPips) return b.totalPips - a.totalPips;
    if (b.adjTileCount !== a.adjTileCount) {
      return b.adjTileCount - a.adjTileCount;
    }
    return a.jitter - b.jitter;
  });

  return scored[0].vId;
}

function chooseQuickSetupRoad(
  graph: BoardGraph,
  roads: Record<string, PlacedRoad>,
  settlementVertexId: string,
  rng: () => number
): string | null {
  const vertex = graph.vertices.get(settlementVertexId);
  if (!vertex) return null;
  const openEdges = vertex.adjacentEdgeIds.filter((eId) => !roads[eId]);
  if (openEdges.length === 0) return null;
  const idx = Math.min(openEdges.length - 1, Math.floor(rng() * openEdges.length));
  return openEdges[idx];
}

export function createInitialGameState(options?: {
  setupMode?: SetupMode;
  tiles?: HexTileData[];
  harbors?: HarborData[];
  rng?: () => number;
}): GameState {
  const setupMode: SetupMode = options?.setupMode ?? 'quick';
  const rng = options?.rng ?? Math.random;
  const tiles = options?.tiles
    ? options.tiles.map((t) => ({ ...t }))
    : generateCatanBoard();
  const harbors = options?.harbors
    ? options.harbors.map((h) => ({ ...h }))
    : getStandardHarbors();
  const graph = buildBoardGraph(tiles);
  const tilesById = new Map(tiles.map((t) => [t.id, t]));
  const desertTile = tiles.find((t) => t.resource === 'desert');
  const robberTileId = desertTile?.id ?? tiles[0]?.id ?? 'hex-0-0';

  const playerOrder: PlayerId[] = [...DEFAULT_PLAYER_ORDER];
  const hands: Record<PlayerId, ResourceCardInstance[]> = {
    red: [],
    blue: [],
    orange: [],
    white: [],
  };
  const devInventories: Record<PlayerId, DevCardInstance[]> = {
    red: [],
    blue: [],
    orange: [],
    white: [],
  };
  let bank: Record<BaseResourceType, number> = { ...INITIAL_BANK };
  const devDeck = createShuffledDevDeck(rng);
  const buildings: Record<string, PlacedBuilding> = {};
  const roads: Record<string, PlacedRoad> = {};
  let nextCardSeq = 1;

  if (setupMode === 'quick') {
    for (let step = 0; step < SNAKE_DRAFT_ORDER.length; step++) {
      const playerId = playerOrder[SNAKE_DRAFT_ORDER[step]];
      const vertexId = chooseQuickSetupVertex(graph, buildings, tilesById, rng);
      if (!vertexId) break;

      buildings[vertexId] = {
        vertexId,
        playerId,
        type: 'settlement',
      };

      if (step >= 4) {
        const granted = grantInitialSettlementResources(
          graph,
          tilesById,
          vertexId,
          hands[playerId],
          bank,
          nextCardSeq
        );
        hands[playerId] = granted.nextHand;
        bank = granted.nextBank;
        nextCardSeq = granted.nextCardSeq;
      }

      const roadEdgeId = chooseQuickSetupRoad(graph, roads, vertexId, rng);
      if (roadEdgeId) {
        roads[roadEdgeId] = {
          edgeId: roadEdgeId,
          playerId,
        };
      }
    }
  }

  const baseState: GameState = {
    tiles,
    harbors,
    graph,
    buildings,
    roads,
    playerOrder,
    currentPlayerIndex: setupMode === 'quick' ? 0 : SNAKE_DRAFT_ORDER[0],
    turnNumber: setupMode === 'quick' ? 1 : 0,
    turnPhase: setupMode === 'quick' ? 'awaiting_roll' : 'setup_settlement',
    setupMode,
    setupStepIndex: setupMode === 'quick' ? SNAKE_DRAFT_ORDER.length : 0,
    setupLastSettlementVertexId: null,
    hands,
    devInventories,
    bank,
    devDeck,
    nextCardSeq,
    lastRoll: null,
    pendingRollDice: null,
    robberTileId,
    robberReturnPhase: 'action',
    discardQueue: [],
    stealEligibleTargets: [],
    selectedStealTarget: null,
    playedKnights: {
      red: 0,
      blue: 0,
      orange: 0,
      white: 0,
    },
    longestRoadPlayer: null,
    longestRoadLength: 0,
    largestArmyPlayer: null,
    largestArmySize: 0,
    playedDevCardThisTurn: false,
    freeRoadsRemaining: 0,
    winnerId: null,
    lastDistributionLog: [],
    lastStolenEvent: null,
  };

  return recomputeLongestRoad(baseState);
}

export function getActivePlayer(state: GameState): PlayerId {
  return state.playerOrder[state.currentPlayerIndex];
}

export function getViewingPlayer(state: GameState): PlayerId {
  if (state.turnPhase === 'robber_discard' && state.discardQueue.length > 0) {
    return state.discardQueue[0].playerId;
  }
  return getActivePlayer(state);
}

export function getHarborVertexIds(
  harbor: HarborData,
  graph: BoardGraph
): string[] {
  const dir = AXIAL_DIRECTIONS[harbor.edgeDirection] ?? [0, 0];
  const lq = harbor.q + dir[0];
  const lr = harbor.r + dir[1];
  const landTileId = `hex-${lq}-${lr}`;
  const harborWorld = axialToWorld(harbor.q, harbor.r, HEX_RADIUS);

  const candidates = Array.from(graph.vertices.values()).filter((v) =>
    v.adjacentTileIds.includes(landTileId)
  );

  candidates.sort((a, b) => {
    const da = (a.x - harborWorld.x) ** 2 + (a.z - harborWorld.z) ** 2;
    const db = (b.x - harborWorld.x) ** 2 + (b.z - harborWorld.z) ** 2;
    return da - db;
  });

  return candidates.slice(0, 2).map((v) => v.id);
}

export function getPlayerTradeRatio(
  state: GameState,
  playerId: PlayerId,
  giveResource: BaseResourceType
): 2 | 3 | 4 {
  let best: 2 | 3 | 4 = 4;

  for (const harbor of state.harbors) {
    const vIds = getHarborVertexIds(harbor, state.graph);
    const ownsHarbor = vIds.some(
      (vId) => state.buildings[vId]?.playerId === playerId
    );
    if (!ownsHarbor) continue;

    if (harbor.ratio === '2:1' && harbor.resource === giveResource) {
      return 2;
    }
    if (harbor.ratio === '3:1') {
      best = 3;
    }
  }

  return best;
}

export function getValidBuildTargets(
  state: GameState,
  playerId?: PlayerId
): {
  settlementVertices: Set<string>;
  cityVertices: Set<string>;
  roadEdges: Set<string>;
} {
  const targetPlayer = playerId ?? getActivePlayer(state);
  const empty = () => ({
    settlementVertices: new Set<string>(),
    cityVertices: new Set<string>(),
    roadEdges: new Set<string>(),
  });

  if (state.turnPhase === 'setup_settlement') {
    if (targetPlayer !== getActivePlayer(state)) return empty();
    return {
      settlementVertices: getValidSettlementVertices(state.graph, state.buildings),
      cityVertices: new Set<string>(),
      roadEdges: new Set<string>(),
    };
  }

  if (state.turnPhase === 'setup_road') {
    if (
      targetPlayer !== getActivePlayer(state) ||
      !state.setupLastSettlementVertexId
    ) {
      return empty();
    }
    const vertex = state.graph.vertices.get(state.setupLastSettlementVertexId);
    const roadEdges = new Set<string>();
    if (vertex) {
      for (const eId of vertex.adjacentEdgeIds) {
        if (!state.roads[eId]) {
          roadEdges.add(eId);
        }
      }
    }
    return {
      settlementVertices: new Set<string>(),
      cityVertices: new Set<string>(),
      roadEdges,
    };
  }

  if (state.turnPhase !== 'action') {
    return empty();
  }

  const counts = countPlayerPieces(
    state.buildings,
    state.roads,
    targetPlayer
  );
  const settlementsRemaining = PIECE_LIMITS.settlements - counts.settlements;
  const citiesRemaining = PIECE_LIMITS.cities - counts.cities;
  const roadsRemaining = PIECE_LIMITS.roads - counts.roads;

  if (state.freeRoadsRemaining > 0) {
    if (targetPlayer !== getActivePlayer(state)) return empty();
    return {
      settlementVertices: new Set<string>(),
      cityVertices: new Set<string>(),
      roadEdges:
        roadsRemaining > 0
          ? getValidRoadEdges(
              state.graph,
              state.buildings,
              state.roads,
              targetPlayer
            )
          : new Set<string>(),
    };
  }

  return {
    settlementVertices:
      settlementsRemaining > 0
        ? getValidSettlementVertices(state.graph, state.buildings)
        : new Set<string>(),
    cityVertices:
      citiesRemaining > 0
        ? getValidCityVertices(state.buildings, targetPlayer)
        : new Set<string>(),
    roadEdges:
      roadsRemaining > 0
        ? getValidRoadEdges(
            state.graph,
            state.buildings,
            state.roads,
            targetPlayer
          )
        : new Set<string>(),
  };
}

export function getPublicPlayerSummaries(
  state: GameState
): PublicPlayerSummary[] {
  const longestRoads = computeAllLongestRoads(
    state.graph,
    state.buildings,
    state.roads,
    state.playerOrder
  );
  const activePlayer = getActivePlayer(state);

  return state.playerOrder.map((playerId) => {
    const counts = countPlayerPieces(state.buildings, state.roads, playerId);
    const hasLongestRoad = state.longestRoadPlayer === playerId;
    const hasLargestArmy = state.largestArmyPlayer === playerId;
    const publicVp =
      counts.settlements * 1 +
      counts.cities * 2 +
      (hasLongestRoad ? 2 : 0) +
      (hasLargestArmy ? 2 : 0);
    const vpCardCount = state.devInventories[playerId].filter(
      (c) => c.type === 'victory_point'
    ).length;
    const devCardCount = state.devInventories[playerId].filter(
      (c) => !c.played
    ).length;

    return {
      playerId,
      isActiveTurn:
        playerId === activePlayer && state.turnPhase !== 'game_over',
      publicVp,
      totalVpForOwner: publicVp + vpCardCount,
      settlements: counts.settlements,
      cities: counts.cities,
      roads: counts.roads,
      longestRoadLength: longestRoads[playerId] ?? 0,
      hasLongestRoad,
      playedKnights: state.playedKnights[playerId] ?? 0,
      hasLargestArmy,
      resourceCount: state.hands[playerId].length,
      devCardCount,
    };
  });
}

export function getStealPreviewView(
  state: GameState,
  targetPlayerId: PlayerId
): StealTargetPreview {
  const cardCount = state.hands[targetPlayerId]?.length ?? 0;
  const slots: Array<{ index: number }> = [];
  for (let i = 0; i < cardCount; i++) {
    slots.push({ index: i });
  }
  return {
    targetPlayerId,
    cardCount,
    slots,
  };
}

export function placeSetupSettlement(
  state: GameState,
  vertexId: string
): EngineResult {
  if (state.turnPhase !== 'setup_settlement') {
    return fail(state, 'not_setup_settlement');
  }

  const valid = getValidSettlementVertices(state.graph, state.buildings);
  if (!valid.has(vertexId)) {
    return fail(state, 'invalid_settlement_vertex');
  }

  const activePlayer = getActivePlayer(state);
  const nextBuildings: Record<string, PlacedBuilding> = {
    ...state.buildings,
    [vertexId]: {
      vertexId,
      playerId: activePlayer,
      type: 'settlement',
    },
  };

  let nextHands = state.hands;
  let nextBank = state.bank;
  let nextCardSeq = state.nextCardSeq;

  if (state.setupStepIndex >= 4) {
    const tilesById = new Map(state.tiles.map((t) => [t.id, t]));
    const granted = grantInitialSettlementResources(
      state.graph,
      tilesById,
      vertexId,
      state.hands[activePlayer],
      state.bank,
      state.nextCardSeq
    );
    nextHands = {
      ...state.hands,
      [activePlayer]: granted.nextHand,
    };
    nextBank = granted.nextBank;
    nextCardSeq = granted.nextCardSeq;
  }

  return ok({
    ...state,
    buildings: nextBuildings,
    hands: nextHands,
    bank: nextBank,
    nextCardSeq,
    setupLastSettlementVertexId: vertexId,
    turnPhase: 'setup_road',
  });
}

export function placeSetupRoad(
  state: GameState,
  edgeId: string
): EngineResult {
  if (
    state.turnPhase !== 'setup_road' ||
    state.setupLastSettlementVertexId === null
  ) {
    return fail(state, 'not_setup_road');
  }

  const edge = state.graph.edges.get(edgeId);
  if (!edge || state.roads[edgeId]) {
    return fail(state, 'invalid_setup_road_edge');
  }

  if (
    edge.v1 !== state.setupLastSettlementVertexId &&
    edge.v2 !== state.setupLastSettlementVertexId
  ) {
    return fail(state, 'setup_road_must_connect_to_last_settlement');
  }

  const activePlayer = getActivePlayer(state);
  const nextRoads: Record<string, PlacedRoad> = {
    ...state.roads,
    [edgeId]: {
      edgeId,
      playerId: activePlayer,
    },
  };

  const nextStep = state.setupStepIndex + 1;
  const setupComplete = nextStep >= SNAKE_DRAFT_ORDER.length;

  const updated = recomputeLongestRoad({
    ...state,
    roads: nextRoads,
    setupStepIndex: nextStep,
    setupLastSettlementVertexId: null,
    currentPlayerIndex: setupComplete ? 0 : SNAKE_DRAFT_ORDER[nextStep],
    turnNumber: setupComplete ? 1 : state.turnNumber,
    turnPhase: setupComplete ? 'awaiting_roll' : 'setup_settlement',
  });

  return ok(updated);
}

export function beginRollDice(
  state: GameState,
  fixedDice?: [number, number],
  rng?: () => number
): EngineResult {
  if (state.turnPhase !== 'awaiting_roll') {
    return fail(state, 'not_awaiting_roll');
  }

  let die1: number;
  let die2: number;

  if (fixedDice) {
    [die1, die2] = fixedDice;
    if (
      !Number.isInteger(die1) ||
      !Number.isInteger(die2) ||
      die1 < 1 ||
      die1 > 6 ||
      die2 < 1 ||
      die2 > 6
    ) {
      return fail(state, 'invalid_dice');
    }
  } else {
    const r = rng ?? Math.random;
    die1 = Math.min(6, Math.max(1, Math.floor(r() * 6) + 1));
    die2 = Math.min(6, Math.max(1, Math.floor(r() * 6) + 1));
  }

  return ok({
    ...state,
    turnPhase: 'rolling',
    pendingRollDice: [die1, die2],
  });
}

export function distributeResourcesForRoll(
  state: GameState,
  sum: number
): GameState {
  const demand: Record<BaseResourceType, Record<PlayerId, number>> = {
    wood: { red: 0, blue: 0, orange: 0, white: 0 },
    brick: { red: 0, blue: 0, orange: 0, white: 0 },
    sheep: { red: 0, blue: 0, orange: 0, white: 0 },
    wheat: { red: 0, blue: 0, orange: 0, white: 0 },
    ore: { red: 0, blue: 0, orange: 0, white: 0 },
  };

  for (const tile of state.tiles) {
    if (
      tile.numberToken !== sum ||
      tile.resource === 'desert' ||
      tile.id === state.robberTileId
    ) {
      continue;
    }

    for (const vertex of state.graph.vertices.values()) {
      if (!vertex.adjacentTileIds.includes(tile.id)) continue;
      const building = state.buildings[vertex.id];
      if (!building) continue;
      const amount = building.type === 'city' ? 2 : 1;
      demand[tile.resource][building.playerId] += amount;
    }
  }

  const granted: Record<PlayerId, Partial<Record<BaseResourceType, number>>> = {
    red: {},
    blue: {},
    orange: {},
    white: {},
  };
  const nextBank = { ...state.bank };

  for (const res of BASE_RESOURCES) {
    const resDemand = demand[res];
    let totalDemand = 0;
    const demandingPlayers: PlayerId[] = [];

    for (const p of state.playerOrder) {
      if (resDemand[p] > 0) {
        totalDemand += resDemand[p];
        demandingPlayers.push(p);
      }
    }

    if (totalDemand === 0) continue;

    const available = nextBank[res];
    if (totalDemand <= available) {
      for (const p of demandingPlayers) {
        granted[p][res] = resDemand[p];
      }
      nextBank[res] = available - totalDemand;
    } else if (demandingPlayers.length === 1 && available > 0) {
      const onlyPlayer = demandingPlayers[0];
      granted[onlyPlayer][res] = available;
      nextBank[res] = 0;
    }
    // If >= 2 players demand more than available bank supply, grant 0 of this scarce resource
  }

  const nextHands: Record<PlayerId, ResourceCardInstance[]> = {
    red: [...state.hands.red],
    blue: [...state.hands.blue],
    orange: [...state.hands.orange],
    white: [...state.hands.white],
  };
  let nextCardSeq = state.nextCardSeq;
  const distributionLog: Array<{
    playerId: PlayerId;
    resource: BaseResourceType;
    count: number;
  }> = [];

  for (const p of state.playerOrder) {
    for (const res of BASE_RESOURCES) {
      const count = granted[p][res] ?? 0;
      if (count <= 0) continue;
      distributionLog.push({ playerId: p, resource: res, count });
      for (let i = 0; i < count; i++) {
        const minted = mintResourceCard(nextCardSeq, res);
        nextHands[p].push(minted.card);
        nextCardSeq = minted.nextCardSeq;
      }
    }
  }

  return {
    ...state,
    hands: nextHands,
    bank: nextBank,
    nextCardSeq,
    lastDistributionLog: distributionLog,
  };
}

export function resolveDiceRoll(state: GameState): EngineResult {
  if (state.turnPhase !== 'rolling' || state.pendingRollDice === null) {
    return fail(state, 'not_rolling');
  }

  const [die1, die2] = state.pendingRollDice;
  const sum = die1 + die2;
  const rollerId = getActivePlayer(state);
  const lastRoll: DiceRollResult = {
    die1,
    die2,
    sum,
    turnNumber: state.turnNumber,
    rollerId,
  };

  if (sum !== 7) {
    const distributed = distributeResourcesForRoll(
      {
        ...state,
        lastRoll,
        pendingRollDice: null,
      },
      sum
    );
    return ok({
      ...distributed,
      turnPhase: 'action',
    });
  }

  const discardQueue: PendingDiscardEntry[] = [];
  for (let offset = 0; offset < state.playerOrder.length; offset++) {
    const idx = (state.currentPlayerIndex + offset) % state.playerOrder.length;
    const pId = state.playerOrder[idx];
    const count = state.hands[pId].length;
    if (count > 7) {
      discardQueue.push({
        playerId: pId,
        requiredCount: Math.floor(count / 2),
      });
    }
  }

  return ok({
    ...state,
    lastRoll,
    pendingRollDice: null,
    discardQueue,
    robberReturnPhase: 'action',
    stealEligibleTargets: [],
    selectedStealTarget: null,
    lastDistributionLog: [],
    turnPhase: discardQueue.length > 0 ? 'robber_discard' : 'robber_move',
  });
}

export function submitDiscard(
  state: GameState,
  playerId: PlayerId,
  cardIndices: number[]
): EngineResult {
  if (state.turnPhase !== 'robber_discard' || state.discardQueue.length === 0) {
    return fail(state, 'not_robber_discard');
  }

  const front = state.discardQueue[0];
  if (front.playerId !== playerId) {
    return fail(state, 'wrong_discard_player');
  }

  const hand = state.hands[playerId];
  if (cardIndices.length !== front.requiredCount) {
    return fail(state, 'invalid_discard_count');
  }

  const indexSet = new Set<number>();
  for (const idx of cardIndices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= hand.length) {
      return fail(state, 'invalid_discard_indices');
    }
    if (indexSet.has(idx)) {
      return fail(state, 'duplicate_discard_index');
    }
    indexSet.add(idx);
  }

  const nextBank = { ...state.bank };
  const nextHand: ResourceCardInstance[] = [];
  hand.forEach((card, idx) => {
    if (indexSet.has(idx)) {
      nextBank[card.resource] += 1;
    } else {
      nextHand.push(card);
    }
  });

  const nextQueue = state.discardQueue.slice(1);
  return ok({
    ...state,
    hands: {
      ...state.hands,
      [playerId]: nextHand,
    },
    bank: nextBank,
    discardQueue: nextQueue,
    turnPhase: nextQueue.length > 0 ? 'robber_discard' : 'robber_move',
  });
}

export function moveRobber(state: GameState, tileId: string): EngineResult {
  if (state.turnPhase !== 'robber_move') {
    return fail(state, 'not_robber_move');
  }

  const tileExists = state.tiles.some((t) => t.id === tileId);
  if (!tileExists) {
    return fail(state, 'invalid_tile');
  }

  if (tileId === state.robberTileId) {
    return fail(state, 'must_move_robber_to_new_tile');
  }

  const activePlayer = getActivePlayer(state);
  const adjacentPlayers = new Set<PlayerId>();

  for (const vertex of state.graph.vertices.values()) {
    if (!vertex.adjacentTileIds.includes(tileId)) continue;
    const building = state.buildings[vertex.id];
    if (
      building &&
      building.playerId !== activePlayer &&
      state.hands[building.playerId].length > 0
    ) {
      adjacentPlayers.add(building.playerId);
    }
  }

  const stealEligibleTargets = state.playerOrder.filter((p) =>
    adjacentPlayers.has(p)
  );

  if (stealEligibleTargets.length === 0) {
    return ok({
      ...state,
      robberTileId: tileId,
      stealEligibleTargets: [],
      selectedStealTarget: null,
      lastStolenEvent: null,
      turnPhase: state.robberReturnPhase,
    });
  }

  return ok({
    ...state,
    robberTileId: tileId,
    stealEligibleTargets,
    selectedStealTarget:
      stealEligibleTargets.length === 1 ? stealEligibleTargets[0] : null,
    lastStolenEvent: null,
    turnPhase: 'robber_steal',
  });
}

export function selectStealTarget(
  state: GameState,
  targetPlayerId: PlayerId
): EngineResult {
  if (state.turnPhase !== 'robber_steal') {
    return fail(state, 'not_robber_steal');
  }

  if (!state.stealEligibleTargets.includes(targetPlayerId)) {
    return fail(state, 'invalid_steal_target');
  }

  return ok({
    ...state,
    selectedStealTarget: targetPlayerId,
  });
}

export function stealCardAtIndex(
  state: GameState,
  stealerId: PlayerId,
  targetId: PlayerId,
  cardIndex: number
): EngineResult {
  if (state.turnPhase !== 'robber_steal') {
    return fail(state, 'not_robber_steal');
  }

  const activePlayer = getActivePlayer(state);
  if (stealerId !== activePlayer) {
    return fail(state, 'wrong_stealer');
  }

  if (!state.stealEligibleTargets.includes(targetId)) {
    return fail(state, 'invalid_steal_target');
  }

  if (
    state.selectedStealTarget !== null &&
    state.selectedStealTarget !== targetId
  ) {
    return fail(state, 'steal_target_mismatch');
  }

  const targetHand = state.hands[targetId];
  if (
    !Number.isInteger(cardIndex) ||
    cardIndex < 0 ||
    cardIndex >= targetHand.length
  ) {
    return fail(state, 'invalid_card_index');
  }

  const nextTargetHand = [...targetHand];
  const [stolenCard] = nextTargetHand.splice(cardIndex, 1);
  const nextStealerHand = [...state.hands[stealerId], stolenCard];

  return ok({
    ...state,
    hands: {
      ...state.hands,
      [targetId]: nextTargetHand,
      [stealerId]: nextStealerHand,
    },
    stealEligibleTargets: [],
    selectedStealTarget: null,
    lastStolenEvent: {
      stealerId,
      targetId,
      cardIndex,
    },
    turnPhase: state.robberReturnPhase,
  });
}

export function reorderHandCard(
  state: GameState,
  playerId: PlayerId,
  fromIndex: number,
  toIndex: number
): EngineResult {
  const hand = state.hands[playerId];
  if (!hand) {
    return fail(state, 'invalid_player');
  }

  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    fromIndex >= hand.length ||
    toIndex < 0 ||
    toIndex >= hand.length
  ) {
    return fail(state, 'invalid_reorder_index');
  }

  const nextHand = [...hand];
  const [moved] = nextHand.splice(fromIndex, 1);
  nextHand.splice(toIndex, 0, moved);

  return ok({
    ...state,
    hands: {
      ...state.hands,
      [playerId]: nextHand,
    },
  });
}

export function buildSettlement(
  state: GameState,
  vertexId: string
): EngineResult {
  if (state.turnPhase !== 'action') {
    return fail(
      state,
      state.turnPhase === 'awaiting_roll'
        ? 'must_roll_first'
        : 'not_action_phase'
    );
  }

  if (state.freeRoadsRemaining > 0) {
    return fail(state, 'must_place_free_roads_first');
  }

  const activePlayer = getActivePlayer(state);
  const counts = countPlayerPieces(
    state.buildings,
    state.roads,
    activePlayer
  );
  if (counts.settlements >= PIECE_LIMITS.settlements) {
    return fail(state, 'no_settlement_pieces_remaining');
  }

  const valid = getValidSettlementVertices(state.graph, state.buildings);
  if (!valid.has(vertexId)) {
    return fail(state, 'invalid_settlement_vertex');
  }

  if (!canAffordCost(state.hands[activePlayer], BUILDING_COSTS.settlement)) {
    return fail(state, 'insufficient_resources');
  }

  const { nextHand, nextBank } = spendFromHand(
    state.hands[activePlayer],
    state.bank,
    BUILDING_COSTS.settlement
  );

  const nextState = recomputeLongestRoad({
    ...state,
    buildings: {
      ...state.buildings,
      [vertexId]: {
        vertexId,
        playerId: activePlayer,
        type: 'settlement',
      },
    },
    hands: {
      ...state.hands,
      [activePlayer]: nextHand,
    },
    bank: nextBank,
  });

  return ok(checkVictoryForActivePlayer(nextState));
}

export function upgradeCity(state: GameState, vertexId: string): EngineResult {
  if (state.turnPhase !== 'action') {
    return fail(
      state,
      state.turnPhase === 'awaiting_roll'
        ? 'must_roll_first'
        : 'not_action_phase'
    );
  }

  if (state.freeRoadsRemaining > 0) {
    return fail(state, 'must_place_free_roads_first');
  }

  const activePlayer = getActivePlayer(state);
  const counts = countPlayerPieces(
    state.buildings,
    state.roads,
    activePlayer
  );
  if (counts.cities >= PIECE_LIMITS.cities) {
    return fail(state, 'no_city_pieces_remaining');
  }

  const valid = getValidCityVertices(state.buildings, activePlayer);
  if (!valid.has(vertexId)) {
    return fail(state, 'invalid_city_vertex');
  }

  if (!canAffordCost(state.hands[activePlayer], BUILDING_COSTS.city)) {
    return fail(state, 'insufficient_resources');
  }

  const { nextHand, nextBank } = spendFromHand(
    state.hands[activePlayer],
    state.bank,
    BUILDING_COSTS.city
  );

  const nextState: GameState = {
    ...state,
    buildings: {
      ...state.buildings,
      [vertexId]: {
        vertexId,
        playerId: activePlayer,
        type: 'city',
      },
    },
    hands: {
      ...state.hands,
      [activePlayer]: nextHand,
    },
    bank: nextBank,
  };

  return ok(checkVictoryForActivePlayer(nextState));
}

export function buildRoad(state: GameState, edgeId: string): EngineResult {
  if (state.turnPhase !== 'action') {
    return fail(
      state,
      state.turnPhase === 'awaiting_roll'
        ? 'must_roll_first'
        : 'not_action_phase'
    );
  }

  const activePlayer = getActivePlayer(state);
  const counts = countPlayerPieces(
    state.buildings,
    state.roads,
    activePlayer
  );
  if (counts.roads >= PIECE_LIMITS.roads) {
    return fail(state, 'no_road_pieces_remaining');
  }

  const valid = getValidRoadEdges(
    state.graph,
    state.buildings,
    state.roads,
    activePlayer
  );
  if (!valid.has(edgeId)) {
    return fail(state, 'invalid_road_edge');
  }

  const isFree = state.freeRoadsRemaining > 0;
  let nextHands = state.hands;
  let nextBank = state.bank;

  if (!isFree) {
    if (!canAffordCost(state.hands[activePlayer], BUILDING_COSTS.road)) {
      return fail(state, 'insufficient_resources');
    }
    const spent = spendFromHand(
      state.hands[activePlayer],
      state.bank,
      BUILDING_COSTS.road
    );
    nextHands = {
      ...state.hands,
      [activePlayer]: spent.nextHand,
    };
    nextBank = spent.nextBank;
  }

  const nextRoads: Record<string, PlacedRoad> = {
    ...state.roads,
    [edgeId]: {
      edgeId,
      playerId: activePlayer,
    },
  };

  let nextFreeRoads = isFree ? state.freeRoadsRemaining - 1 : 0;
  if (nextFreeRoads > 0) {
    const remainingRoadPieces = PIECE_LIMITS.roads - (counts.roads + 1);
    const remainingValidEdges = getValidRoadEdges(
      state.graph,
      state.buildings,
      nextRoads,
      activePlayer
    );
    if (remainingRoadPieces <= 0 || remainingValidEdges.size === 0) {
      nextFreeRoads = 0;
    }
  }

  const nextState = recomputeLongestRoad({
    ...state,
    roads: nextRoads,
    hands: nextHands,
    bank: nextBank,
    freeRoadsRemaining: nextFreeRoads,
  });

  return ok(checkVictoryForActivePlayer(nextState));
}

export function buyDevCard(state: GameState): EngineResult {
  if (state.turnPhase !== 'action') {
    return fail(
      state,
      state.turnPhase === 'awaiting_roll'
        ? 'must_roll_first'
        : 'not_action_phase'
    );
  }

  if (state.freeRoadsRemaining > 0) {
    return fail(state, 'must_place_free_roads_first');
  }

  if (state.devDeck.length === 0) {
    return fail(state, 'dev_deck_empty');
  }

  const activePlayer = getActivePlayer(state);
  if (!canAffordCost(state.hands[activePlayer], BUILDING_COSTS.dev_card)) {
    return fail(state, 'insufficient_resources');
  }

  const { nextHand, nextBank } = spendFromHand(
    state.hands[activePlayer],
    state.bank,
    BUILDING_COSTS.dev_card
  );

  const [cardType, ...restDeck] = state.devDeck;
  const newCard: DevCardInstance = {
    id: `dc-${state.nextCardSeq}`,
    type: cardType,
    boughtOnTurn: state.turnNumber,
    played: false,
  };

  const nextState: GameState = {
    ...state,
    hands: {
      ...state.hands,
      [activePlayer]: nextHand,
    },
    bank: nextBank,
    devDeck: restDeck,
    nextCardSeq: state.nextCardSeq + 1,
    devInventories: {
      ...state.devInventories,
      [activePlayer]: [...state.devInventories[activePlayer], newCard],
    },
  };

  return ok(checkVictoryForActivePlayer(nextState));
}

export function playDevCard(
  state: GameState,
  cardId: string,
  params?: {
    resources?: [BaseResourceType, BaseResourceType];
    monopolyResource?: BaseResourceType;
  }
): EngineResult {
  if (state.freeRoadsRemaining > 0) {
    return fail(state, 'must_place_free_roads_first');
  }

  const activePlayer = getActivePlayer(state);
  const inventory = state.devInventories[activePlayer];
  const cardIdx = inventory.findIndex((c) => c.id === cardId);
  if (cardIdx === -1) {
    return fail(state, 'dev_card_not_found');
  }

  const card = inventory[cardIdx];
  if (card.played) {
    return fail(state, 'dev_card_already_played');
  }

  if (card.type === 'victory_point') {
    return fail(state, 'victory_point_card_cannot_be_played');
  }

  if (card.boughtOnTurn >= state.turnNumber) {
    return fail(state, 'cannot_play_dev_card_same_turn');
  }

  if (state.playedDevCardThisTurn) {
    return fail(state, 'already_played_dev_card_this_turn');
  }

  if (card.type === 'knight') {
    if (
      state.turnPhase !== 'awaiting_roll' &&
      state.turnPhase !== 'action'
    ) {
      return fail(state, 'cannot_play_knight_in_this_phase');
    }

    const nextInv = inventory.map((c, idx) =>
      idx === cardIdx ? { ...c, played: true } : c
    );
    const nextKnightCount = (state.playedKnights[activePlayer] ?? 0) + 1;
    const nextPlayedKnights = {
      ...state.playedKnights,
      [activePlayer]: nextKnightCount,
    };

    let nextLargestArmyPlayer = state.largestArmyPlayer;
    let nextLargestArmySize = state.largestArmySize;

    if (nextKnightCount >= 3) {
      if (nextLargestArmyPlayer === null) {
        nextLargestArmyPlayer = activePlayer;
        nextLargestArmySize = nextKnightCount;
      } else if (nextLargestArmyPlayer === activePlayer) {
        nextLargestArmySize = nextKnightCount;
      } else if (nextKnightCount > nextLargestArmySize) {
        nextLargestArmyPlayer = activePlayer;
        nextLargestArmySize = nextKnightCount;
      }
    }

    const robberReturnPhase: 'awaiting_roll' | 'action' =
      state.turnPhase === 'awaiting_roll' ? 'awaiting_roll' : 'action';

    const intermediate: GameState = {
      ...state,
      devInventories: {
        ...state.devInventories,
        [activePlayer]: nextInv,
      },
      playedKnights: nextPlayedKnights,
      largestArmyPlayer: nextLargestArmyPlayer,
      largestArmySize: nextLargestArmySize,
      playedDevCardThisTurn: true,
      robberReturnPhase,
      stealEligibleTargets: [],
      selectedStealTarget: null,
      turnPhase: 'robber_move',
    };

    return ok(checkVictoryForActivePlayer(intermediate));
  }

  if (state.turnPhase !== 'action') {
    return fail(
      state,
      state.turnPhase === 'awaiting_roll'
        ? 'must_roll_first'
        : 'not_action_phase'
    );
  }

  const nextInv = inventory.map((c, idx) =>
    idx === cardIdx ? { ...c, played: true } : c
  );

  if (card.type === 'road_building') {
    const counts = countPlayerPieces(
      state.buildings,
      state.roads,
      activePlayer
    );
    const roadsRemaining = Math.max(0, PIECE_LIMITS.roads - counts.roads);
    const validEdges = getValidRoadEdges(
      state.graph,
      state.buildings,
      state.roads,
      activePlayer
    );
    const freeRoads =
      validEdges.size === 0 || roadsRemaining === 0
        ? 0
        : Math.min(2, roadsRemaining);

    return ok({
      ...state,
      devInventories: {
        ...state.devInventories,
        [activePlayer]: nextInv,
      },
      playedDevCardThisTurn: true,
      freeRoadsRemaining: freeRoads,
    });
  }

  if (card.type === 'year_of_plenty') {
    if (!params?.resources || params.resources.length !== 2) {
      return fail(state, 'missing_year_of_plenty_resources');
    }
    const [r1, r2] = params.resources;
    const totalBank = BASE_RESOURCES.reduce((acc, r) => acc + state.bank[r], 0);

    if (totalBank >= 2) {
      if (r1 === r2 && state.bank[r1] < 2) {
        return fail(state, 'bank_insufficient_resource');
      }
      if (r1 !== r2 && (state.bank[r1] < 1 || state.bank[r2] < 1)) {
        return fail(state, 'bank_insufficient_resource');
      }
    }

    const nextBank = { ...state.bank };
    const nextHand = [...state.hands[activePlayer]];
    let nextCardSeq = state.nextCardSeq;
    let granted = 0;

    for (const res of [r1, r2]) {
      if (nextBank[res] > 0) {
        nextBank[res] -= 1;
        const minted = mintResourceCard(nextCardSeq, res);
        nextHand.push(minted.card);
        nextCardSeq = minted.nextCardSeq;
        granted += 1;
      }
    }

    if (totalBank === 0 || granted === 0) {
      return fail(state, 'insufficient_bank_supply');
    }

    return ok({
      ...state,
      hands: {
        ...state.hands,
        [activePlayer]: nextHand,
      },
      bank: nextBank,
      nextCardSeq,
      devInventories: {
        ...state.devInventories,
        [activePlayer]: nextInv,
      },
      playedDevCardThisTurn: true,
    });
  }

  if (card.type === 'monopoly') {
    if (!params?.monopolyResource) {
      return fail(state, 'missing_monopoly_resource');
    }
    const targetRes = params.monopolyResource;
    const nextHands: Record<PlayerId, ResourceCardInstance[]> = {
      red: [...state.hands.red],
      blue: [...state.hands.blue],
      orange: [...state.hands.orange],
      white: [...state.hands.white],
    };

    const stolenCards: ResourceCardInstance[] = [];
    for (const p of state.playerOrder) {
      if (p === activePlayer) continue;
      const remaining: ResourceCardInstance[] = [];
      for (const rc of state.hands[p]) {
        if (rc.resource === targetRes) {
          stolenCards.push(rc);
        } else {
          remaining.push(rc);
        }
      }
      nextHands[p] = remaining;
    }

    nextHands[activePlayer] = [...nextHands[activePlayer], ...stolenCards];

    return ok({
      ...state,
      hands: nextHands,
      devInventories: {
        ...state.devInventories,
        [activePlayer]: nextInv,
      },
      playedDevCardThisTurn: true,
    });
  }

  return fail(state, 'unsupported_dev_card');
}

export function tradeWithBank(
  state: GameState,
  giveResource: BaseResourceType,
  receiveResource: BaseResourceType
): EngineResult {
  if (state.turnPhase !== 'action') {
    return fail(
      state,
      state.turnPhase === 'awaiting_roll'
        ? 'must_roll_first'
        : 'not_action_phase'
    );
  }

  if (state.freeRoadsRemaining > 0) {
    return fail(state, 'must_place_free_roads_first');
  }

  if (giveResource === receiveResource) {
    return fail(state, 'cannot_trade_same_resource');
  }

  const activePlayer = getActivePlayer(state);
  const ratio = getPlayerTradeRatio(state, activePlayer, giveResource);
  const counts = countResourcesInHand(state.hands[activePlayer]);
  if (counts[giveResource] < ratio) {
    return fail(state, 'insufficient_resources');
  }

  if (state.bank[receiveResource] < 1) {
    return fail(state, 'bank_insufficient_resource');
  }

  const { nextHand, nextBank } = spendFromHand(
    state.hands[activePlayer],
    state.bank,
    { [giveResource]: ratio }
  );

  nextBank[receiveResource] -= 1;
  const minted = mintResourceCard(state.nextCardSeq, receiveResource);
  nextHand.push(minted.card);

  return ok({
    ...state,
    hands: {
      ...state.hands,
      [activePlayer]: nextHand,
    },
    bank: nextBank,
    nextCardSeq: minted.nextCardSeq,
  });
}

export function endTurn(state: GameState): EngineResult {
  if (state.turnPhase !== 'action') {
    return fail(
      state,
      state.turnPhase === 'awaiting_roll'
        ? 'must_roll_first'
        : 'not_action_phase'
    );
  }

  if (state.freeRoadsRemaining > 0) {
    return fail(state, 'must_place_free_roads_first');
  }

  const nextPlayerIndex =
    (state.currentPlayerIndex + 1) % state.playerOrder.length;

  const nextState: GameState = {
    ...state,
    currentPlayerIndex: nextPlayerIndex,
    turnNumber: state.turnNumber + 1,
    turnPhase: 'awaiting_roll',
    pendingRollDice: null,
    playedDevCardThisTurn: false,
    freeRoadsRemaining: 0,
    stealEligibleTargets: [],
    selectedStealTarget: null,
    lastDistributionLog: [],
    lastStolenEvent: null,
  };

  return ok(checkVictoryForActivePlayer(nextState));
}
