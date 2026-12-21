import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateCatanBoard } from './catan/boardGenerator';
import {
  beginRollDice,
  buildRoad,
  buildSettlement,
  buyDevCard,
  createInitialGameState,
  endTurn,
  GameState,
  getActivePlayer,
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
} from './catan/gameEngine';
import { BASE_RESOURCES, BUILDING_COSTS, canAffordCost } from './catan/rules';
import {
  BaseResourceType,
  BuildMode,
  DiceRollResult,
  getTokenPips,
  HexTileData,
  PLAYER_MAP,
  PlayerId,
  PublicPlayerSummary,
  RESOURCE_META,
  SetupMode,
  TurnPhase,
} from './catan/types';
import { BuildCostGuide } from './components/BuildCostGuide';
import { CatanBoard3D } from './components/CatanBoard3D';
import { DiceCupOverlay } from './components/DiceCupOverlay';
import { PlayerHandTray } from './components/PlayerHandTray';
import { RobberModal } from './components/RobberModal';
import { TopStatusBar } from './components/TopStatusBar';
import {
  LANGUAGE_OPTIONS,
  LanguageCode,
  TRANSLATIONS,
  TranslationPack,
} from './i18n/translations';

export interface PublicStateSummary {
  turnNumber: number;
  turnPhase: TurnPhase;
  activePlayer: PlayerId;
  viewingPlayerId: PlayerId;
  robberTileId: string;
  lastRoll: DiceRollResult | null;
  players: Array<Omit<PublicPlayerSummary, 'totalVpForOwner'>>;
}

export interface CatanTestApi {
  queueDiceRolls: (rolls: Array<[number, number]>) => void;
  getPublicStateSummary: () => PublicStateSummary;
}

declare global {
  interface Window {
    __CATAN_TEST_API__?: CatanTestApi;
  }
}

function parseDiceQueryParam(): Array<[number, number]> {
  if (typeof window === 'undefined') return [];
  const raw = new URLSearchParams(window.location.search).get('dice');
  if (!raw) return [];
  const parsed: Array<[number, number]> = [];
  for (const part of raw.split(';')) {
    const pieces = part.split(',').map((s) => Number(s.trim()));
    if (
      pieces.length === 2 &&
      Number.isInteger(pieces[0]) &&
      Number.isInteger(pieces[1]) &&
      pieces[0] >= 1 &&
      pieces[0] <= 6 &&
      pieces[1] >= 1 &&
      pieces[1] <= 6
    ) {
      parsed.push([pieces[0], pieces[1]]);
    }
  }
  return parsed;
}

function getPhaseLabel(phase: TurnPhase, t: TranslationPack): string {
  switch (phase) {
    case 'setup_settlement':
      return t.phaseSetupSettlement;
    case 'setup_road':
      return t.phaseSetupRoad;
    case 'awaiting_roll':
      return t.phaseAwaitingRoll;
    case 'rolling':
      return t.phaseRolling;
    case 'robber_discard':
      return t.phaseRobberDiscard;
    case 'robber_move':
      return t.phaseRobberMove;
    case 'robber_steal':
      return t.phaseRobberSteal;
    case 'action':
      return t.phaseAction;
    case 'game_over':
      return t.phaseGameOver;
  }
}

