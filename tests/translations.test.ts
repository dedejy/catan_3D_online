import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LANGUAGE_OPTIONS,
  TRANSLATIONS,
  type LanguageCode,
  type TranslationPack,
} from '../src/i18n/translations.ts';

const EXPECTED_LANGUAGES: readonly LanguageCode[] = [
  'zh',
  'zh-TW',
  'en',
  'de',
  'fr',
  'it',
  'ru',
  'es',
  'pt',
  'ja',
  'ko',
  'ar',
  'hi',
  'tr',
  'nl',
  'pl',
  'vi',
  'th',
  'id',
  'sv',
];

const REQUIRED_STRING_KEYS: ReadonlyArray<
  Exclude<keyof TranslationPack, 'players' | 'hints' | 'terrains'>
> = [
  'title',
  'subtitle',
  'activePlayer',
  'shuffleMap',
  'resetCamera',
  'showNumbers',
  'hideNumbers',
  'autoRotate',
  'stopRotate',
  'modeInspect',
  'modeSettlement',
  'modeCity',
  'modeRoad',
  'undo',
  'clear',
  'coords',
  'resourceYield',
  'diceNumber',
  'probability',
  'robber',
  'rollDice',
  'rollingDice',
  'endTurn',
  'newGameQuick',
  'newGameManual',
  'turnNumberLabel',
  'phaseAwaitingRoll',
  'phaseRolling',
  'phaseRobberDiscard',
  'phaseRobberMove',
  'phaseRobberSteal',
  'phaseAction',
  'phaseSetupSettlement',
  'phaseSetupRoad',
  'phaseGameOver',
  'mustRollFirst',
  'winnerBanner',
  'diceContinue',
  'publicStatusTitle',
  'vpShort',
  'longestRoadBadge',
  'largestArmyBadge',
  'knightsShort',
  'cardsCountShort',
  'activeTurnBadge',
  'resourceHandTitle',
  'devCardsTitle',
  'resourceSummaryTitle',
  'emptyHand',
  'emptyDevCards',
  'moveLeft',
  'moveRight',
  'selectedCardLabel',
  'bankTradeTitle',
  'tradeGive',
  'tradeReceive',
  'tradeAction',
  'tradeRatioLabel',
  'buyDevCard',
  'playDevCard',
  'devKnight',
  'devRoadBuilding',
  'devYearOfPlenty',
  'devMonopoly',
  'devVictoryPoint',
  'devNewBadge',
  'devPlayedBadge',
  'chooseTwoResources',
  'chooseMonopolyResource',
  'confirmPlay',
  'cancelAction',
  'freeRoadsPrompt',
  'robberDiscardTitle',
  'robberDiscardHint',
  'confirmDiscard',
  'robberMoveBanner',
  'robberMoveSelectFallback',
  'robberStealTitle',
  'robberStealChooseTarget',
  'robberStealChooseCard',
  'cardBackSlotLabel',
  'stealSuccessNotice',
  'robberBlockedNotice',
  'buildCostTitle',
  'buildCostToggle',
  'costFreeHint',
  'roadCostLabel',
  'settlementCostLabel',
  'cityCostLabel',
  'devCardCostLabel',
  'vpZero',
  'vpOne',
  'vpTwo',
  'vpSecret',
  'affordableBadge',
  'insufficientBadge',
];

test('LANGUAGE_OPTIONS and TRANSLATIONS cover all 20 expected languages', () => {
  assert.equal(LANGUAGE_OPTIONS.length, 20);
  assert.equal(Object.keys(TRANSLATIONS).length, 20);

  const optionCodes = new Set(LANGUAGE_OPTIONS.map((opt) => opt.code));
  for (const lang of EXPECTED_LANGUAGES) {
    assert.ok(optionCodes.has(lang), `Missing ${lang} in LANGUAGE_OPTIONS`);
    assert.ok(TRANSLATIONS[lang], `Missing ${lang} in TRANSLATIONS`);
  }
});

test('All 20 language packs have non-empty strings for every TranslationPack key', () => {
  for (const lang of EXPECTED_LANGUAGES) {
    const pack = TRANSLATIONS[lang];

    for (const key of REQUIRED_STRING_KEYS) {
      const value = pack[key];
      assert.equal(typeof value, 'string', `${lang}.${key} should be string`);
      assert.ok(value.trim().length > 0, `${lang}.${key} must be non-empty`);
    }

    for (const playerId of ['red', 'blue', 'orange', 'white'] as const) {
      const pName = pack.players[playerId];
      assert.equal(typeof pName, 'string', `${lang}.players.${playerId} should be string`);
      assert.ok(pName.trim().length > 0, `${lang}.players.${playerId} must be non-empty`);
    }

    for (const mode of ['inspect', 'settlement', 'city', 'road'] as const) {
      const hint = pack.hints[mode];
      assert.equal(typeof hint, 'string', `${lang}.hints.${mode} should be string`);
      assert.ok(hint.trim().length > 0, `${lang}.hints.${mode} must be non-empty`);
    }

    for (const res of ['wood', 'brick', 'sheep', 'wheat', 'ore', 'desert'] as const) {
      const entry = pack.terrains[res];
      assert.ok(entry, `${lang}.terrains.${res} must exist`);
      assert.ok(entry.terrain.trim().length > 0, `${lang}.terrains.${res}.terrain must be non-empty`);
      assert.ok(entry.resource.trim().length > 0, `${lang}.terrains.${res}.resource must be non-empty`);
    }
  }
});
