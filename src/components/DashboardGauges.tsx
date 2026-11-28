interface AnalogDialProps {
  title: string;
  unit: string;
  value: number;
  max: number;
  ticks: number[];
  accentColor: string;
  redlineFrom?: number;
}

const START_ANGLE = -130;
const END_ANGLE = 130;
const SWEEP = END_ANGLE - START_ANGLE;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

export function AnalogDial({
  title,
  unit,
  value,
  max,
  ticks,
  accentColor,
  redlineFrom,
}: AnalogDialProps) {
  const clamped = Math.min(max, Math.max(0, value));
  const ratio = max > 0 ? clamped / max : 0;
  const needleAngle = START_ANGLE + ratio * SWEEP;
  const activeEnd = Math.max(START_ANGLE + 0.5, needleAngle);
  const redlineAngle =
    typeof redlineFrom === 'number'
      ? START_ANGLE + (Math.min(max, redlineFrom) / max) * SWEEP
      : null;

  return (
    <div className="relative w-[clamp(140px,28vmin,295px)] h-[clamp(140px,28vmin,295px)] select-none shrink-0">
      <svg viewBox="0 0 160 160" className="w-full h-full" aria-label={title}>
        {/* Outer EV bezel */}
        <circle
          cx="80"
          cy="80"
          r="75"
          fill="#050507"
          stroke="#27272a"
          strokeWidth="2"
        />
        <circle
          cx="80"
          cy="80"
          r="70"
          fill="none"
          stroke="rgba(255,255,255,0.05)"
          strokeWidth="1"
        />

        {/* Background arc track */}
        <path
          d={describeArc(80, 80, 58, START_ANGLE, END_ANGLE)}
          fill="none"
          stroke="#18181b"
          strokeWidth="6.5"
          strokeLinecap="round"
        />

        {/* Subtle redline zone */}
        {redlineAngle !== null && (
          <path
            d={describeArc(80, 80, 58, redlineAngle, END_ANGLE)}
            fill="none"
            stroke="rgba(244, 63, 94, 0.35)"
            strokeWidth="6.5"
            strokeLinecap="round"
          />
        )}

        {/* Dynamic filled arc */}
        {ratio > 0.004 && (
          <path
            d={describeArc(80, 80, 58, START_ANGLE, activeEnd)}
            fill="none"
            stroke={accentColor}
            strokeWidth="6.5"
            strokeLinecap="round"
          />
        )}

        {/* Major scale ticks & numbers */}
        {ticks.map((tickVal) => {
          const tRatio = tickVal / max;
          const deg = START_ANGLE + tRatio * SWEEP;
          const outer = polarToCartesian(80, 80, 62, deg);
          const inner = polarToCartesian(80, 80, 54, deg);
          const labelPos = polarToCartesian(80, 80, 42, deg);
          const isRed =
            typeof redlineFrom === 'number' && tickVal >= redlineFrom;
          return (
            <g key={tickVal}>
              <line
                x1={inner.x}
                y1={inner.y}
                x2={outer.x}
                y2={outer.y}
                stroke={isRed ? '#f43f5e' : '#71717a'}
                strokeWidth="1.5"
              />
              <text
                x={labelPos.x}
                y={labelPos.y + 3}
                textAnchor="middle"
                fill={isRed ? '#fda4af' : '#a1a1aa'}
                fontSize="8"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="600"
              >
                {tickVal}
              </text>
            </g>
          );
        })}

        {/* Minor intermediate ticks */}
        {Array.from({ length: (ticks.length - 1) * 2 + 1 }).map((_, idx) => {
          if (idx % 2 === 0) return null;
          const deg = START_ANGLE + (idx / ((ticks.length - 1) * 2)) * SWEEP;
          const outer = polarToCartesian(80, 80, 61, deg);
          const inner = polarToCartesian(80, 80, 56, deg);
          return (
            <line
              key={idx}
              x1={inner.x}
              y1={inner.y}
              x2={outer.x}
              y2={outer.y}
              stroke="#3f3f46"
              strokeWidth="1"
            />
          );
        })}

        {/* Title */}
        <text
          x="80"
          y="58"
          textAnchor="middle"
          fill="#71717a"
          fontSize="7.5"
          fontFamily="Orbitron, Chakra Petch, sans-serif"
          fontWeight="600"
          letterSpacing="1"
        >
          {title}
        </text>

        {/* Numeric readout */}
        <text
          x="80"
          y="116"
          textAnchor="middle"
          fill="#f4f4f5"
          fontSize="16"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="700"
        >
          {Math.round(clamped)}
        </text>
        <text
          x="80"
          y="128"
          textAnchor="middle"
          fill="#71717a"
          fontSize="7"
          fontFamily="JetBrains Mono, monospace"
        >
          {unit}
        </text>

        {/* Needle */}
        <g transform={`rotate(${needleAngle} 80 80)`}>
          <polygon points="78.2,84 81.8,84 80.6,25 79.4,25" fill="#ef4444" />
          <circle
            cx="80"
            cy="80"
            r="6"
            fill="#18181b"
            stroke="#ef4444"
            strokeWidth="1.5"
          />
        </g>
      </svg>
    </div>
  );
}
