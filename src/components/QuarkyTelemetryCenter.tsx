import { useEffect, useRef, useState } from 'react';
import {
  clamp,
  type QuarkyKinematics,
  type QuarkyVehicleState,
} from '../types/quarky';
import { AnalogDial } from './DashboardGauges';

interface QuarkyTelemetryCenterProps {
  state: QuarkyVehicleState;
  kinematics: QuarkyKinematics;
  blinkOn: boolean;
  onMovingChange?: (isMoving: boolean) => void;
}

// Modern EV physical constants (Xiaomi SU7-class 245/45 R19 tire: D = 0.703m -> circumference = 2.209m)
const TIRE_CIRCUMFERENCE_M = Math.PI * 0.703;
const MAX_FORWARD_KMH = 160;
const MAX_REVERSE_KMH = 40;
const MAX_DIAL_SPEED_KMH = 160;
const MAX_DIAL_TIRE_RPM = 1200;

export function QuarkyTelemetryCenter({
  state,
  kinematics,
  blinkOn,
  onMovingChange,
}: QuarkyTelemetryCenterProps) {
  const [simTelemetry, setSimTelemetry] = useState({
    speedKmh: 0,
    tireRpm: 0,
    treadOffset: 0,
  });

  const latestRef = useRef({
    gear: state.gear,
    throttle: state.throttle,
    brake: state.brake,
    eStop: state.eStop,
    pictobloxAction: state.pictobloxCommand.action,
    speedCapPercent: state.pictobloxCommand.speedCapPercent ?? 100,
  });

  useEffect(() => {
    latestRef.current = {
      gear: state.gear,
      throttle: state.throttle,
      brake: state.brake,
      eStop: state.eStop,
      pictobloxAction: state.pictobloxCommand.action,
      speedCapPercent: state.pictobloxCommand.speedCapPercent ?? 100,
    };
  }, [
    state.gear,
    state.throttle,
    state.brake,
    state.eStop,
    state.pictobloxCommand.action,
    state.pictobloxCommand.speedCapPercent,
  ]);

  const onMovingChangeRef = useRef(onMovingChange);
  useEffect(() => {
    onMovingChangeRef.current = onMovingChange;
  }, [onMovingChange]);

  const physicsRef = useRef({
    speedKmh: 0,
    treadOffset: 0,
    lastTime: 0,
    lastMoving: false,
  });

  useEffect(() => {
    let rafId = 0;
    physicsRef.current.lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(
        0.05,
        Math.max(0.001, (now - physicsRef.current.lastTime) / 1000)
      );
      physicsRef.current.lastTime = now;

      const {
        gear,
        throttle,
        brake,
        eStop,
        pictobloxAction,
        speedCapPercent,
      } = latestRef.current;

      let v = physicsRef.current.speedKmh; // scalar speed magnitude in km/h (0..160)
      const capFactor =
        pictobloxAction === 'speed_cap'
          ? clamp(speedCapPercent, 10, 100) / 100
          : 1;
      const gearTopKmh =
        (gear === 'R' ? MAX_REVERSE_KMH : MAX_FORWARD_KMH) * capFactor;

      if (eStop || gear === 'P') {
        // Electronic Park Lock / E-Stop rapid halt
        v = Math.max(0, v - 220 * dt);
        if (v < 0.45) v = 0;
      } else if (gear === 'N' || pictobloxAction === 'ultrasonic_halt') {
        // Neutral / Obstacle halt: no drive torque; gentle 5%/s coast + proportional brake
        const brakeRatio = brake / 100;
        const coastLoss = v * 0.05;
        const brakeLoss = brake > 0 ? Math.max(v * brakeRatio, brakeRatio * 55) : 0;
        v = Math.max(0, v - (coastLoss + brakeLoss) * dt);
        if (v < 0.45) v = 0;
      } else {
        // Modern EV longitudinal dynamics in D or R:
        // Torque-based acceleration against aerodynamic drag (v^2) + rolling resistance
        const throttleNorm = throttle / 100;
        const brakeNorm = brake / 100;

        if (brakeNorm > 0) {
          // Proportional hydraulic + regen braking (5% brake -> 5% proportional speed reduction)
          const coastLoss = throttleNorm === 0 ? v * 0.05 : 0;
          const brakeLoss = Math.max(v * brakeNorm, brakeNorm * 65);
          v = Math.max(0, v - (coastLoss + brakeLoss) * dt);
          if (v < 0.45) v = 0;
        } else if (throttleNorm > 0) {
          // EV motor torque curve: strong launch torque that tapers smoothly toward gearTopKmh
          const speedRatio = clamp(v / Math.max(1, gearTopKmh), 0, 1.2);
          // Power-balanced natural equilibrium speed per throttle position
          const aeroDrag = 28 * speedRatio * speedRatio;
          const driveAccel = throttleNorm * (gear === 'R' ? 24 : 44) * (1 - 0.35 * speedRatio);
          const netAccel = driveAccel - aeroDrag;
          v = clamp(v + netAccel * dt, 0, gearTopKmh);
        } else {
          // Throttle released: gentle 5%/s regen coast
          v = v * Math.max(0, 1 - 0.05 * dt);
          if (v < 0.45) v = 0;
        }
      }

      // Real EV Tire RPM: (v_m_per_s / tire_circumference) * 60
      const speedMs = v / 3.6;
      const baseWheelRpm = (speedMs / TIRE_CIRCUMFERENCE_M) * 60;
      // Subtle realistic launch tire-slip boost under heavy throttle
      const slipFactor =
        (gear === 'D' || gear === 'R') && !eStop && throttle > 20 && brake === 0
          ? 1 + (throttle / 100) * 0.035 * Math.max(0, 1 - v / 80)
          : 1;
      const tireRpm = clamp(baseWheelRpm * slipFactor, 0, MAX_DIAL_TIRE_RPM);

      const direction = gear === 'R' ? -1 : 1;
      const treadDelta = direction * (tireRpm / 60) * 14 * dt;
      physicsRef.current.speedKmh = v;
      physicsRef.current.treadOffset =
        (physicsRef.current.treadOffset + treadDelta + 24) % 24;

      const isMoving = Math.round(v) > 0;
      if (isMoving !== physicsRef.current.lastMoving) {
        physicsRef.current.lastMoving = isMoving;
        onMovingChangeRef.current?.(isMoving);
      }

      setSimTelemetry({
        speedKmh: v,
        tireRpm,
        treadOffset: physicsRef.current.treadOffset,
      });

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const leftSignalLit = kinematics.effectiveLeftSignal && blinkOn;
  const rightSignalLit = kinematics.effectiveRightSignal && blinkOn;
  const brakeLit = kinematics.brakeLightsActive;
  const reverseLit = kinematics.reverseLightsActive && !brakeLit;
  const drlLit = !state.eStop && state.gear !== 'P';
  const treadDashOffset = -simTelemetry.treadOffset;

  // Trajectory curve offset based on tire steering angle (-90..+90 -> -66..+66px sweep)
  const steerNorm = clamp(kinematics.quarkyTurnDeg / 90, -1, 1);
  const isReverse = state.gear === 'R';
  const pathShiftX = steerNorm * 66;
  const ctrlShiftX = steerNorm * 20;
  const pathStroke = state.eStop
    ? '#f43f5e'
    : state.gear === 'N' || state.gear === 'P'
      ? '#71717a'
      : isReverse
        ? '#fef08a'
        : '#38bdf8';

  return (
    <section
      aria-label="Modern EV Model and Instrument Gauges"
      className="flex flex-row items-center justify-center gap-2.5 sm:gap-5 px-1"
    >
      {/* Left Instrument: Speedometer (0-160 KM/H) */}
      <AnalogDial
        title="SPEED"
        unit="KM/H"
        value={simTelemetry.speedKmh}
        max={MAX_DIAL_SPEED_KMH}
        ticks={[0, 20, 40, 60, 80, 100, 120, 140, 160]}
        accentColor="#38bdf8"
        redlineFrom={140}
      />

      {/* Center: Enlarged Modern NEV Fastback Sedan with Forward/Reverse Steering Range */}
      <div className="relative w-[clamp(260px,52vh,540px)] h-[clamp(325px,65vh,650px)] flex items-center justify-center shrink-0">
        <svg
          viewBox="-44 -64 268 380"
          className="w-full h-full drop-shadow-[0_18px_36px_rgba(0,0,0,0.95)]"
          aria-hidden="true"
        >
          <defs>
            {/* Sleek satin obsidian/titanium metallic EV body gradient */}
            <linearGradient id="evBodyGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#18181b" />
              <stop offset="22%" stopColor="#27272a" />
              <stop offset="50%" stopColor="#3f3f46" />
              <stop offset="78%" stopColor="#27272a" />
              <stop offset="100%" stopColor="#18181b" />
            </linearGradient>

            {/* Panoramic dark glass canopy gradient */}
            <linearGradient id="evGlassGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#090d14" />
              <stop offset="45%" stopColor="#111827" />
              <stop offset="100%" stopColor="#05070b" />
            </linearGradient>

            {/* Subtle aerodynamic hood reflection */}
            <linearGradient id="evHoodSheen" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(255,255,255,0.14)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0)" />
            </linearGradient>

            {/* Dynamic forward path corridor gradient */}
            <linearGradient id="forwardZoneGrad" x1="0" y1="1" x2="0" y2="0">
              <stop
                offset="0%"
                stopColor={pathStroke}
                stopOpacity="0.28"
              />
              <stop
                offset="100%"
                stopColor={pathStroke}
                stopOpacity="0.02"
              />
            </linearGradient>

            {/* Dynamic reverse path corridor gradient */}
            <linearGradient id="reverseZoneGrad" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={pathStroke}
                stopOpacity="0.3"
              />
              <stop
                offset="100%"
                stopColor={pathStroke}
                stopOpacity="0.02"
              />
            </linearGradient>
          </defs>

          {/* Forward Driving Range Corridor (active when not in Reverse) */}
          {!isReverse && (
          <g>
            {/* Translucent swept driving lane */}
            <path
              d={`M 34 20
                  Q ${34 + ctrlShiftX} -18 ${34 + pathShiftX} -56
                  L ${146 + pathShiftX} -56
                  Q ${146 + ctrlShiftX} -18 146 20 Z`}
              fill="url(#forwardZoneGrad)"
            />

            {/* Left tire predicted track rail */}
            <path
              d={`M 34 22 Q ${34 + ctrlShiftX} -18 ${34 + pathShiftX} -56`}
              fill="none"
              stroke={pathStroke}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeOpacity="0.88"
            />

            {/* Right tire predicted track rail */}
            <path
              d={`M 146 22 Q ${146 + ctrlShiftX} -18 ${146 + pathShiftX} -56`}
              fill="none"
              stroke={pathStroke}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeOpacity="0.88"
            />

            {/* Center steering vector dashed line */}
            <path
              d={`M 90 14 Q ${90 + ctrlShiftX} -20 ${90 + pathShiftX} -56`}
              fill="none"
              stroke={pathStroke}
              strokeWidth="1.4"
              strokeDasharray="4 5"
              strokeOpacity="0.55"
            />

            {/* Distance horizon arc markers */}
            <path
              d={`M ${34 + ctrlShiftX * 0.65} -18 Q ${90 + ctrlShiftX * 0.65} -23 ${146 + ctrlShiftX * 0.65} -18`}
              fill="none"
              stroke={pathStroke}
              strokeWidth="1.3"
              strokeOpacity="0.45"
            />
            <path
              d={`M ${34 + pathShiftX * 0.88} -46 Q ${90 + pathShiftX * 0.88} -51 ${146 + pathShiftX * 0.88} -46`}
              fill="none"
              stroke={pathStroke}
              strokeWidth="1.2"
              strokeOpacity="0.3"
            />
          </g>
          )}

          {/* Reverse Driving Range Corridor (active in R gear, curving with steering wheel) */}
          {isReverse && (
          <g>
            <path
              d={`M 34 238
                  Q ${34 + ctrlShiftX} 274 ${34 + pathShiftX} 308
                  L ${146 + pathShiftX} 308
                  Q ${146 + ctrlShiftX} 274 146 238 Z`}
              fill="url(#reverseZoneGrad)"
            />

            <path
              d={`M 34 236 Q ${34 + ctrlShiftX} 274 ${34 + pathShiftX} 308`}
              fill="none"
              stroke={pathStroke}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeOpacity="0.9"
            />

            <path
              d={`M 146 236 Q ${146 + ctrlShiftX} 274 ${146 + pathShiftX} 308`}
              fill="none"
              stroke={pathStroke}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeOpacity="0.9"
            />

            <path
              d={`M 90 244 Q ${90 + ctrlShiftX} 276 ${90 + pathShiftX} 308`}
              fill="none"
              stroke={pathStroke}
              strokeWidth="1.4"
              strokeDasharray="4 5"
              strokeOpacity="0.6"
            />

            <path
              d={`M ${34 + ctrlShiftX * 0.65} 274 Q ${90 + ctrlShiftX * 0.65} 279 ${146 + ctrlShiftX * 0.65} 274`}
              fill="none"
              stroke={pathStroke}
              strokeWidth="1.3"
              strokeOpacity="0.48"
            />
            <path
              d={`M ${34 + pathShiftX * 0.88} 298 Q ${90 + pathShiftX * 0.88} 303 ${146 + pathShiftX * 0.88} 298`}
              fill="none"
              stroke={pathStroke}
              strokeWidth="1.2"
              strokeOpacity="0.32"
            />
          </g>
          )}

          {/* Front Left EV Performance Wheel (rotates with steering) */}
          <g
            transform={`translate(34, 62) rotate(${
              kinematics.quarkyTurnDeg * 0.42
            })`}
          >
            <rect
              x="-8"
              y="-19"
              width="16"
              height="38"
              rx="4.5"
              fill="#09090b"
              stroke="#3f3f46"
              strokeWidth="1.6"
            />
            <line
              x1="0"
              y1="-15"
              x2="0"
              y2="15"
              stroke="#52525b"
              strokeWidth="10"
              strokeDasharray="3 5"
              strokeDashoffset={treadDashOffset}
            />
            {/* Yellow performance caliper hint */}
            <rect x="3" y="-6" width="3" height="12" rx="1" fill="#eab308" />
          </g>

          {/* Front Right EV Performance Wheel (rotates with steering) */}
          <g
            transform={`translate(146, 62) rotate(${
              kinematics.quarkyTurnDeg * 0.42
            })`}
          >
            <rect
              x="-8"
              y="-19"
              width="16"
              height="38"
              rx="4.5"
              fill="#09090b"
              stroke="#3f3f46"
              strokeWidth="1.6"
            />
            <line
              x1="0"
              y1="-15"
              x2="0"
              y2="15"
              stroke="#52525b"
              strokeWidth="10"
              strokeDasharray="3 5"
              strokeDashoffset={treadDashOffset}
            />
            <rect x="-6" y="-6" width="3" height="12" rx="1" fill="#eab308" />
          </g>

          {/* Rear Left Wheel */}
          <g transform="translate(34, 194)">
            <rect
              x="-8.5"
              y="-20"
              width="17"
              height="40"
              rx="4.5"
              fill="#09090b"
              stroke="#3f3f46"
              strokeWidth="1.6"
            />
            <line
              x1="0"
              y1="-16"
              x2="0"
              y2="16"
              stroke="#52525b"
              strokeWidth="10.5"
              strokeDasharray="3 5"
              strokeDashoffset={treadDashOffset}
            />
            <rect x="3.5" y="-6" width="3" height="12" rx="1" fill="#eab308" />
          </g>

          {/* Rear Right Wheel */}
          <g transform="translate(146, 194)">
            <rect
              x="-8.5"
              y="-20"
              width="17"
              height="40"
              rx="4.5"
              fill="#09090b"
              stroke="#3f3f46"
              strokeWidth="1.6"
            />
            <line
              x1="0"
              y1="-16"
              x2="0"
              y2="16"
              stroke="#52525b"
              strokeWidth="10.5"
              strokeDasharray="3 5"
              strokeDashoffset={treadDashOffset}
            />
            <rect x="-6.5" y="-6" width="3" height="12" rx="1" fill="#eab308" />
          </g>

          {/* Aerodynamic Side Mirrors with Integrated Turn Signal Strips */}
          <path
            d="M 38 92 L 24 96 C 21 97 21 102 25 103 L 38 103 Z"
            fill="#27272a"
            stroke="#52525b"
            strokeWidth="1.2"
          />
          <path
            d="M 142 92 L 156 96 C 159 97 159 102 155 103 L 142 103 Z"
            fill="#27272a"
            stroke="#52525b"
            strokeWidth="1.2"
          />
          {leftSignalLit && (
            <line
              x1="24"
              y1="99"
              x2="32"
              y2="99"
              stroke="#fef08a"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}
          {rightSignalLit && (
            <line
              x1="148"
              y1="99"
              x2="156"
              y2="99"
              stroke="#fef08a"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          )}

          {/* Sculpted Xiaomi SU7-style Fastback EV Body Silhouette */}
          <path
            d="M 90 14
               C 116 14 134 22 140 36
               C 145 48 147 64 146 82
               L 144 102
               L 145 162
               C 148 178 148 202 143 220
               C 138 235 122 244 90 244
               C 58 244 42 235 37 220
               C 32 202 32 178 35 162
               L 36 102
               L 34 82
               C 33 64 35 48 40 36
               C 46 22 64 14 90 14 Z"
            fill="url(#evBodyGrad)"
            stroke={state.eStop ? '#f43f5e' : '#52525b'}
            strokeWidth="2"
          />

          {/* Front Lower Aero Splitter */}
          <path
            d="M 52 20 Q 90 14 128 20"
            fill="none"
            stroke="#71717a"
            strokeWidth="1.6"
          />

          {/* Sculpted Frunk / Hood Crease Lines */}
          <path
            d="M 54 32 L 62 78 M 126 32 L 118 78"
            fill="none"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <path
            d="M 60 26 Q 90 20 120 26 L 114 78 Q 90 74 66 78 Z"
            fill="url(#evHoodSheen)"
          />

          {/* Roof LiDAR Sensor Pod (Flagship NEV Signature) */}
          <rect
            x="81"
            y="82"
            width="18"
            height="7"
            rx="3.5"
            fill="#09090b"
            stroke="#52525b"
            strokeWidth="1"
          />

          {/* Seamless Panoramic Glass Roof & Fastback Canopy */}
          <path
            d="M 56 84
               Q 90 76 124 84
               L 130 112
               C 131 142 128 178 120 206
               Q 90 214 60 206
               C 52 178 49 142 50 112 Z"
            fill="url(#evGlassGrad)"
            stroke="#3f3f46"
            strokeWidth="1.5"
          />

          {/* Windshield & Rear Glass Crossbars (Frameless Canopy Separation) */}
          <path
            d="M 53 114 Q 90 109 127 114"
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="1.2"
          />
          <path
            d="M 55 174 Q 90 179 125 174"
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="1.2"
          />

          {/* Subtle Glass Canopy Reflection */}
          <path
            d="M 64 92 L 74 92 L 66 196 L 60 196 Z"
            fill="rgba(255,255,255,0.04)"
          />

          {/* Signature Waterdrop Matrix LED Headlights + DRL */}
          <path
            d="M 43 38 Q 52 27 65 28"
            fill="none"
            stroke={drlLit ? '#e0f2fe' : '#3f3f46'}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          <path
            d="M 137 38 Q 128 27 115 28"
            fill="none"
            stroke={drlLit ? '#e0f2fe' : '#3f3f46'}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
          {drlLit && (
            <>
              <path
                d="M 43 38 Q 52 27 65 28"
                fill="none"
                stroke="rgba(224,242,254,0.3)"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <path
                d="M 137 38 Q 128 27 115 28"
                fill="none"
                stroke="rgba(224,242,254,0.3)"
                strokeWidth="8"
                strokeLinecap="round"
              />
            </>
          )}

          {/* Synchronized Front & Rear Left Turn Signals */}
          {leftSignalLit && (
            <>
              <circle cx="44" cy="39" r="10" fill="rgba(254, 240, 138, 0.35)" />
              <circle cx="44" cy="224" r="13" fill="rgba(254, 240, 138, 0.42)" />
            </>
          )}
          <circle
            cx="44"
            cy="39"
            r="4.5"
            fill={leftSignalLit ? '#fef08a' : '#27272a'}
          />
          <path
            d="M 40 220 Q 45 227 54 230"
            fill="none"
            stroke={leftSignalLit ? '#fef08a' : '#27272a'}
            strokeWidth="5"
            strokeLinecap="round"
          />

          {/* Synchronized Front & Rear Right Turn Signals */}
          {rightSignalLit && (
            <>
              <circle cx="136" cy="39" r="10" fill="rgba(254, 240, 138, 0.35)" />
              <circle cx="136" cy="224" r="13" fill="rgba(254, 240, 138, 0.42)" />
            </>
          )}
          <circle
            cx="136"
            cy="39"
            r="4.5"
            fill={rightSignalLit ? '#fef08a' : '#27272a'}
          />
          <path
            d="M 140 220 Q 135 227 126 230"
            fill="none"
            stroke={rightSignalLit ? '#fef08a' : '#27272a'}
            strokeWidth="5"
            strokeLinecap="round"
          />

          {/* Signature Full-Width Halo Tail Light Bar (Xiaomi SU7 Style) */}
          {brakeLit && (
            <path
              d="M 46 226 Q 90 239 134 226"
              fill="none"
              stroke="rgba(255, 30, 66, 0.48)"
              strokeWidth="14"
              strokeLinecap="round"
            />
          )}
          <path
            d="M 46 226 Q 90 239 134 226"
            fill="none"
            stroke={
              brakeLit
                ? '#ff1e42'
                : reverseLit
                  ? '#f4f4f5'
                  : '#7f1d1d'
            }
            strokeWidth={brakeLit ? '5.5' : '3.5'}
            strokeLinecap="round"
          />

          {/* Active Gear Display permanently locked in Panoramic Roof Center */}
          <rect
            x="72"
            y="128"
            width="36"
            height="32"
            rx="8"
            fill="rgba(0,0,0,0.65)"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="1"
          />
          <text
            x="90"
            y="151"
            textAnchor="middle"
            fill={
              state.gear === 'D'
                ? '#34d399'
                : state.gear === 'R'
                  ? '#fef08a'
                  : state.gear === 'N'
                    ? '#38bdf8'
                    : '#e4e4e7'
            }
            fontSize="20"
            fontFamily="Chakra Petch, sans-serif"
            fontWeight="700"
          >
            {state.gear}
          </text>
        </svg>
      </div>

      {/* Right Instrument: Real EV Tire RPM (0-1200 RPM) */}
      <AnalogDial
        title="TIRE RPM"
        unit="RPM"
        value={simTelemetry.tireRpm}
        max={MAX_DIAL_TIRE_RPM}
        ticks={[0, 200, 400, 600, 800, 1000, 1200]}
        accentColor="#fef08a"
        redlineFrom={1000}
      />
    </section>
  );
}
