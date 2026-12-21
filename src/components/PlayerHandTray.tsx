import { useEffect, useMemo, useState } from 'react';
import { BASE_RESOURCES, countResourcesInHand } from '../catan/rules';
import {
  BaseResourceType,
  DevCardInstance,
  DevCardType,
  PLAYER_MAP,
  PlayerId,
  RESOURCE_META,
  ResourceCardInstance,
  TurnPhase,
} from '../catan/types';
import { TranslationPack } from '../i18n/translations';

export interface PlayerHandTrayProps {
  viewingPlayerId: PlayerId;
  hand: ResourceCardInstance[];
  devCards: DevCardInstance[];
  turnPhase: TurnPhase;
  turnNumber: number;
  playedDevCardThisTurn: boolean;
  freeRoadsRemaining: number;
  tradeRatios: Record<BaseResourceType, 2 | 3 | 4>;
  bank: Record<BaseResourceType, number>;
  t: TranslationPack;
  onReorderCard: (fromIndex: number, toIndex: number) => void;
  onBankTrade: (give: BaseResourceType, receive: BaseResourceType) => void;
  onPlayDevCard: (
    cardId: string,
    params?: {
      resources?: [BaseResourceType, BaseResourceType];
      monopolyResource?: BaseResourceType;
    }
  ) => void;
}

const DEV_ICONS: Record<DevCardType, string> = {
  knight: '⚔️',
  road_building: '🛣️',
  year_of_plenty: '🌾',
  monopoly: '🏛️',
  victory_point: '🏆',
};

