import { PLAYER_MAP, PublicPlayerSummary } from '../catan/types';
import { TranslationPack } from '../i18n/translations';

export interface TopStatusBarProps {
  summaries: PublicPlayerSummary[];
  t: TranslationPack;
}

export function TopStatusBar({ summaries, t }: TopStatusBarProps) {
  return (
    <section
      className="hud-panel top-status-bar"
      data-testid="top-status-bar"
      aria-label={t.publicStatusTitle}
    >
      <div className="top-status-grid">
        {summaries.map((summary) => {
          const meta = PLAYER_MAP[summary.playerId];
          return (
            <div
              key={summary.playerId}
              className={`status-player-pill ${
                summary.isActiveTurn ? 'status-player-pill-active' : ''
              }`}
              data-testid={`status-player-${summary.playerId}`}
              data-active-turn={summary.isActiveTurn ? 'true' : 'false'}
            >
              <div className="status-player-head">
                <span
                  className="player-swatch"
                  style={{ backgroundColor: meta.colorHex }}
                />
                <span className="status-player-name">
                  {t.players[summary.playerId]}
                </span>
                {summary.isActiveTurn && (
                  <span className="status-turn-tag">{t.activeTurnBadge}</span>
                )}
                <span
                  className="status-vp-badge"
                  data-testid={`status-vp-${summary.playerId}`}
                >
                  {summary.publicVp} {t.vpShort}
                </span>
              </div>

              <div className="status-player-metrics">
                <span
                  className={`status-metric ${
                    summary.hasLongestRoad ? 'status-metric-award' : ''
                  }`}
                  data-testid={`status-longest-road-${summary.playerId}`}
                  data-has-longest-road={summary.hasLongestRoad ? 'true' : 'false'}
                  title={t.longestRoadBadge}
                >
                  🛣️ {summary.longestRoadLength}
                  {summary.hasLongestRoad ? ` · ${t.longestRoadBadge}` : ''}
                </span>

                <span
                  className="status-metric"
                  data-testid={`status-knights-${summary.playerId}`}
                  title={t.knightsShort}
                >
                  ⚔️ {summary.playedKnights} {t.knightsShort}
                </span>

                <span
                  className={`status-metric ${
                    summary.hasLargestArmy ? 'status-metric-award' : ''
                  }`}
                  data-testid={`status-largest-army-${summary.playerId}`}
                  data-has-largest-army={summary.hasLargestArmy ? 'true' : 'false'}
                  title={t.largestArmyBadge}
                >
                  🛡️ {summary.hasLargestArmy ? t.largestArmyBadge : '—'}
                </span>

                <span
                  className="status-metric"
                  data-testid={`status-cards-${summary.playerId}`}
                  title={t.cardsCountShort}
                >
                  🃏 {summary.resourceCount} {t.cardsCountShort}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
