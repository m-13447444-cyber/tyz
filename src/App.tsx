import { AlertOctagon, Settings, TriangleAlert, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GearShifter } from './components/GearShifter';
import { IntroScreen } from './components/IntroScreen';
import { PedalControls } from './components/PedalControls';
import { QuarkyTelemetryCenter } from './components/QuarkyTelemetryCenter';
import { SettingsModal } from './components/SettingsModal';
import { SteeringWheel } from './components/SteeringWheel';
import { useQuarkyBridge } from './hooks/useQuarkyBridge';
import type { GearPosition } from './types/quarky';

export default function App() {
  const [inCockpit, setInCockpit] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hornActive, setHornActive] = useState(false);
  const [blinkOn, setBlinkOn] = useState(true);
  const [isVehicleMoving, setIsVehicleMoving] = useState(false);
  const [shiftBlockedNotice, setShiftBlockedNotice] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const hornOscRef = useRef<{ osc1: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null>(null);
  const shiftBlockedTimerRef = useRef<number | null>(null);

  const {
    state,
    kinematics,
    updateControl,
    sendPictobloxCommand,
    resetSession,
  } = useQuarkyBridge();

  const ensureAudioContext = useCallback((): AudioContext | null => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  const playSignalClick = useCallback(
    (isOnPhase: boolean) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(isOnPhase ? 980 : 720, now);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.035);
      } catch {
        // Ignore audio errors
      }
    },
    [ensureAudioContext]
  );

  const anySignalActive =
    state.hazard ||
    kinematics.effectiveLeftSignal ||
    kinematics.effectiveRightSignal;

  // Emergency Stop audible alarm siren when E-Stop is engaged
  useEffect(() => {
    if (!inCockpit || !state.eStop) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const triggerAlarmPulse = (highTone: boolean) => {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(highTone ? 920 : 680, now);
        gain.gain.setValueAtTime(0.09, now);
        gain.gain.exponentialRampToValueAtTime(0.002, now + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.23);
      } catch {
        // Ignore audio errors
      }
    };

    let high = true;
    triggerAlarmPulse(high);
    if (prefersReducedMotion) return;

    const alarmTimer = window.setInterval(() => {
      high = !high;
      triggerAlarmPulse(high);
    }, 280);

    return () => window.clearInterval(alarmTimer);
  }, [inCockpit, state.eStop, ensureAudioContext]);

  useEffect(() => {
    if (!anySignalActive) {
      setBlinkOn(false);
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    setBlinkOn(true);
    if (!state.eStop) {
      playSignalClick(true);
    }
    if (prefersReducedMotion) return;

    const timer = window.setInterval(() => {
      setBlinkOn((prev) => {
        const next = !prev;
        if (!state.eStop) {
          playSignalClick(next);
        }
        return next;
      });
    }, 420);

    return () => window.clearInterval(timer);
  }, [anySignalActive, state.eStop, state.hazard, state.leftSignal, state.rightSignal, playSignalClick]);

  const stopHornSound = useCallback(() => {
    const active = hornOscRef.current;
    if (active) {
      try {
        active.osc1.stop();
        active.osc2.stop();
        active.osc1.disconnect();
        active.osc2.disconnect();
        active.gain.disconnect();
      } catch {
        // Ignore if already stopped
      }
      hornOscRef.current = null;
    }
    setHornActive(false);
  }, []);

  const startHornSound = useCallback(() => {
    setHornActive(true);
    sendPictobloxCommand({
      source: 'cockpit',
      action: 'buzzer',
      label: 'Horn Active',
      buzzerHz: 440,
    });

    const ctx = ensureAudioContext();
    if (!ctx || hornOscRef.current) return;
    try {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc1.type = 'sawtooth';
      osc2.type = 'sawtooth';
      osc1.frequency.value = 415;
      osc2.frequency.value = 523.25;
      gain.gain.value = 0.08;

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);
      osc1.start();
      osc2.start();
      hornOscRef.current = { osc1, osc2, gain };
    } catch {
      // Ignore audio errors
    }
  }, [ensureAudioContext, sendPictobloxCommand]);

  useEffect(() => {
    return () => {
      stopHornSound();
      if (shiftBlockedTimerRef.current) {
        window.clearTimeout(shiftBlockedTimerRef.current);
      }
    };
  }, [stopHornSound]);

  const handleToggleLeftSignal = () => {
    ensureAudioContext();
    if (state.hazard) {
      updateControl({ hazard: false, leftSignal: true, rightSignal: false });
      return;
    }
    updateControl({ leftSignal: !state.leftSignal, rightSignal: false });
  };

  const handleToggleRightSignal = () => {
    ensureAudioContext();
    if (state.hazard) {
      updateControl({ hazard: false, rightSignal: true, leftSignal: false });
      return;
    }
    updateControl({ rightSignal: !state.rightSignal, leftSignal: false });
  };

  const handleSteeringCentered = useCallback(() => {
    if (state.leftSignal || state.rightSignal) {
      updateControl({ leftSignal: false, rightSignal: false });
    }
  }, [state.leftSignal, state.rightSignal, updateControl]);

  const handleToggleHazard = () => {
    ensureAudioContext();
    updateControl({ hazard: !state.hazard });
  };

  const handleToggleEStop = () => {
    ensureAudioContext();
    if (!state.eStop) {
      updateControl({ eStop: true, hazard: true, throttle: 0, brake: 100 });
    } else {
      updateControl({ eStop: false, hazard: false, brake: 0 });
    }
  };

  const handleMovingChange = useCallback((moving: boolean) => {
    setIsVehicleMoving(moving);
    if (!moving) {
      setShiftBlockedNotice(false);
      if (shiftBlockedTimerRef.current) {
        window.clearTimeout(shiftBlockedTimerRef.current);
        shiftBlockedTimerRef.current = null;
      }
    }
  }, []);

  const handleGearChange = useCallback(
    (nextGear: GearPosition) => {
      if (nextGear === state.gear) return;
      if ((state.gear === 'D' || state.gear === 'R') && isVehicleMoving) {
        setShiftBlockedNotice(true);
        if (shiftBlockedTimerRef.current) {
          window.clearTimeout(shiftBlockedTimerRef.current);
        }
        shiftBlockedTimerRef.current = window.setTimeout(() => {
          setShiftBlockedNotice(false);
          shiftBlockedTimerRef.current = null;
        }, 1800);
        return;
      }
      setShiftBlockedNotice(false);
      updateControl({ gear: nextGear });
    },
    [isVehicleMoving, state.gear, updateControl]
  );

  const handleLeaveSession = async () => {
    stopHornSound();
    setIsVehicleMoving(false);
    setShiftBlockedNotice(false);
    await resetSession();
    setSettingsOpen(false);
    setInCockpit(false);
  };

  if (!inCockpit) {
    return <IntroScreen onEnterCockpit={() => setInCockpit(true)} />;
  }

  const hazardLit = state.hazard && blinkOn;

  return (
    <div className="h-dvh w-screen bg-black text-zinc-100 relative overflow-hidden flex flex-col justify-between p-2.5 sm:p-3.5 select-none">
      {/* Top Bar: Top-Left Logo + 'YOUR RELIABLE PARTNER' & Top-Right Horn, Hazard, E-Stop, Settings */}
      <header className="relative z-20 flex items-start justify-between gap-3 shrink-0">
        {/* Top-Left: Quarky Logo & Tagline */}
        <div className="flex items-center gap-2.5">
          <img
            src="/assets/aistudio/image_8e367a84.png"
            alt="Quarky Logo"
            className="h-20 w-20 sm:h-28 sm:w-28 object-contain shrink-0"
            draggable={false}
          />
          <span className="font-tech uppercase text-[11px] sm:text-xs font-semibold tracking-[0.22em] text-zinc-200 whitespace-nowrap">
            YOUR RELIABLE PARTNER
          </span>
        </div>

        {/* Top-Right: Horn, Hazard, Emergency Stop, and Settings at far top-right */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              startHornSound();
            }}
            onPointerUp={stopHornSound}
            onPointerLeave={stopHornSound}
            onPointerCancel={stopHornSound}
            onKeyDown={(e) => {
              if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                e.preventDefault();
                startHornSound();
              }
            }}
            onKeyUp={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                stopHornSound();
              }
            }}
            aria-pressed={hornActive}
            aria-label="Horn"
            style={{ touchAction: 'none' }}
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center gap-1.5 text-xs font-display font-semibold tracking-wide transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 whitespace-nowrap shrink-0 ${
              hornActive
                ? 'bg-amber-200 border-amber-100 text-black shadow-[0_0_20px_rgba(254,240,138,0.5)]'
                : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
            }`}
          >
            <Volume2 className="w-4 h-4" />
            <span>Horn</span>
          </button>

          <button
            type="button"
            onClick={handleToggleHazard}
            aria-pressed={state.hazard}
            aria-label="Hazard double flash"
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center gap-1.5 text-xs font-display font-semibold tracking-wide cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 whitespace-nowrap shrink-0 ${
              hazardLit
                ? 'bg-amber-200/30 border-amber-200 text-amber-100 shadow-[0_0_18px_rgba(254,240,138,0.45)]'
                : state.hazard
                  ? 'bg-amber-200/5 border-amber-200/25 text-amber-200/45'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
            }`}
          >
            <TriangleAlert className="w-4 h-4" />
            <span>Hazard</span>
          </button>

          <button
            type="button"
            onClick={handleToggleEStop}
            aria-pressed={state.eStop}
            aria-label="Emergency stop"
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center gap-1.5 text-xs font-display font-bold tracking-wider uppercase transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 whitespace-nowrap shrink-0 ${
              state.eStop
                ? 'bg-rose-600 border-rose-400 text-white shadow-[0_0_24px_rgba(244,63,94,0.65)]'
                : 'bg-rose-950/70 border-rose-700/80 text-rose-200 hover:bg-rose-900/80 hover:border-rose-500'
            }`}
          >
            <AlertOctagon className="w-4 h-4" />
            <span>{state.eStop ? 'E-Stop Active' : 'E-Stop'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open settings and session options"
            className="min-w-[44px] min-h-[44px] px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-200 hover:bg-zinc-900 hover:border-zinc-700 hover:text-white flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 shrink-0"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Upper-Center of Screen: Enlarged Quarky Vehicle Model & Gauges */}
      <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center pb-[8vh] sm:pb-[9vh]">
        <QuarkyTelemetryCenter
          state={state}
          kinematics={kinematics}
          blinkOn={blinkOn}
          onMovingChange={handleMovingChange}
        />
      </div>

      {/* N / P Gear Immobilized or Speed > 0 Shift-Lock Popup Banner */}
      {(shiftBlockedNotice || state.gear === 'N' || state.gear === 'P') && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed top-16 sm:top-20 left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-xl bg-zinc-950/95 border border-red-500/75 shadow-[0_0_24px_rgba(239,68,68,0.28)] flex items-center gap-2 whitespace-nowrap"
        >
          <span className="font-display font-bold text-xs sm:text-sm tracking-wider uppercase text-red-400">
            {shiftBlockedNotice
              ? `Speed Must Be 0 to Shift Out of ${state.gear}`
              : `Gear ${state.gear} · Vehicle Cannot Move`}
          </span>
        </div>
      )}

      {/* Right Side: Compact Gear Display & Drag Lever (D, N, P, R) */}
      <aside
        aria-label="Gear transmission lever"
        className="absolute right-2.5 sm:right-4 top-[42%] -translate-y-1/2 z-20"
      >
        <GearShifter
          gear={state.gear}
          eStop={state.eStop}
          shiftLocked={(state.gear === 'D' || state.gear === 'R') && isVehicleMoving}
          shiftBlocked={shiftBlockedNotice}
          onGearChange={handleGearChange}
        />
      </aside>

      {/* Bottom Corners: Bottom-Left Steering Wheel + Turn Signals & Bottom-Right Brake/Throttle */}
      <footer className="relative z-20 flex items-end justify-between gap-4 shrink-0 mt-auto">
        <SteeringWheel
          angle={state.steeringAngle}
          leftActive={kinematics.effectiveLeftSignal}
          rightActive={kinematics.effectiveRightSignal}
          blinkOn={blinkOn}
          onAngleChange={(steeringAngle) => updateControl({ steeringAngle })}
          onSteeringCentered={handleSteeringCentered}
          onToggleLeftSignal={handleToggleLeftSignal}
          onToggleRightSignal={handleToggleRightSignal}
        />

        <PedalControls
          throttle={state.throttle}
          brake={state.brake}
          eStop={state.eStop}
          onThrottleChange={(throttle) => updateControl({ throttle })}
          onBrakeChange={(brake) => updateControl({ brake })}
        />
      </footer>

      <SettingsModal
        open={settingsOpen}
        inCockpit={true}
        onClose={() => setSettingsOpen(false)}
        onLeaveSession={handleLeaveSession}
        onResetVehicle={resetSession}
      />
    </div>
  );
}