export function PlayerHandTray({
  viewingPlayerId,
  hand,
  devCards,
  turnPhase,
  turnNumber,
  playedDevCardThisTurn,
  freeRoadsRemaining,
  tradeRatios,
  bank,
  t,
  onReorderCard,
  onBankTrade,
  onPlayDevCard,
}: PlayerHandTrayProps) {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [giveResource, setGiveResource] = useState<BaseResourceType>('wood');
  const [receiveResource, setReceiveResource] =
    useState<BaseResourceType>('wheat');

  const [pendingPickerCard, setPendingPickerCard] =
    useState<DevCardInstance | null>(null);
  const [plentyRes1, setPlentyRes1] = useState<BaseResourceType>('wood');
  const [plentyRes2, setPlentyRes2] = useState<BaseResourceType>('brick');
  const [monopolyRes, setMonopolyRes] = useState<BaseResourceType>('ore');

  const resourceCounts = useMemo(() => countResourcesInHand(hand), [hand]);
  const playerMeta = PLAYER_MAP[viewingPlayerId];

  useEffect(() => {
    if (selectedCardId && !hand.some((c) => c.id === selectedCardId)) {
      setSelectedCardId(null);
    }
  }, [hand, selectedCardId]);

  useEffect(() => {
    setPendingPickerCard(null);
  }, [viewingPlayerId, turnNumber]);

  const devCardLabel = (type: DevCardType): string => {
    switch (type) {
      case 'knight':
        return t.devKnight;
      case 'road_building':
        return t.devRoadBuilding;
      case 'year_of_plenty':
        return t.devYearOfPlenty;
      case 'monopoly':
        return t.devMonopoly;
      case 'victory_point':
        return t.devVictoryPoint;
    }
  };

  const canPlayCard = (card: DevCardInstance): boolean => {
    if (card.played || card.type === 'victory_point') return false;
    if (card.boughtOnTurn >= turnNumber) return false;
    if (playedDevCardThisTurn || freeRoadsRemaining > 0) return false;
    if (card.type === 'knight') {
      return turnPhase === 'awaiting_roll' || turnPhase === 'action';
    }
    return turnPhase === 'action';
  };

  const handleCardClick = (card: ResourceCardInstance) => {
    setSelectedCardId((prev) => {
      const next = prev === card.id ? null : card.id;
      if (next !== null) {
        setGiveResource(card.resource);
        if (receiveResource === card.resource) {
          const fallback = BASE_RESOURCES.find((r) => r !== card.resource);
          if (fallback) setReceiveResource(fallback);
        }
      }
      return next;
    });
  };

  const handleTriggerDevCard = (card: DevCardInstance) => {
    if (!canPlayCard(card)) return;
    if (card.type === 'year_of_plenty' || card.type === 'monopoly') {
      setPendingPickerCard(card);
      return;
    }
    onPlayDevCard(card.id);
  };

  const handleConfirmDevPicker = () => {
    if (!pendingPickerCard) return;
    if (pendingPickerCard.type === 'year_of_plenty') {
      onPlayDevCard(pendingPickerCard.id, {
        resources: [plentyRes1, plentyRes2],
      });
    } else if (pendingPickerCard.type === 'monopoly') {
      onPlayDevCard(pendingPickerCard.id, {
        monopolyResource: monopolyRes,
      });
    }
    setPendingPickerCard(null);
  };

  const currentRatio = tradeRatios[giveResource];
  const canTrade =
    turnPhase === 'action' &&
    freeRoadsRemaining === 0 &&
    giveResource !== receiveResource &&
    resourceCounts[giveResource] >= currentRatio &&
    bank[receiveResource] >= 1;

  return (
    <section
      className="hud-panel player-hand-tray"
      data-testid="player-hand-tray"
      aria-label={t.resourceHandTitle}
    >
      {/* Top strip: Viewing owner + 5 resource summary counters + compact bank trade bar */}
      <div className="tray-top-row">
        <div className="tray-owner-badge">
          <span
            className="player-swatch"
            style={{ backgroundColor: playerMeta.colorHex }}
          />
          <strong>{t.players[viewingPlayerId]}</strong>
          <span className="tray-section-label">· {t.resourceHandTitle}</span>
        </div>

        <div
          className="resource-summary-strip"
          data-testid="resource-summary-strip"
          aria-label={t.resourceSummaryTitle}
        >
          {BASE_RESOURCES.map((res) => {
            const meta = RESOURCE_META[res];
            return (
              <div
                key={res}
                className="resource-summary-chip"
                style={{ borderColor: meta.accentColor }}
              >
                <span>{meta.icon}</span>
                <span className="resource-summary-name">
                  {t.terrains[res].resource}
                </span>
                <strong
                  className="resource-summary-count"
                  data-testid={`resource-count-${res}`}
                >
                  {resourceCounts[res]}
                </strong>
              </div>
            );
          })}
        </div>

        <div className="bank-trade-bar" aria-label={t.bankTradeTitle}>
          <span className="trade-ratio-pill">
            {t.tradeRatioLabel} {currentRatio}:1
          </span>
          <select
            className="tray-select"
            data-testid="trade-give-select"
            aria-label={t.tradeGive}
            value={giveResource}
            onChange={(e) => setGiveResource(e.target.value as BaseResourceType)}
          >
            {BASE_RESOURCES.map((res) => (
              <option key={res} value={res}>
                {RESOURCE_META[res].icon} {t.terrains[res].resource} (
                {tradeRatios[res]}:1)
              </option>
            ))}
          </select>
          <span className="trade-arrow">→</span>
          <select
            className="tray-select"
            data-testid="trade-receive-select"
            aria-label={t.tradeReceive}
            value={receiveResource}
            onChange={(e) =>
              setReceiveResource(e.target.value as BaseResourceType)
            }
          >
            {BASE_RESOURCES.map((res) => (
              <option key={res} value={res}>
                {RESOURCE_META[res].icon} {t.terrains[res].resource}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary trade-submit-btn"
            data-testid="trade-submit-btn"
            disabled={!canTrade}
            onClick={() => onBankTrade(giveResource, receiveResource)}
          >
            {t.tradeAction}
          </button>
        </div>
      </div>

      {/* Bottom split: Hearthstone fanned resource hand + separated Dev Card compartment */}
      <div className="tray-cards-split">
        <div
          className="resource-hand-zone"
          data-testid="resource-hand-zone"
        >
          {hand.length === 0 ? (
            <div className="empty-tray-note">{t.emptyHand}</div>
          ) : (
            <div className="hs-hand-fan">
              {hand.map((card, idx) => {
                const meta = RESOURCE_META[card.resource];
                const isSelected = selectedCardId === card.id;
                const mid = (hand.length - 1) / 2;
                const angle = (idx - mid) * 2.8;
                const lift = Math.abs(idx - mid) * 1.4;

                return (
                  <div
                    key={card.id}
                    className={`hs-card hs-resource-card ${
                      isSelected ? 'hs-card-selected' : ''
                    }`}
                    style={
                      {
                        '--fan-angle': `${angle.toFixed(2)}deg`,
                        '--fan-offset': `${lift.toFixed(1)}px`,
                        borderColor: meta.accentColor,
                      } as React.CSSProperties
                    }
                    data-testid="hand-card"
                    data-card-id={card.id}
                    data-card-index={idx}
                    data-resource={card.resource}
                    data-selected={isSelected ? 'true' : 'false'}
                    draggable
                    onDragStart={() => setDraggedIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedIndex !== null && draggedIndex !== idx) {
                        onReorderCard(draggedIndex, idx);
                      }
                      setDraggedIndex(null);
                    }}
                    onDragEnd={() => setDraggedIndex(null)}
                    onClick={() => handleCardClick(card)}
                  >
                    <div
                      className="hs-card-band"
                      style={{ backgroundColor: meta.accentColor }}
                    />
                    <div className="hs-card-icon">{meta.icon}</div>
                    <div className="hs-card-title">
                      {t.terrains[card.resource].resource}
                    </div>
                    {isSelected && (
                      <div className="hs-card-selected-tag">
                        {t.selectedCardLabel}
                      </div>
                    )}
                    <div
                      className="hs-card-reorder-row"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="reorder-btn"
                        data-testid={`move-card-left-${idx}`}
                        aria-label={t.moveLeft}
                        disabled={idx === 0}
                        onClick={() => onReorderCard(idx, idx - 1)}
                      >
                        ◀
                      </button>
                      <button
                        type="button"
                        className="reorder-btn"
                        data-testid={`move-card-right-${idx}`}
                        aria-label={t.moveRight}
                        disabled={idx === hand.length - 1}
                        onClick={() => onReorderCard(idx, idx + 1)}
                      >
                        ▶
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="tray-compartment-divider" aria-hidden="true" />

        <div className="dev-card-zone" data-testid="dev-card-zone">
          <div className="dev-zone-title">{t.devCardsTitle}</div>
          {devCards.length === 0 ? (
            <div className="empty-tray-note">{t.emptyDevCards}</div>
          ) : (
            <div className="dev-card-list">
              {devCards.map((card) => {
                const isNew = card.boughtOnTurn >= turnNumber;
                const playable = canPlayCard(card);
                return (
                  <div
                    key={card.id}
                    className={`hs-card hs-dev-card ${
                      card.played ? 'hs-dev-card-played' : ''
                    }`}
                    data-testid="dev-card"
                    data-card-id={card.id}
                    data-dev-type={card.type}
                    data-played={card.played ? 'true' : 'false'}
                    onClick={() => playable && handleTriggerDevCard(card)}
                  >
                    <div className="hs-dev-icon">{DEV_ICONS[card.type]}</div>
                    <div className="hs-dev-title">{devCardLabel(card.type)}</div>
                    <div className="hs-dev-badges">
                      {card.played && (
                        <span className="dev-badge dev-badge-played">
                          {t.devPlayedBadge}
                        </span>
                      )}
                      {!card.played && isNew && (
                        <span className="dev-badge dev-badge-new">
                          {t.devNewBadge}
                        </span>
                      )}
                      {playable && (
                        <button
                          type="button"
                          className="btn dev-play-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTriggerDevCard(card);
                          }}
                        >
                          {t.playDevCard}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {pendingPickerCard && (
            <div className="dev-picker-popover">
              {pendingPickerCard.type === 'year_of_plenty' ? (
                <>
                  <div className="dev-picker-title">{t.chooseTwoResources}</div>
                  <div className="dev-picker-controls">
                    <select
                      className="tray-select"
                      value={plentyRes1}
                      onChange={(e) =>
                        setPlentyRes1(e.target.value as BaseResourceType)
                      }
                    >
                      {BASE_RESOURCES.map((res) => (
                        <option key={res} value={res}>
                          {RESOURCE_META[res].icon} {t.terrains[res].resource}
                        </option>
                      ))}
                    </select>
                    <select
                      className="tray-select"
                      value={plentyRes2}
                      onChange={(e) =>
                        setPlentyRes2(e.target.value as BaseResourceType)
                      }
                    >
                      {BASE_RESOURCES.map((res) => (
                        <option key={res} value={res}>
                          {RESOURCE_META[res].icon} {t.terrains[res].resource}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              ) : (
                <>
                  <div className="dev-picker-title">
                    {t.chooseMonopolyResource}
                  </div>
                  <div className="dev-picker-controls">
                    <select
                      className="tray-select"
                      value={monopolyRes}
                      onChange={(e) =>
                        setMonopolyRes(e.target.value as BaseResourceType)
                      }
                    >
                      {BASE_RESOURCES.map((res) => (
                        <option key={res} value={res}>
                          {RESOURCE_META[res].icon} {t.terrains[res].resource}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              <div className="dev-picker-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleConfirmDevPicker}
                >
                  {t.confirmPlay}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPendingPickerCard(null)}
                >
                  {t.cancelAction}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
