import {
  BaseResourceType,
  BuildableKey,
  DevCardType,
  ResourceCardInstance,
  ResourceCost,
} from './types';

export const BASE_RESOURCES: readonly BaseResourceType[] = [
  'wood',
  'brick',
  'sheep',
  'wheat',
  'ore',
] as const;

export const BUILDING_COSTS: Record<BuildableKey, ResourceCost> = {
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city: { wheat: 2, ore: 3 },
  dev_card: { sheep: 1, wheat: 1, ore: 1 },
};

export const INITIAL_BANK: Record<BaseResourceType, number> = {
  wood: 19,
  brick: 19,
  sheep: 19,
  wheat: 19,
  ore: 19,
};

export const DEV_CARD_COMPOSITION: Record<DevCardType, number> = {
  knight: 14,
  victory_point: 5,
  road_building: 2,
  year_of_plenty: 2,
  monopoly: 2,
};

export const PIECE_LIMITS = {
  settlements: 5,
  cities: 4,
  roads: 15,
} as const;

export const WINNING_VP = 10;

export function countResourcesInHand(
  hand: readonly ResourceCardInstance[]
): Record<BaseResourceType, number> {
  const counts: Record<BaseResourceType, number> = {
    wood: 0,
    brick: 0,
    sheep: 0,
    wheat: 0,
    ore: 0,
  };
  for (const card of hand) {
    counts[card.resource] += 1;
  }
  return counts;
}

export function canAffordCost(
  hand: readonly ResourceCardInstance[],
  cost: ResourceCost
): boolean {
  const counts = countResourcesInHand(hand);
  for (const res of BASE_RESOURCES) {
    const needed = cost[res] ?? 0;
    if (counts[res] < needed) {
      return false;
    }
  }
  return true;
}
