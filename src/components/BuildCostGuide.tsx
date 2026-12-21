import { useState } from 'react';
import { BASE_RESOURCES, BUILDING_COSTS, canAffordCost } from '../catan/rules';
import {
  BuildableKey,
  RESOURCE_META,
  ResourceCardInstance,
  TurnPhase,
} from '../catan/types';
import { TranslationPack } from '../i18n/translations';

export interface BuildCostGuideProps {
  hand: ResourceCardInstance[];
  turnPhase: TurnPhase;
  t: TranslationPack;
}

const ROW_CONFIG: ReadonlyArray<{
  key: BuildableKey;
  icon: string;
}> = [
  { key: 'road', icon: '🛣️' },
  { key: 'settlement', icon: '🏠' },
  { key: 'city', icon: '🏰' },
  { key: 'dev_card', icon: '📜' },
];

export function BuildCostGuide({ hand, turnPhase, t }: BuildCostGuideProps) {
  const [isOpen, setIsOpen] = useState(true);

  const labelForKey = (key: BuildableKey): string => {
    switch (key) {
      case 'road':
        return t.roadCostLabel;
      case 'settlement':
        return t.settlementCostLabel;
      case 'city':
        return t.cityCostLabel;
      case 'dev_card':
        return t.devCardCostLabel;
    }
  };

  const vpForKey = (key: BuildableKey): string => {
    switch (key) {
      case 'road':
        return t.vpZero;
      case 'settlement':
        return t.vpOne;
      case 'city':
        return t.vpTwo;
      case 'dev_card':
        return t.vpSecret;
    }
  };

  const isSetup =
    turnPhase === 'setup_settlement' || turnPhase === 'setup_road';

  return (
    <aside className="build-cost-guide-wrap">
      <button
        type="button"
        className={`btn build-cost-toggle-btn ${isOpen ? 'btn-active' : ''}`}
        data-testid="build-cost-toggle-btn"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((v) => !v)}
      >
        📋 {t.buildCostToggle}
      </button>

      {isOpen && (
        <div
          className="hud-panel build-cost-panel"
          data-testid="build-cost-panel"
        >
          <div className="build-cost-header">
            <h3>{t.buildCostTitle}</h3>
            <button
              type="button"
              className="close-btn"
              data-testid="build-cost-close-btn"
              onClick={() => setIsOpen(false)}
              aria-label={t.cancelAction}
            >
              ✕
            </button>
          </div>

          {isSetup && <div className="build-cost-setup-hint">{t.costFreeHint}</div>}

          <div className="build-cost-rows">
            {ROW_CONFIG.map(({ key, icon }) => {
              const cost = BUILDING_COSTS[key];
              const affordable = canAffordCost(hand, cost);

              return (
                <div
                  key={key}
                  className={`build-cost-row ${
                    affordable ? 'build-cost-row-ready' : ''
                  }`}
                  data-testid={`cost-row-${key}`}
                >
                  <div className="cost-row-title-col">
                    <span className="cost-row-name">
                      {icon} {labelForKey(key)}
                    </span>
                    <span className="cost-row-vp">{vpForKey(key)}</span>
                  </div>

                  <div className="cost-row-chips">
                    {BASE_RESOURCES.map((res) => {
                      const amount = cost[res] ?? 0;
                      if (amount <= 0) return null;
                      const meta = RESOURCE_META[res];
                      return (
                        <span
                          key={res}
                          className="cost-resource-chip"
                          style={{ borderColor: meta.accentColor }}
                        >
                          <span>{meta.icon}</span>
                          <span>
                            {t.terrains[res].resource} ×{amount}
                          </span>
                        </span>
                      );
                    })}
                  </div>

                  <span
                    className={`cost-afford-badge ${
                      affordable ? 'cost-afford-yes' : 'cost-afford-no'
                    }`}
                  >
                    {affordable ? t.affordableBadge : t.insufficientBadge}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}
