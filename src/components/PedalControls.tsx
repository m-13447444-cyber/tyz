import { useCallback, useEffect, useRef } from 'react';
import { clamp } from '../types/quarky';

interface PedalControlsProps {
  throttle: number;
  brake: number;
  eStop: boolean;
  onThrottleChange: (val: number) => void;
  onBrakeChange: (val: number) => void;
}

interface VerticalPedalProps {
  ariaLabel: string;
  value: number;
  accent: 'throttle' | 'brake';
  heightClass: string;
  disabled?: boolean;
  onChange: (val: number) => void;
}

function VerticalPedal({
  ariaLabel,
  value,
  accent,
  heightClass,
  disabled = false,
  onChange,
}: VerticalPedalProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);

  const draggingRef = useRef(false);
  const animFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const smoothValRef = useRef<number>(value);
  const lastSentIntRef = useRef<number>(value);
  const lastEmitTimeRef = useRef<number>(0);

  const applyVisualHeight = useCallback(
    (pct: number) => {
      if (fillRef.current) {
        fillRef.current.style.height = `${pct.toFixed(2)}%`;
      }
      if (thumbRef.current) {
        thumbRef.current.style.bottom = `calc(${pct.toFixed(2)}% - 14px)`;
      }
      if (trackRef.current) {
        const isThrottle = accent === 'throttle';
        trackRef.current.style.borderColor =
          pct > 0.5
            ? isThrottle
              ? 'rgba(52, 211, 153, 0.75)'
              : 'rgba(244, 63, 94, 0.85)'
            : 'rgb(39, 39, 42)';
      }
    },
    [accent]
  );

  useEffect(() => {
    if (!draggingRef.current && animFrameRef.current === null) {
      smoothValRef.current = value;
      lastSentIntRef.current = value;
      applyVisualHeight(value);
    }
  }, [value, applyVisualHeight]);

  const stopSpring = useCallback(() => {
    if (animFrameRef.current !== null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const emitThrottled = useCallback(
    (pct: number, force = false) => {
      const rounded = Math.round(pct);
      const now = performance.now();
      if (
        force ||
        (rounded !== lastSentIntRef.current && now - lastEmitTimeRef.current >= 20)
      ) {
        lastSentIntRef.current = rounded;
        lastEmitTimeRef.current = now;
        onChange(rounded);
      }
    },
    [onChange]
  );

  const updateFromClientY = useCallback(
    (clientY: number) => {
      const el = trackRef.current;
      if (!el || disabled) return;
      const rect = el.getBoundingClientRect();
      const ratio = clamp(1 - (clientY - rect.top) / rect.height, 0, 1);
      const exactPct = ratio * 100;
      smoothValRef.current = exactPct;
      applyVisualHeight(exactPct);
      // Force immediate emit when crossing 0 boundary so brake light activates instantly
      const force =
        (exactPct > 0 && lastSentIntRef.current === 0) ||
        (exactPct === 0 && lastSentIntRef.current > 0);
      emitThrottled(exactPct, force);
    },
    [applyVisualHeight, disabled, emitThrottled]
  );

  const springToZero = useCallback(() => {
    if (disabled) return;
    stopSpring();
    lastTimeRef.current = performance.now();

    const step = (now: number) => {
      if (draggingRef.current) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTimeRef.current) / 1000));
      lastTimeRef.current = now;

      const cur = smoothValRef.current;
      const dropSpeed = Math.max(cur * 18, 520);
      const next = cur - dropSpeed * dt;

      if (next <= 0.4) {
        smoothValRef.current = 0;
        applyVisualHeight(0);
        emitThrottled(0, true);
        animFrameRef.current = null;
        return;
      }

      smoothValRef.current = next;
      applyVisualHeight(next);
      emitThrottled(next);
      animFrameRef.current = window.requestAnimationFrame(step);
    };

    animFrameRef.current = window.requestAnimationFrame(step);
  }, [applyVisualHeight, disabled, emitThrottled, stopSpring]);

  useEffect(() => {
    return () => stopSpring();
  }, [stopSpring]);

  const isThrottle = accent === 'throttle';
  const fillClass = isThrottle
    ? 'bg-gradient-to-t from-emerald-600/90 via-emerald-400/95 to-amber-200'
    : 'bg-gradient-to-t from-rose-800/95 via-rose-500 to-red-400';

  return (
    <div className="flex flex-col items-center select-none">
      <div
        ref={trackRef}
        role="slider"
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        tabIndex={0}
        onPointerDown={(e) => {
          if (disabled) return;
          e.preventDefault();
          stopSpring();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingRef.current = true;
          updateFromClientY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateFromClientY(e.clientY);
        }}
        onPointerUp={(e) => {
          if (!draggingRef.current) return;
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          emitThrottled(smoothValRef.current, true);
          springToZero();
        }}
        onPointerCancel={(e) => {
          if (!draggingRef.current) return;
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          emitThrottled(smoothValRef.current, true);
          springToZero();
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            const next = clamp(smoothValRef.current + 10, 0, 100);
            smoothValRef.current = next;
            applyVisualHeight(next);
            onChange(Math.round(next));
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            const next = clamp(smoothValRef.current - 10, 0, 100);
            smoothValRef.current = next;
            applyVisualHeight(next);
            onChange(Math.round(next));
          }
        }}
        style={{ touchAction: 'none', borderColor: 'rgb(39, 39, 42)' }}
        className={`relative w-[90px] sm:w-[106px] ${heightClass} rounded-2xl bg-zinc-950 border overflow-hidden cursor-ns-resize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200`}
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-2.5 inset-y-3 flex flex-col justify-between pointer-events-none z-10"
        >
          {[0, 1, 2, 3, 4, 5].map((tick) => (
            <div key={tick} className="w-full h-px bg-white/10" />
          ))}
        </div>

        <div
          ref={fillRef}
          aria-hidden="true"
          style={{ height: `${value}%` }}
          className={`absolute bottom-0 inset-x-0 ${fillClass} will-change-[height]`}
        />

        <div
          ref={thumbRef}
          aria-hidden="true"
          style={{ bottom: `calc(${value}% - 14px)` }}
          className="absolute left-2 right-2 h-7 rounded-lg bg-zinc-900/95 border border-zinc-500/85 shadow-md flex items-center justify-center pointer-events-none z-20 will-change-[bottom]"
        >
          <div className="w-8 h-0.5 rounded-full bg-zinc-300" />
        </div>
      </div>
    </div>
  );
}

export function PedalControls({
  throttle,
  brake,
  eStop,
  onThrottleChange,
  onBrakeChange,
}: PedalControlsProps) {
  return (
    <div className="flex items-end gap-3 sm:gap-4 select-none">
      {/* Brake pedal: shorter height than Throttle, scaled cleanly to viewport */}
      <VerticalPedal
        ariaLabel="Brake"
        value={eStop ? 100 : brake}
        accent="brake"
        heightClass="h-[clamp(150px,24vh,215px)]"
        disabled={eStop}
        onChange={onBrakeChange}
      />

      {/* Throttle pedal: taller height, scaled cleanly to viewport */}
      <VerticalPedal
        ariaLabel="Throttle"
        value={eStop ? 0 : throttle}
        accent="throttle"
        heightClass="h-[clamp(215px,33vh,295px)]"
        disabled={eStop}
        onChange={onThrottleChange}
      />
    </div>
  );
}
