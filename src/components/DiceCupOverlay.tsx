import { useEffect, useRef, useState } from 'react';
import { TurnPhase } from '../catan/types';
import { TranslationPack } from '../i18n/translations';

export type DiceAnimPhase = 'shaking-1' | 'shaking-2' | 'throwing' | 'settled';

export interface DiceCupOverlayProps {
  turnPhase: TurnPhase;
  pendingRollDice: [number, number] | null;
  turnNumber: number;
  gameId: number;
  t: TranslationPack;
  onComplete: (dice: [number, number]) => void;
}

const PIP_LAYOUTS: Record<number, ReadonlyArray<[number, number]>> = {
  1: [[24, 24]],
  2: [
    [14, 14],
    [34, 34],
  ],
  3: [
    [14, 14],
    [24, 24],
    [34, 34],
  ],
  4: [
    [14, 14],
    [34, 14],
    [14, 34],
    [34, 34],
  ],
  5: [
    [14, 14],
    [34, 14],
    [24, 24],
    [14, 34],
    [34, 34],
  ],
  6: [
    [14, 12],
    [34, 12],
    [14, 24],
    [34, 24],
    [14, 36],
    [34, 36],
  ],
};

function PipDieSvg({
  value,
  testId,
  variant = 'ivory',
}: {
  value: number;
  testId: string;
  variant?: 'ivory' | 'crimson';
}) {
  const pips = PIP_LAYOUTS[value] ?? PIP_LAYOUTS[1];
  const fill = variant === 'crimson' ? '#b83227' : '#f8f2e4';
  const stroke = variant === 'crimson' ? '#f5c26b' : '#cbb894';
  const pipColor = variant === 'crimson' ? '#fff4d6' : '#2a1d13';

  return (
    <div className="dice-die-wrap" data-testid={testId} data-value={value}>
      <svg
        width="56"
        height="56"
        viewBox="0 0 48 48"
        className="dice-die-svg"
        aria-label={String(value)}
      >
        <rect
          x="3"
          y="3"
          width="42"
          height="42"
          rx="9"
          fill={fill}
          stroke={stroke}
          strokeWidth="2.5"
        />
        {pips.map(([cx, cy], idx) => (
          <circle key={idx} cx={cx} cy={cy} r="3.6" fill={pipColor} />
        ))}
      </svg>
      <span className="dice-die-num">{value}</span>
    </div>
  );
}

export function DiceCupOverlay({
  turnPhase,
  pendingRollDice,
  turnNumber,
  gameId,
  t,
  onComplete,
}: DiceCupOverlayProps) {
  const isRolling = turnPhase === 'rolling' && pendingRollDice !== null;
  const [dicePhase, setDicePhase] = useState<DiceAnimPhase>('shaking-1');
  const onCompleteRef = useRef(onComplete);
  const completedRef = useRef(false);

  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!isRolling || !pendingRollDice) {
      completedRef.current = false;
      setDicePhase('shaking-1');
      return;
    }

    completedRef.current = false;
    setDicePhase('shaking-1');

    const diceTuple: [number, number] = [pendingRollDice[0], pendingRollDice[1]];
    const t1 = window.setTimeout(() => setDicePhase('shaking-2'), 220);
    const t2 = window.setTimeout(() => setDicePhase('throwing'), 440);
    const t3 = window.setTimeout(() => setDicePhase('settled'), 860);
    const t4 = window.setTimeout(() => {
      if (!completedRef.current) {
        completedRef.current = true;
        onCompleteRef.current(diceTuple);
      }
    }, 1760);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
    };
  }, [isRolling, pendingRollDice, turnNumber, gameId]);

  if (!isRolling || !pendingRollDice) {
    return null;
  }

  const [die1, die2] = pendingRollDice;
  const total = die1 + die2;
  const cupVisible = dicePhase !== 'settled';

  const handleContinue = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current([die1, die2]);
  };

  return (
    <div
      className="dice-overlay-backdrop"
      data-testid="dice-cup-overlay"
      data-dice-phase={dicePhase}
    >
      <div className="dice-tray-card">
        <div className="dice-tray-header">
          <span>
            {dicePhase === 'settled'
              ? `${t.diceNumber}: ${total}`
              : t.rollingDice}
          </span>
        </div>

        <div className="dice-felt-arena">
          <div
            className={`wooden-cup-wrap cup-phase-${dicePhase}`}
            data-testid="wooden-dice-cup"
            data-cup-visible={cupVisible ? 'true' : 'false'}
            style={cupVisible ? undefined : { display: 'none' }}
          >
            <svg
              width="124"
              height="124"
              viewBox="0 0 120 120"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="woodCupBody" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#9c6234" />
                  <stop offset="50%" stopColor="#774520" />
                  <stop offset="100%" stopColor="#4f2b12" />
                </linearGradient>
                <linearGradient id="woodCupRim" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#c58b52" />
                  <stop offset="50%" stopColor="#e0a96b" />
                  <stop offset="100%" stopColor="#8c5426" />
                </linearGradient>
              </defs>
              {/* Cup body */}
              <path
                d="M28 24 L92 24 L82 102 C81 108 72 112 60 112 C48 112 39 108 38 102 Z"
                fill="url(#woodCupBody)"
                stroke="#3a1e0b"
                strokeWidth="2.5"
              />
              {/* Decorative brass bands */}
              <path
                d="M31 46 Q60 52 89 46"
                fill="none"
                stroke="#d8a84e"
                strokeWidth="3"
                opacity="0.85"
              />
              <path
                d="M36 86 Q60 92 84 86"
                fill="none"
                stroke="#d8a84e"
                strokeWidth="2.5"
                opacity="0.75"
              />
              {/* Cup rim opening */}
              <ellipse
                cx="60"
                cy="24"
                rx="32"
                ry="10"
                fill="#291408"
                stroke="url(#woodCupRim)"
                strokeWidth="4"
              />
              {/* Two dice peeking inside the cup during shaking/throwing */}
              <rect
                x="44"
                y="16"
                width="14"
                height="14"
                rx="3"
                fill="#f6eedc"
                stroke="#b89f78"
                strokeWidth="1.2"
                transform="rotate(-12 51 23)"
              />
              <circle cx="51" cy="23" r="1.8" fill="#2a1d13" />
              <rect
                x="61"
                y="14"
                width="14"
                height="14"
                rx="3"
                fill="#b83227"
                stroke="#f5c26b"
                strokeWidth="1.2"
                transform="rotate(14 68 21)"
              />
              <circle cx="66" cy="19" r="1.5" fill="#fff4d6" />
              <circle cx="70" cy="23" r="1.5" fill="#fff4d6" />
            </svg>
          </div>

          <div
            className={`dice-results-stage ${
              dicePhase === 'settled'
                ? 'dice-results-visible'
                : dicePhase === 'throwing'
                  ? 'dice-results-throwing'
                  : 'dice-results-hidden'
            }`}
          >
            <PipDieSvg value={die1} testId="dice-value-1" variant="ivory" />
            <PipDieSvg value={die2} testId="dice-value-2" variant="crimson" />
          </div>
        </div>

        <div className="dice-tray-footer">
          <div
            className={`dice-total-badge ${total === 7 ? 'dice-total-seven' : ''}`}
            data-testid="dice-total"
          >
            {total}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="dice-continue-btn"
            onClick={handleContinue}
          >
            {t.diceContinue}
          </button>
        </div>
      </div>
    </div>
  );
}