export function App() {
  const [lang, setLang] = useState<LanguageCode>('zh');
  const [gameState, setGameState] = useState<GameState>(() =>
    createInitialGameState({ setupMode: 'quick' })
  );
  const [gameId, setGameId] = useState(1);
  const [selectedTile, setSelectedTile] = useState<HexTileData | null>(null);
  const [showTokens, setShowTokens] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [resetCameraTrigger, setResetCameraTrigger] = useState(0);
  const [buildMode, setBuildMode] = useState<BuildMode>('inspect');
  const [noticeText, setNoticeText] = useState<string | null>(null);

  const diceQueueRef = useRef<Array<[number, number]>>(parseDiceQueryParam());
  const gameStateRef = useRef<GameState>(gameState);
  gameStateRef.current = gameState;

  const t = TRANSLATIONS[lang];

  const activePlayer = getActivePlayer(gameState);
  const viewingPlayerId = getViewingPlayer(gameState);
  const playerSummaries = useMemo(
    () => getPublicPlayerSummaries(gameState),
    [gameState]
  );

  const validTargets = useMemo(
    () => getValidBuildTargets(gameState, activePlayer),
    [gameState, activePlayer]
  );

  const tradeRatios = useMemo(() => {
    const ratios = {} as Record<BaseResourceType, 2 | 3 | 4>;
    for (const res of BASE_RESOURCES) {
      ratios[res] = getPlayerTradeRatio(gameState, viewingPlayerId, res);
    }
    return ratios;
  }, [gameState, viewingPlayerId]);

  // Synchronize buildMode smoothly with setup / free-road / awaiting-roll phases
  useEffect(() => {
    if (gameState.turnPhase === 'setup_settlement') {
      setBuildMode('settlement');
    } else if (
      gameState.turnPhase === 'setup_road' ||
      gameState.freeRoadsRemaining > 0
    ) {
      setBuildMode('road');
    } else if (
      gameState.turnPhase === 'awaiting_roll' ||
      gameState.turnPhase === 'game_over'
    ) {
      setBuildMode('inspect');
    }
  }, [gameState.turnPhase, gameState.freeRoadsRemaining]);

  // Expose deterministic test harness API
  useEffect(() => {
    window.__CATAN_TEST_API__ = {
      queueDiceRolls: (rolls: Array<[number, number]>) => {
        for (const pair of rolls) {
          if (
            Array.isArray(pair) &&
            pair.length === 2 &&
            Number.isInteger(pair[0]) &&
            Number.isInteger(pair[1]) &&
            pair[0] >= 1 &&
            pair[0] <= 6 &&
            pair[1] >= 1 &&
            pair[1] <= 6
          ) {
            diceQueueRef.current.push([pair[0], pair[1]]);
          }
        }
      },
      getPublicStateSummary: () => {
        const current = gameStateRef.current;
        const publicPlayers = getPublicPlayerSummaries(current).map(
          ({ totalVpForOwner: _omitSecretVp, ...pub }) => pub
        );
        return {
          turnNumber: current.turnNumber,
          turnPhase: current.turnPhase,
          activePlayer: getActivePlayer(current),
          viewingPlayerId: getViewingPlayer(current),
          robberTileId: current.robberTileId,
          lastRoll: current.lastRoll,
          players: publicPlayers,
        };
      },
    };
    return () => {
      delete window.__CATAN_TEST_API__;
    };
  }, []);

  const handleStartNewGame = useCallback(
    (setupMode: SetupMode, shuffleBoard = false) => {
      const nextBoard = shuffleBoard ? generateCatanBoard() : undefined;
      const fresh = createInitialGameState({
        setupMode,
        tiles: nextBoard,
      });
      setGameState(fresh);
      setGameId((id) => id + 1);
      setSelectedTile(null);
      setNoticeText(null);
      setBuildMode(setupMode === 'manual' ? 'settlement' : 'inspect');
    },
    []
  );

  const handleRollDice = useCallback(() => {
    setNoticeText(null);
    setGameState((prev) => {
      const fixed =
        diceQueueRef.current.length > 0
          ? diceQueueRef.current.shift()
          : undefined;
      const res = beginRollDice(prev, fixed);
      return res.ok ? res.state : prev;
    });
  }, []);

  const handleDiceAnimationComplete = useCallback(() => {
    setGameState((prev) => {
      const res = resolveDiceRoll(prev);
      return res.ok ? res.state : prev;
    });
  }, []);

  const handleEndTurn = useCallback(() => {
    setNoticeText(null);
    setGameState((prev) => {
      const res = endTurn(prev);
      if (!res.ok && res.reason === 'must_roll_first') {
        setNoticeText(t.mustRollFirst);
      }
      return res.ok ? res.state : prev;
    });
  }, [t.mustRollFirst]);

  const handleBuildAtVertex = useCallback(
    (vertexId: string) => {
      setNoticeText(null);
      setGameState((prev) => {
        if (prev.turnPhase === 'setup_settlement') {
          const res = placeSetupSettlement(prev, vertexId);
          return res.ok ? res.state : prev;
        }
        if (buildMode === 'settlement') {
          const res = buildSettlement(prev, vertexId);
          if (!res.ok && res.reason === 'insufficient_resources') {
            setNoticeText(t.insufficientBadge);
          } else if (!res.ok && res.reason === 'must_roll_first') {
            setNoticeText(t.mustRollFirst);
          }
          return res.ok ? res.state : prev;
        }
        if (buildMode === 'city') {
          const res = upgradeCity(prev, vertexId);
          if (!res.ok && res.reason === 'insufficient_resources') {
            setNoticeText(t.insufficientBadge);
          } else if (!res.ok && res.reason === 'must_roll_first') {
            setNoticeText(t.mustRollFirst);
          }
          return res.ok ? res.state : prev;
        }
        return prev;
      });
    },
    [buildMode, t.insufficientBadge, t.mustRollFirst]
  );

  const handleBuildAtEdge = useCallback(
    (edgeId: string) => {
      setNoticeText(null);
      setGameState((prev) => {
        if (prev.turnPhase === 'setup_road') {
          const res = placeSetupRoad(prev, edgeId);
          return res.ok ? res.state : prev;
        }
        if (buildMode === 'road') {
          const res = buildRoad(prev, edgeId);
          if (!res.ok && res.reason === 'insufficient_resources') {
            setNoticeText(t.insufficientBadge);
          } else if (!res.ok && res.reason === 'must_roll_first') {
            setNoticeText(t.mustRollFirst);
          }
          return res.ok ? res.state : prev;
        }
        return prev;
      });
    },
    [buildMode, t.insufficientBadge, t.mustRollFirst]
  );

  const handleBuyDevCard = useCallback(() => {
    setNoticeText(null);
    setGameState((prev) => {
      const res = buyDevCard(prev);
      if (!res.ok && res.reason === 'insufficient_resources') {
        setNoticeText(t.insufficientBadge);
      } else if (!res.ok && res.reason === 'must_roll_first') {
        setNoticeText(t.mustRollFirst);
      }
      return res.ok ? res.state : prev;
    });
  }, [t.insufficientBadge, t.mustRollFirst]);

  const handlePlayDevCard = useCallback(
    (
      cardId: string,
      params?: {
        resources?: [BaseResourceType, BaseResourceType];
        monopolyResource?: BaseResourceType;
      }
    ) => {
      setNoticeText(null);
      setGameState((prev) => {
        const res = playDevCard(prev, cardId, params);
        return res.ok ? res.state : prev;
      });
    },
    []
  );

  const handleReorderCard = useCallback(
    (fromIndex: number, toIndex: number) => {
      setGameState((prev) => {
        const owner = getViewingPlayer(prev);
        const res = reorderHandCard(prev, owner, fromIndex, toIndex);
        return res.ok ? res.state : prev;
      });
    },
    []
  );

  const handleBankTrade = useCallback(
    (give: BaseResourceType, receive: BaseResourceType) => {
      setNoticeText(null);
      setGameState((prev) => {
        const res = tradeWithBank(prev, give, receive);
        return res.ok ? res.state : prev;
      });
    },
    []
  );

  const handleSubmitDiscard = useCallback(
    (playerId: PlayerId, indices: number[]) => {
      setGameState((prev) => {
        const res = submitDiscard(prev, playerId, indices);
        return res.ok ? res.state : prev;
      });
    },
    []
  );

  const handleMoveRobber = useCallback((tileId: string) => {
    setNoticeText(null);
    setGameState((prev) => {
      const res = moveRobber(prev, tileId);
      return res.ok ? res.state : prev;
    });
  }, []);

  const handleSelectStealTarget = useCallback((targetId: PlayerId) => {
    setGameState((prev) => {
      const res = selectStealTarget(prev, targetId);
      return res.ok ? res.state : prev;
    });
  }, []);

  const handleStealCardAtIndex = useCallback(
    (targetId: PlayerId, cardIndex: number) => {
      setGameState((prev) => {
        const stealer = getActivePlayer(prev);
        const res = stealCardAtIndex(prev, stealer, targetId, cardIndex);
        if (res.ok) {
          setNoticeText(t.stealSuccessNotice);
        }
        return res.ok ? res.state : prev;
      });
    },
    [t.stealSuccessNotice]
  );

  const handleModeChange = useCallback((mode: BuildMode) => {
    setBuildMode(mode);
    if (mode !== 'inspect') {
      setSelectedTile(null);
    }
  }, []);

  const activeValidVertices = useMemo(() => {
    if (buildMode === 'settlement') return validTargets.settlementVertices;
    if (buildMode === 'city') return validTargets.cityVertices;
    return new Set<string>();
  }, [buildMode, validTargets]);

  const viewingHand = gameState.hands[viewingPlayerId];
  const viewingDevCards = gameState.devInventories[viewingPlayerId];
  const activeHand = gameState.hands[activePlayer];

  const isActionPhase = gameState.turnPhase === 'action';
  const canInspect = isActionPhase;
  const canSettlementMode =
    gameState.turnPhase === 'setup_settlement' ||
    (isActionPhase && gameState.freeRoadsRemaining === 0);
  const canCityMode = isActionPhase && gameState.freeRoadsRemaining === 0;
  const canRoadMode = gameState.turnPhase === 'setup_road' || isActionPhase;
  const canBuyDevCard =
    isActionPhase &&
    gameState.freeRoadsRemaining === 0 &&
    gameState.devDeck.length > 0 &&
    canAffordCost(activeHand, BUILDING_COSTS.dev_card);

  const discardingEntry =
    gameState.turnPhase === 'robber_discard' &&
    gameState.discardQueue.length > 0
      ? gameState.discardQueue[0]
      : null;

  const stealPreview =
    gameState.turnPhase === 'robber_steal' && gameState.selectedStealTarget
      ? getStealPreviewView(gameState, gameState.selectedStealTarget)
      : null;

  const selectedMeta = selectedTile
    ? RESOURCE_META[selectedTile.resource]
    : null;
  const selectedText = selectedTile
    ? t.terrains[selectedTile.resource]
    : null;
  const selectedPips = selectedTile
    ? getTokenPips(selectedTile.numberToken)
    : 0;
  const isHotToken =
    selectedTile?.numberToken === 6 || selectedTile?.numberToken === 8;
  const currentPlayerMeta = PLAYER_MAP[activePlayer];

  return (
    <div className="app-shell" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <CatanBoard3D
        tiles={gameState.tiles}
        graph={gameState.graph}
        buildings={gameState.buildings}
        roads={gameState.roads}
        buildMode={buildMode}
        activePlayer={activePlayer}
        validVertices={activeValidVertices}
        validEdges={validTargets.roadEdges}
        selectedTileId={selectedTile?.id ?? null}
        showTokens={showTokens}
        autoRotate={autoRotate}
        resetCameraTrigger={resetCameraTrigger}
        robberTileId={gameState.robberTileId}
        isMovingRobber={gameState.turnPhase === 'robber_move'}
        onSelectTile={setSelectedTile}
        onBuildAtVertex={handleBuildAtVertex}
        onBuildAtEdge={handleBuildAtEdge}
        onMoveRobber={handleMoveRobber}
      />

      <div className="hud-overlay">
        {/* Top HUD Row: Brand + 4-Player Public Status + Game/View Toolbar */}
        <div className="hud-top-row">
          <header className="hud-panel hud-header">
            <div className="title-row">
              <span className="title-badge">3D</span>
              <h1>{t.title}</h1>
            </div>
            <p className="subtitle">{t.subtitle}</p>
          </header>

          <TopStatusBar summaries={playerSummaries} t={t} />

          <div className="hud-panel hud-toolbar">
            <button
              type="button"
              className="btn btn-primary"
              data-testid="new-game-quick-btn"
              onClick={() => handleStartNewGame('quick', false)}
            >
              ⚡ {t.newGameQuick}
            </button>
            <button
              type="button"
              className="btn"
              data-testid="new-game-manual-btn"
              onClick={() => handleStartNewGame('manual', false)}
            >
              🧭 {t.newGameManual}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => handleStartNewGame('quick', true)}
            >
              🎲 {t.shuffleMap}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setResetCameraTrigger((n) => n + 1)}
            >
              🎯 {t.resetCamera}
            </button>
            <button
              type="button"
              className={`btn ${showTokens ? 'btn-active' : ''}`}
              onClick={() => setShowTokens((v) => !v)}
            >
              🔢 {showTokens ? t.hideNumbers : t.showNumbers}
            </button>
            <button
              type="button"
              className={`btn ${autoRotate ? 'btn-active' : ''}`}
              onClick={() => setAutoRotate((v) => !v)}
            >
              {autoRotate ? `⏸ ${t.stopRotate}` : `🔄 ${t.autoRotate}`}
            </button>

            <label className="lang-select-wrap" aria-label="Language">
              <span className="lang-globe">🌐</span>
              <select
                className="lang-select"
                value={lang}
                onChange={(e) => setLang(e.target.value as LanguageCode)}
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.flag} {opt.nativeName}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Middle HUD Row: Left Turn Controls + Right Cost Guide & Tile Inspector */}
        <div className="hud-middle-row">
          <aside className="hud-panel turn-panel">
            <div className="turn-panel-header">
              <span className="turn-number-pill">
                {t.turnNumberLabel.replace('{n}', String(gameState.turnNumber))}
              </span>
              <span className="turn-phase-pill">
                {getPhaseLabel(gameState.turnPhase, t)}
              </span>
            </div>

            <div className="turn-active-player-row">
              <span
                className="player-swatch"
                style={{ backgroundColor: currentPlayerMeta.colorHex }}
              />
              <span>
                {t.activePlayer}: <strong>{t.players[activePlayer]}</strong>
              </span>
            </div>

            <div className="turn-actions-row">
              <button
                type="button"
                className="btn btn-primary turn-action-btn"
                data-testid="roll-dice-btn"
                disabled={gameState.turnPhase !== 'awaiting_roll'}
                onClick={handleRollDice}
              >
                🎲 {t.rollDice}
              </button>
              <button
                type="button"
                className="btn turn-action-btn"
                data-testid="end-turn-btn"
                disabled={
                  gameState.turnPhase !== 'action' ||
                  gameState.freeRoadsRemaining > 0
                }
                onClick={handleEndTurn}
              >
                ⏭️ {t.endTurn}
              </button>
            </div>

            <div
              className="last-roll-display"
              data-testid="last-roll-display"
            >
              <span className="last-roll-label">{t.diceNumber}:</span>
              {gameState.lastRoll ? (
                <div className="last-roll-values">
                  <span
                    className="last-roll-die"
                    data-testid="last-roll-die-1"
                  >
                    {gameState.lastRoll.die1}
                  </span>
                  <span className="last-roll-plus">+</span>
                  <span
                    className="last-roll-die"
                    data-testid="last-roll-die-2"
                  >
                    {gameState.lastRoll.die2}
                  </span>
                  <span className="last-roll-eq">=</span>
                  <strong
                    className={`last-roll-total ${
                      gameState.lastRoll.sum === 7 ? 'token-hot' : ''
                    }`}
                    data-testid="last-roll-total"
                  >
                    {gameState.lastRoll.sum}
                  </strong>
                </div>
              ) : (
                <div className="last-roll-values">
                  <span
                    className="last-roll-die"
                    data-testid="last-roll-die-1"
                  >
                    —
                  </span>
                  <span
                    className="last-roll-die"
                    data-testid="last-roll-die-2"
                  >
                    —
                  </span>
                  <strong
                    className="last-roll-total"
                    data-testid="last-roll-total"
                  >
                    —
                  </strong>
                </div>
              )}
            </div>

            {gameState.freeRoadsRemaining > 0 && (
              <div className="turn-notice-box">
                🛣️{' '}
                {t.freeRoadsPrompt.replace(
                  '{n}',
                  String(gameState.freeRoadsRemaining)
                )}
              </div>
            )}

            {gameState.turnPhase === 'game_over' && gameState.winnerId && (
              <div className="turn-winner-box" data-testid="winner-banner">
                🏆 {t.players[gameState.winnerId]} · {t.winnerBanner}
              </div>
            )}

            {noticeText && (
              <div className="turn-notice-box">{noticeText}</div>
            )}
          </aside>

          <div className="hud-right-col">
            <BuildCostGuide
              hand={viewingHand}
              turnPhase={gameState.turnPhase}
              t={t}
            />

            {buildMode === 'inspect' &&
              selectedTile &&
              selectedMeta &&
              selectedText && (
                <aside className="hud-panel tile-inspector">
                  <div className="inspector-header">
                    <span className="inspector-icon">{selectedMeta.icon}</span>
                    <div>
                      <h2>{selectedText.terrain}</h2>
                      <span className="coord-label">
                        {t.coords} ({selectedTile.q}, {selectedTile.r})
                      </span>
                    </div>
                    <button
                      type="button"
                      className="close-btn"
                      onClick={() => setSelectedTile(null)}
                      aria-label={t.cancelAction}
                    >
                      ✕
                    </button>
                  </div>

                  {selectedTile.id === gameState.robberTileId && (
                    <div className="inspector-robber-alert">
                      🥷 {t.robberBlockedNotice}
                    </div>
                  )}

                  <div className="inspector-stats">
                    <div className="stat-box">
                      <span className="stat-label">{t.resourceYield}</span>
                      <span
                        className="stat-value"
                        style={{ color: selectedMeta.accentColor }}
                      >
                        {selectedText.resource}
                      </span>
                    </div>
                    <div className="stat-box">
                      <span className="stat-label">{t.diceNumber}</span>
                      <span
                        className={`stat-value ${isHotToken ? 'token-hot' : ''}`}
                      >
                        {selectedTile.numberToken ?? '—'}
                      </span>
                    </div>
                    <div className="stat-box">
                      <span className="stat-label">{t.probability}</span>
                      <span
                        className={`stat-value pips ${
                          isHotToken ? 'token-hot' : ''
                        }`}
                      >
                        {selectedPips > 0
                          ? '●'.repeat(selectedPips)
                          : t.robber}
                      </span>
                    </div>
                  </div>
                </aside>
              )}
          </div>
        </div>

        {/* Bottom HUD Stack: Build Mode Dock stacked cleanly above PlayerHandTray */}
        <div className="hud-bottom-col">
          <div className="hud-panel build-dock">
            <div className="dock-buttons">
              <button
                type="button"
                className={`btn dock-btn ${
                  buildMode === 'inspect' ? 'btn-active' : ''
                }`}
                data-testid="build-mode-inspect"
                disabled={!canInspect}
                onClick={() => handleModeChange('inspect')}
              >
                👁️ {t.modeInspect}
              </button>
              <button
                type="button"
                className={`btn dock-btn ${
                  buildMode === 'settlement' ? 'btn-active' : ''
                }`}
                data-testid="build-mode-settlement"
                disabled={!canSettlementMode}
                onClick={() => handleModeChange('settlement')}
              >
                🏠 {t.modeSettlement}
                <span className="count-pill">
                  {validTargets.settlementVertices.size}
                </span>
              </button>
              <button
                type="button"
                className={`btn dock-btn ${
                  buildMode === 'city' ? 'btn-active' : ''
                }`}
                data-testid="build-mode-city"
                disabled={!canCityMode}
                onClick={() => handleModeChange('city')}
              >
                🏰 {t.modeCity}
                <span className="count-pill">
                  {validTargets.cityVertices.size}
                </span>
              </button>
              <button
                type="button"
                className={`btn dock-btn ${
                  buildMode === 'road' ? 'btn-active' : ''
                }`}
                data-testid="build-mode-road"
                disabled={!canRoadMode}
                onClick={() => handleModeChange('road')}
              >
                🛣️ {t.modeRoad}
                <span className="count-pill">
                  {validTargets.roadEdges.size}
                </span>
              </button>

              <span className="dock-divider" />

              <button
                type="button"
                className="btn dock-btn"
                data-testid="buy-dev-card-btn"
                disabled={!canBuyDevCard}
                onClick={handleBuyDevCard}
              >
                📜 {t.buyDevCard}
                <span className="count-pill">{gameState.devDeck.length}</span>
              </button>
            </div>
            <div className="dock-hint">
              <span
                className="player-swatch-sm"
                style={{ backgroundColor: currentPlayerMeta.colorHex }}
              />
              <span>
                <strong>{t.players[activePlayer]}</strong> ·{' '}
                {gameState.turnPhase === 'awaiting_roll'
                  ? t.mustRollFirst
                  : t.hints[buildMode]}
              </span>
            </div>
          </div>

          <PlayerHandTray
            viewingPlayerId={viewingPlayerId}
            hand={viewingHand}
            devCards={viewingDevCards}
            turnPhase={gameState.turnPhase}
            turnNumber={gameState.turnNumber}
            playedDevCardThisTurn={gameState.playedDevCardThisTurn}
            freeRoadsRemaining={gameState.freeRoadsRemaining}
            tradeRatios={tradeRatios}
            bank={gameState.bank}
            t={t}
            onReorderCard={handleReorderCard}
            onBankTrade={handleBankTrade}
            onPlayDevCard={handlePlayDevCard}
          />
        </div>
      </div>

      {/* Animated wooden dice cup overlay */}
      <DiceCupOverlay
        turnPhase={gameState.turnPhase}
        pendingRollDice={gameState.pendingRollDice}
        turnNumber={gameState.turnNumber}
        gameId={gameId}
        t={t}
        onComplete={handleDiceAnimationComplete}
      />

      {/* Robber discard / non-blocking move banner / zero-leak steal modal */}
      <RobberModal
        turnPhase={gameState.turnPhase}
        tiles={gameState.tiles}
        robberTileId={gameState.robberTileId}
        discardingPlayerId={discardingEntry?.playerId ?? null}
        discardRequiredCount={discardingEntry?.requiredCount ?? 0}
        discardHand={discardingEntry ? gameState.hands[discardingEntry.playerId] : []}
        stealEligibleTargets={gameState.stealEligibleTargets}
        selectedStealTarget={gameState.selectedStealTarget}
        stealPreview={stealPreview}
        t={t}
        onSubmitDiscard={handleSubmitDiscard}
        onMoveRobber={handleMoveRobber}
        onSelectStealTarget={handleSelectStealTarget}
        onStealCardAtIndex={handleStealCardAtIndex}
      />
    </div>
  );
}

export default App;
