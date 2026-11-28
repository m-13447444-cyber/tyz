import { useCallback, useRef } from 'react';
import {
  clamp,
  GEAR_META,
  GEAR_ORDER,
  type GearPosition,
} from '../types/quarky';

interface GearShifterProps {
  gear: GearPosition;
  eStop: boolean;
  shiftLocked?: boolean;
  shiftBlocked?: boolean;
  onGearChange: (gear: GearPosition) => void;
}

export function GearShifter({
  gear,
  eStop,
  shiftLocked = false,
  shiftBlocked = false,
  onGearChange,
}: GearShifterProps) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const activeIndex = GEAR_ORDER.indexOf(gear);
  const thumbPercent = (activeIndex / (GEAR_ORDER.length - 1)) * 100;

  const pickGearFromClientY = useCallback(
    (clientY: number) => {
      const el = railRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const ratio = clamp((clientY - rect.top) / rect.height, 0, 1);
      const index = Math.round(ratio * (GEAR_ORDER.length - 1));
      const selected = GEAR_ORDER[index];
      if (selected && selected !== gear) {
        onGearChange(selected);
      }
    },
    [gear, onGearChange]
  );

  const meta = GEAR_META[gear];

  return (
    <div className="flex items-center gap-1.5 select-none bg-zinc-950/90 border border-zinc-800/90 rounded-xl p-2">
      {/* Gear letter buttons only (no text labels beside DNPR) */}
      <div className="flex flex-col justify-between h-[126px] py-0.5">
        {GEAR_ORDER.map((g) => {
          const isActive = g === gear;
          return (
            <button
              key={g}
              type="button"
              onClick={() => onGearChange(g)}
              aria-pressed={isActive}
              aria-label={`Gear ${g}`}
              className={`min-w-[30px] min-h-[28px] px-1.5 rounded-md flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 ${
                isActive
                  ? g === 'R'
                    ? 'bg-amber-200/15 text-amber-200'
                    : g === 'D'
                      ? 'bg-emerald-400/15 text-emerald-300'
                      : g === 'N'
                        ? 'bg-sky-400/15 text-sky-300'
                        : 'bg-zinc-800 text-white'
                  : shiftLocked
                    ? 'text-zinc-700 cursor-not-allowed'
                    : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <span className="font-display font-bold text-sm leading-none">
                {g}
              </span>
            </button>
          );
        })}
      </div>

      {/* Compact draggable mechanical lever rail */}
      <div
        ref={railRef}
        role="slider"
        aria-label="Gear shifter lever"
        aria-valuemin={1}
        aria-valuemax={4}
        aria-valuenow={activeIndex + 1}
        aria-valuetext={`${meta.code} ${meta.title}`}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingRef.current = true;
          pickGearFromClientY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          pickGearFromClientY(e.clientY);
        }}
        onPointerUp={(e) => {
          if (!draggingRef.current) return;
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerCancel={(e) => {
          if (!draggingRef.current) return;
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onGearChange(GEAR_ORDER[Math.max(0, activeIndex - 1)]);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onGearChange(
              GEAR_ORDER[Math.min(GEAR_ORDER.length - 1, activeIndex + 1)]
            );
          }
        }}
        style={{ touchAction: 'none' }}
        className="relative w-9 h-[126px] rounded-lg bg-black border border-zinc-800 flex items-center justify-center cursor-ns-resize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
      >
        <div
          aria-hidden="true"
          className="w-1 h-[98px] rounded-full bg-zinc-800 relative"
        >
          {GEAR_ORDER.map((g, idx) => (
            <div
              key={g}
              style={{ top: `${(idx / (GEAR_ORDER.length - 1)) * 100}%` }}
              className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-0.5 bg-zinc-600"
            />
          ))}
        </div>

        <div
          aria-hidden="true"
          style={{ top: `calc(14px + ${thumbPercent * 0.98}px)` }}
          className={`absolute left-1 right-1 -translate-y-1/2 h-7 rounded-md border shadow-md flex items-center justify-center transition-[top] duration-100 pointer-events-none ${
            shiftBlocked
              ? 'bg-red-950 border-red-400 shadow-[0_0_12px_rgba(248,113,113,0.5)]'
              : eStop
                ? 'bg-rose-950 border-rose-500/80'
                : 'bg-zinc-800 border-zinc-500'
          }`}
        >
          <span className="font-display font-bold text-[10px] text-white leading-none">
            {gear}
          </span>
        </div>
      </div>
    </div>
  );
}
