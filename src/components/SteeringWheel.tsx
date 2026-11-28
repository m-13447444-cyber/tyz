import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { clamp } from '../types/quarky';

interface SteeringWheelProps {
  angle: number;
  leftActive: boolean;
  rightActive: boolean;
  blinkOn: boolean;
  onAngleChange: (angle: number) => void;
  onSteeringCentered: () => void;
  onToggleLeftSignal: () => void;
  onToggleRightSignal: () => void;
}

function normalizeDelta(deg: number): number {
  let d = deg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

const MIN_RETURN_SPEED_DEG_PER_SEC = 220;

export function SteeringWheel({
  angle,
  leftActive,
  rightActive,
  blinkOn,
  onAngleChange,
  onSteeringCentered,
  onToggleLeftSignal,
  onToggleRightSignal,
}: SteeringWheelProps) {
  const wheelHitboxRef = useRef<HTMLDivElement | null>(null);
  const wheelBodyRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const wasTurnedRef = useRef(false);
  const lastPointerAngleRef = useRef(0);
  const exactAngleRef = useRef(angle);
  const lastSentIntRef = useRef(angle);
  const lastEmitTimeRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);

  const applyVisualTransform = useCallback((deg: number) => {
    if (wheelBodyRef.current) {
      wheelBodyRef.current.style.transform = `rotate(${deg.toFixed(2)}deg)`;
    }
  }, []);

  useEffect(() => {
    if (!draggingRef.current && animFrameRef.current === null) {
      exactAngleRef.current = angle;
      lastSentIntRef.current = angle;
      applyVisualTransform(angle);
    }
  }, [angle, applyVisualTransform]);

  const stopReturnAnimation = useCallback(() => {
    if (animFrameRef.current !== null) {
      window.cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const emitAngleThrottled = useCallback(
    (deg: number, force = false) => {
      const rounded = Math.round(deg);
      const now = performance.now();
      if (
        force ||
        (rounded !== lastSentIntRef.current && now - lastEmitTimeRef.current >= 24)
      ) {
        lastSentIntRef.current = rounded;
        lastEmitTimeRef.current = now;
        onAngleChange(rounded);
      }
    },
    [onAngleChange]
  );

  const getPointerAngle = useCallback((clientX: number, clientY: number) => {
    const el = wheelHitboxRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    stopReturnAnimation();
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    if (Math.abs(exactAngleRef.current) > 8) {
      wasTurnedRef.current = true;
    }
    lastPointerAngleRef.current = getPointerAngle(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const nextPointerAngle = getPointerAngle(e.clientX, e.clientY);
    const delta = normalizeDelta(nextPointerAngle - lastPointerAngleRef.current);
    lastPointerAngleRef.current = nextPointerAngle;

    const updated = clamp(exactAngleRef.current + delta, -360, 360);
    if (Math.abs(updated) > 8) {
      wasTurnedRef.current = true;
    }
    exactAngleRef.current = updated;
    applyVisualTransform(updated);
    emitAngleThrottled(updated);
  };

  const startAutoCenter = useCallback(() => {
    stopReturnAnimation();
    lastFrameTimeRef.current = performance.now();

    const step = (now: number) => {
      if (draggingRef.current) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTimeRef.current) / 1000));
      lastFrameTimeRef.current = now;

      const cur = exactAngleRef.current;
      const speed = Math.max(MIN_RETURN_SPEED_DEG_PER_SEC, Math.abs(cur) * 4.5);
      const stepDeg = speed * dt;

      if (Math.abs(cur) <= stepDeg || Math.abs(cur) < 0.35) {
        exactAngleRef.current = 0;
        applyVisualTransform(0);
        emitAngleThrottled(0, true);
        animFrameRef.current = null;
        if (wasTurnedRef.current) {
          wasTurnedRef.current = false;
          onSteeringCentered();
        }
        return;
      }

      const next = cur > 0 ? cur - stepDeg : cur + stepDeg;
      exactAngleRef.current = next;
      applyVisualTransform(next);
      emitAngleThrottled(next);
      animFrameRef.current = window.requestAnimationFrame(step);
    };

    animFrameRef.current = window.requestAnimationFrame(step);
  }, [applyVisualTransform, emitAngleThrottled, onSteeringCentered, stopReturnAnimation]);

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    emitAngleThrottled(exactAngleRef.current, true);
    startAutoCenter();
  };

  useEffect(() => {
    return () => stopReturnAnimation();
  }, [stopReturnAnimation]);

  const leftLit = leftActive && blinkOn;
  const rightLit = rightActive && blinkOn;

  return (
    <div className="flex flex-col items-center select-none">
      {/* Slightly smaller Left/Right Turn Signal Buttons above steering wheel */}
      <div className="w-full flex items-center justify-between gap-3 mb-1.5 px-1">
        <button
          type="button"
          onClick={onToggleLeftSignal}
          aria-pressed={leftActive}
          aria-label="Left turn signal"
          className={`min-w-[54px] min-h-[42px] px-3.5 py-2 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-mono-tech font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 ${
            leftLit
              ? 'bg-amber-200/30 border-amber-200 text-amber-100 shadow-[0_0_18px_rgba(254,240,138,0.5)]'
              : leftActive
                ? 'bg-amber-200/5 border-amber-200/25 text-amber-200/45'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          }`}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>L</span>
        </button>

        <button
          type="button"
          onClick={onToggleRightSignal}
          aria-pressed={rightActive}
          aria-label="Right turn signal"
          className={`min-w-[54px] min-h-[42px] px-3.5 py-2 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-mono-tech font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 ${
            rightLit
              ? 'bg-amber-200/30 border-amber-200 text-amber-100 shadow-[0_0_18px_rgba(254,240,138,0.5)]'
              : rightActive
                ? 'bg-amber-200/5 border-amber-200/25 text-amber-200/45'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          }`}
        >
          <span>R</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Slightly smaller Steering Wheel (-360° to +360°) */}
      <div
        ref={wheelHitboxRef}
        role="slider"
        aria-label="Steering wheel"
        aria-valuemin={-360}
        aria-valuemax={360}
        aria-valuenow={Math.round(angle)}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            const next = clamp(exactAngleRef.current - 30, -360, 360);
            if (Math.abs(next) > 8) wasTurnedRef.current = true;
            exactAngleRef.current = next;
            applyVisualTransform(next);
            onAngleChange(Math.round(next));
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            const next = clamp(exactAngleRef.current + 30, -360, 360);
            if (Math.abs(next) > 8) wasTurnedRef.current = true;
            exactAngleRef.current = next;
            applyVisualTransform(next);
            onAngleChange(Math.round(next));
          } else if (e.key === '0' || e.key === ' ') {
            e.preventDefault();
            exactAngleRef.current = 0;
            applyVisualTransform(0);
            onAngleChange(0);
            if (wasTurnedRef.current) {
              wasTurnedRef.current = false;
              onSteeringCentered();
            }
          }
        }}
        style={{ touchAction: 'none' }}
        className="relative w-[clamp(185px,35vmin,335px)] h-[clamp(185px,35vmin,335px)] rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
      >
        <svg
          viewBox="0 0 220 220"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <circle
            cx="110"
            cy="110"
            r="105"
            fill="none"
            stroke="rgba(255,255,255,0.09)"
            strokeWidth="1.5"
            strokeDasharray="4 6"
          />
          <line
            x1="110"
            y1="2"
            x2="110"
            y2="12"
            stroke="rgba(254,240,138,0.65)"
            strokeWidth="2.5"
          />
        </svg>

        <div
          ref={wheelBodyRef}
          style={{ transform: `rotate(${angle}deg)` }}
          className="w-[88%] h-[88%] rounded-full relative flex items-center justify-center will-change-transform"
        >
          <svg
            viewBox="0 0 200 200"
            className="w-full h-full drop-shadow-[0_14px_32px_rgba(0,0,0,0.95)]"
            aria-hidden="true"
          >
            <circle
              cx="100"
              cy="100"
              r="84"
              fill="none"
              stroke="#1f2937"
              strokeWidth="22"
            />
            <circle
              cx="100"
              cy="100"
              r="84"
              fill="none"
              stroke="#3f3f46"
              strokeWidth="15"
            />
            <path
              d="M 92 16 A 84 84 0 0 1 108 16"
              fill="none"
              stroke="#fef08a"
              strokeWidth="15"
              strokeLinecap="butt"
            />
            <path
              d="M 22 95 L 74 95 L 74 111 L 22 111 Z"
              fill="#27272a"
              stroke="#52525b"
              strokeWidth="1.5"
            />
            <path
              d="M 126 95 L 178 95 L 178 111 L 126 111 Z"
              fill="#27272a"
              stroke="#52525b"
              strokeWidth="1.5"
            />
            <path
              d="M 90 126 L 110 126 L 110 179 L 90 179 Z"
              fill="#27272a"
              stroke="#52525b"
              strokeWidth="1.5"
            />
            <circle
              cx="100"
              cy="100"
              r="34"
              fill="#000000"
              stroke="#52525b"
              strokeWidth="2.5"
            />
          </svg>

          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="w-[31%] h-[31%] rounded-full bg-black border border-amber-200/40 overflow-hidden flex items-center justify-center p-1.5">
              <img
                src="/assets/aistudio/image_8e367a84.png"
                alt="Quarky emblem"
                className="w-full h-full object-contain"
                draggable={false}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
