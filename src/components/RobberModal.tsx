import { useEffect, useMemo, useState } from 'react';
import {
  HexTileData,
  PLAYER_MAP,
  PlayerId,
  RESOURCE_META,
  ResourceCardInstance,
  StealTargetPreview,
  TurnPhase,
} from '../catan/types';
import { TranslationPack } from '../i18n/translations';

export interface RobberModalProps {
  turnPhase: TurnPhase;
  tiles: HexTileData[];
  robberTileId: string;
  discardingPlayerId: PlayerId | null;
  discardRequiredCount: number;
  discardHand: ResourceCardInstance[];
  stealEligibleTargets: PlayerId[];
  selectedStealTarget: PlayerId | null;
  stealPreview: StealTargetPreview | null;
  t: TranslationPack;
  onSubmitDiscard: (playerId: PlayerId, indices: number[]) => void;
  onMoveRobber: (tileId: string) => void;
  onSelectStealTarget: (targetId: PlayerId) => void;
  onStealCardAtIndex: (targetId: PlayerId, cardIndex: number) => void;
}

export function RobberModal({
  turnPhase,
  tiles,
  robberTileId,
  discardingPlayerId,
  discardRequiredCount,
  discardHand,
  stealEligibleTargets,
  selectedStealTarget,
  stealPreview,
  t,
  onSubmitDiscard,
  onMoveRobber,
  onSelectStealTarget,
  onStealCardAtIndex,
}: RobberModalProps) {
  const [selectedDiscardIndices, setSelectedDiscardIndices] = useState<number[]>([]);
  const destinationTiles = useMemo(
    () => tiles.filter((tile) => tile.id !== robberTileId),
    [tiles, robberTileId]
  );
  const [fallbackTileId, setFallbackTileId] = useState<string>(
    () => destinationTiles[0]?.id ?? ''
  );

  useEffect(() => {
    setSelectedDiscardIndices([]);
  }, [turnPhase, discardingPlayerId, discardRequiredCount, discardHand.length]);

  useEffect(() => {
    if (
      destinationTiles.length > 0 &&
      !destinationTiles.some((tile) => tile.id === fallbackTileId)
    ) {
      setFallbackTileId(destinationTiles[0].id);
    }
  }, [destinationTiles, fallbackTileId]);

  if (turnPhase === 'robber_discard' && discardingPlayerId) {
    const playerMeta = PLAYER_MAP[discardingPlayerId];
    const toggleIndex = (idx: number) => {
      setSelectedDiscardIndices((prev) => {
        if (prev.includes(idx)) {
          return prev.filter((item) => item !== idx);
        }
        if (prev.length >= discardRequiredCount) {
          return prev;
        }
        return [...prev, idx];
      });
    };

    const isReady = selectedDiscardIndices.length === discardRequiredCount;

    return (
      <div
        className="robber-modal-backdrop"
        data-testid="robber-discard-modal"
      >
        <div className="robber-modal-card">
          <div className="robber-modal-header">
            <span className="robber-badge-icon">🥷</span>
            <div>
              <h2>{t.robberDiscardTitle}</h2>
              <p className="robber-modal-sub">
                <span
                  className="player-swatch-sm"
                  style={{ backgroundColor: playerMeta.colorHex }}
                />{' '}
                <strong>{t.players[discardingPlayerId]}</strong> ·{' '}
                {t.robberDiscardHint.replace(
                  '{n}',
                  String(discardRequiredCount)
                )}{' '}
                ({selectedDiscardIndices.length}/{discardRequiredCount})
              </p>
            </div>
          </div>

          <div className="discard-card-grid">
            {discardHand.map((card, idx) => {
              const meta = RESOURCE_META[card.resource];
              const isSelected = selectedDiscardIndices.includes(idx);
              return (
                <button
                  key={card.id}
                  type="button"
                  className={`discard-card-btn ${
                    isSelected ? 'discard-card-btn-selected' : ''
                  }`}
                  style={{ borderColor: meta.accentColor }}
                  data-testid="discard-card-choice"
                  data-card-index={idx}
                  data-selected={isSelected ? 'true' : 'false'}
                  onClick={() => toggleIndex(idx)}
                >
                  <span className="discard-card-icon">{meta.icon}</span>
                  <span className="discard-card-label">
                    {t.terrains[card.resource].resource}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="robber-modal-actions">
            <button
              type="button"
              className="btn btn-primary"
              data-testid="confirm-discard-btn"
              disabled={!isReady}
              onClick={() =>
                onSubmitDiscard(discardingPlayerId, selectedDiscardIndices)
              }
            >
              {t.confirmDiscard} ({selectedDiscardIndices.length}/
              {discardRequiredCount})
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (turnPhase === 'robber_move') {
    return (
      <div
        className="robber-move-banner-wrap"
        data-testid="robber-move-banner"
      >
        <div className="hud-panel robber-move-banner-inner">
          <span className="robber-move-text">🥷 {t.robberMoveBanner}</span>
          <div className="robber-move-fallback">
            <select
              className="tray-select"
              data-testid="robber-move-tile-select"
              aria-label={t.robberMoveSelectFallback}
              value={fallbackTileId}
              onChange={(e) => setFallbackTileId(e.target.value)}
            >
              {destinationTiles.map((tile) => {
                const terrainName = t.terrains[tile.resource].terrain;
                const tokenLabel =
                  tile.numberToken !== null ? ` #${tile.numberToken}` : '';
                return (
                  <option key={tile.id} value={tile.id}>
                    {terrainName}
                    {tokenLabel} ({tile.q},{tile.r})
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="robber-move-confirm-btn"
              disabled={!fallbackTileId}
              onClick={() => fallbackTileId && onMoveRobber(fallbackTileId)}
            >
              {t.robber}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (turnPhase === 'robber_steal') {
    return (
      <div
        className="robber-modal-backdrop"
        data-testid="robber-steal-modal"
      >
        <div className="robber-modal-card">
          <div className="robber-modal-header">
            <span className="robber-badge-icon">🥷</span>
            <div>
              <h2>{t.robberStealTitle}</h2>
              <p className="robber-modal-sub">
                {selectedStealTarget === null
                  ? t.robberStealChooseTarget
                  : t.robberStealChooseCard}
              </p>
            </div>
          </div>

          {selectedStealTarget === null ? (
            <div className="steal-target-list">
              {stealEligibleTargets.map((targetId) => {
                const meta = PLAYER_MAP[targetId];
                return (
                  <button
                    key={targetId}
                    type="button"
                    className="btn steal-target-btn"
                    data-testid={`steal-target-${targetId}`}
                    onClick={() => onSelectStealTarget(targetId)}
                  >
                    <span
                      className="player-swatch"
                      style={{ backgroundColor: meta.colorHex }}
                    />
                    <span>{t.players[targetId]}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="steal-card-back-grid">
              {stealPreview?.slots.map((slot) => (
                <button
                  key={slot.index}
                  type="button"
                  className="steal-card-back-btn"
                  data-testid="steal-card-back"
                  data-card-index={slot.index}
                  onClick={() =>
                    onStealCardAtIndex(selectedStealTarget, slot.index)
                  }
                >
                  <div className="steal-card-back-crest">✦</div>
                  <span className="steal-card-back-label">
                    {t.cardBackSlotLabel.replace(
                      '{n}',
                      String(slot.index + 1)
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return null;
}
