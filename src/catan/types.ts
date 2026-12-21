export type ResourceType =
  | 'wood'
  | 'brick'
  | 'sheep'
  | 'wheat'
  | 'ore'
  | 'desert';

export interface HexTileData {
  id: string;
  q: number;
  r: number;
  resource: ResourceType;
  numberToken: number | null;
  seed: number;
}

export interface HarborData {
  id: string;
  q: number;
  r: number;
  edgeDirection: number; // 0..5 pointing inward toward the island
  ratio: '3:1' | '2:1';
  resource?: Exclude<ResourceType, 'desert'>;
}

export interface ResourceMeta {
  nameZh: string;
  terrainZh: string;
  nameEn: string;
  terrainEn: string;
  accentColor: string;
  topColor: number;
  cliffColor: number;
  icon: string;
  description: string;
}

export const RESOURCE_META: Record<ResourceType, ResourceMeta> = {
  wood: {
    nameZh: '木材',
    terrainZh: '森林',
    nameEn: 'Lumber',
    terrainEn: 'Forest',
    accentColor: '#3a7d44',
    topColor: 0x3f7a44,
    cliffColor: 0x6b533b,
    icon: '🌲',
    description: '茂密的松林，产出用于修建道路与定居点的木材。',
  },
  brick: {
    nameZh: '砖块',
    terrainZh: '丘陵',
    nameEn: 'Brick',
    terrainEn: 'Hills',
    accentColor: '#c9643b',
    topColor: 0xc26c43,
    cliffColor: 0x7d4c36,
    icon: '🧱',
    description: '红土丘陵，产出烧制砖块所需的优质黏土。',
  },
  sheep: {
    nameZh: '羊毛',
    terrainZh: '牧场',
    nameEn: 'Wool',
    terrainEn: 'Pasture',
    accentColor: '#7cb342',
    topColor: 0x8bc34a,
    cliffColor: 0x7a6548,
    icon: '🐑',
    description: '青翠的草原牧场，成群绵羊提供柔软羊毛。',
  },
  wheat: {
    nameZh: '小麦',
    terrainZh: '农田',
    nameEn: 'Grain',
    terrainEn: 'Fields',
    accentColor: '#e0a92b',
    topColor: 0xe9c44c,
    cliffColor: 0x866b47,
    icon: '🌾',
    description: '金黄色的丰收麦田，维系村庄与城市发展的粮食来源。',
  },
  ore: {
    nameZh: '矿石',
    terrainZh: '山脉',
    nameEn: 'Ore',
    terrainEn: 'Mountains',
    accentColor: '#788496',
    topColor: 0x7a838f,
    cliffColor: 0x565c66,
    icon: '⛰️',
    description: '险峻的雪顶矿山，蕴藏升级城市与招募骑士的珍贵矿石。',
  },
  desert: {
    nameZh: '无产出',
    terrainZh: '沙漠',
    nameEn: 'None',
    terrainEn: 'Desert',
    accentColor: '#d9bc7a',
    topColor: 0xdfc181,
    cliffColor: 0x997d52,
    icon: '🏜️',
    description: '炽热的荒漠，没有资源产出，也是强盗初始盘踞之地。',
  },
};

export function getTokenPips(num: number | null): number {
  if (num === null) return 0;
  return 6 - Math.abs(7 - num);
}

export type PlayerId = 'red' | 'blue' | 'orange' | 'white';

export type BuildMode = 'inspect' | 'settlement' | 'city' | 'road';

export type BuildingType = 'settlement' | 'city';

export interface PlayerMeta {
  id: PlayerId;
  nameZh: string;
  colorHex: string;
  colorNum: number;
}

export const PLAYERS: PlayerMeta[] = [
  { id: 'red', nameZh: '红方', colorHex: '#e04f43', colorNum: 0xd9483b },
  { id: 'blue', nameZh: '蓝方', colorHex: '#3b82f6', colorNum: 0x2f76e6 },
  { id: 'orange', nameZh: '橙方', colorHex: '#f59e0b', colorNum: 0xe68a19 },
  { id: 'white', nameZh: '白方', colorHex: '#e5e7eb', colorNum: 0xe8e4dc },
];

export const PLAYER_MAP: Record<PlayerId, PlayerMeta> = {
  red: PLAYERS[0],
  blue: PLAYERS[1],
  orange: PLAYERS[2],
  white: PLAYERS[3],
};

export interface BoardVertex {
  id: string;
  x: number;
  z: number;
  adjacentVertexIds: string[];
  adjacentEdgeIds: string[];
  adjacentTileIds: string[];
}

export interface BoardEdge {
  id: string;
  v1: string;
  v2: string;
  midX: number;
  midZ: number;
  angle: number;
  length: number;
}

export interface BoardGraph {
  vertices: Map<string, BoardVertex>;
  edges: Map<string, BoardEdge>;
}

export interface PlacedBuilding {
  vertexId: string;
  playerId: PlayerId;
  type: BuildingType;
}

export interface PlacedRoad {
  edgeId: string;
  playerId: PlayerId;
}

export type BuildAction =
  | { kind: 'settlement'; vertexId: string; playerId: PlayerId }
  | { kind: 'city'; vertexId: string; playerId: PlayerId }
  | { kind: 'road'; edgeId: string; playerId: PlayerId };

export type BaseResourceType = Exclude<ResourceType, 'desert'>;

export type DevCardType =
  | 'knight'
  | 'road_building'
  | 'year_of_plenty'
  | 'monopoly'
  | 'victory_point';

export interface ResourceCardInstance {
  id: string;
  resource: BaseResourceType;
}

export interface DevCardInstance {
  id: string;
  type: DevCardType;
  boughtOnTurn: number;
  played: boolean;
}

export type ResourceCost = Partial<Record<BaseResourceType, number>>;

export type BuildableKey = 'road' | 'settlement' | 'city' | 'dev_card';

export type SetupMode = 'quick' | 'manual';

export type TurnPhase =
  | 'setup_settlement'
  | 'setup_road'
  | 'awaiting_roll'
  | 'rolling'
  | 'robber_discard'
  | 'robber_move'
  | 'robber_steal'
  | 'action'
  | 'game_over';

export interface DiceRollResult {
  die1: number;
  die2: number;
  sum: number;
  turnNumber: number;
  rollerId: PlayerId;
}

export interface PendingDiscardEntry {
  playerId: PlayerId;
  requiredCount: number;
}

export interface PublicPlayerSummary {
  playerId: PlayerId;
  isActiveTurn: boolean;
  publicVp: number;
  totalVpForOwner: number;
  settlements: number;
  cities: number;
  roads: number;
  longestRoadLength: number;
  hasLongestRoad: boolean;
  playedKnights: number;
  hasLargestArmy: boolean;
  resourceCount: number;
  devCardCount: number;
}

export interface StealTargetPreview {
  targetPlayerId: PlayerId;
  cardCount: number;
  slots: ReadonlyArray<{ index: number }>;
}

