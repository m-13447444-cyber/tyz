export type GearPosition = 'D' | 'N' | 'P' | 'R';

export interface PictoBloxCommand {
  id: string;
  source: 'pictoblox' | 'python' | 'cockpit';
  action:
    | 'none'
    | 'led_matrix'
    | 'buzzer'
    | 'speed_cap'
    | 'ultrasonic_halt'
    | 'motor_assist'
    | 'custom';
  label: string;
  matrixPattern?: string;
  buzzerHz?: number;
  speedCapPercent?: number;
  motorAssistLeft?: number;
  motorAssistRight?: number;
  timestamp: number;
}

export interface QuarkyVehicleState {
  steeringAngle: number; // -360 to +360 degrees on steering wheel
  throttle: number; // 0 to 100
  brake: number; // 0 to 100
  gear: GearPosition; // D (Drive), N (Short Stop), P (Park), R (Reverse)
  leftSignal: boolean;
  rightSignal: boolean;
  hazard: boolean;
  eStop: boolean;
  pictobloxCommand: PictoBloxCommand;
  updatedAt: number;
}

export interface QuarkyKinematics {
  quarkyTurnDeg: number; // -90 to +90 degrees proportional to steeringAngle
  netSpeedPercent: number; // -100 to +100
  leftMotorPwm: number; // -100 to +100
  rightMotorPwm: number; // -100 to +100
  effectiveLeftSignal: boolean;
  effectiveRightSignal: boolean;
  brakeLightsActive: boolean;
  reverseLightsActive: boolean;
}

export interface ClientCounts {
  cockpit: number;
  python: number;
  pictoblox: number;
}

export interface BridgeEnvelope {
  type: 'state' | 'clients' | 'log';
  state?: QuarkyVehicleState;
  kinematics?: QuarkyKinematics;
  clients?: ClientCounts;
  log?: {
    id: string;
    source: string;
    message: string;
    timestamp: number;
  };
}

export const GEAR_ORDER: GearPosition[] = ['D', 'N', 'P', 'R'];

export const GEAR_META: Record<
  GearPosition,
  { code: GearPosition; title: string; subtitle: string }
> = {
  D: { code: 'D', title: 'Drive', subtitle: 'Forward' },
  N: { code: 'N', title: 'Short Stop', subtitle: 'Neutral' },
  P: { code: 'P', title: 'Park', subtitle: 'Locked' },
  R: { code: 'R', title: 'Reverse', subtitle: 'Rearward' },
};

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function computeQuarkyKinematics(
  state: QuarkyVehicleState
): QuarkyKinematics {
  const steeringRatio = clamp(state.steeringAngle / 360, -1, 1);
  const quarkyTurnDeg = Math.round(steeringRatio * 90);

  const effectiveLeftSignal = state.hazard || state.leftSignal;
  const effectiveRightSignal = state.hazard || state.rightSignal;

  if (state.eStop || state.gear === 'P' || state.gear === 'N') {
    return {
      quarkyTurnDeg,
      netSpeedPercent: 0,
      leftMotorPwm: 0,
      rightMotorPwm: 0,
      effectiveLeftSignal,
      effectiveRightSignal,
      brakeLightsActive: state.eStop || state.brake > 0,
      reverseLightsActive: false,
    };
  }

  // Speed cap from PictoBlox/Python simultaneous command if active
  const cap =
    state.pictobloxCommand.action === 'speed_cap' &&
    typeof state.pictobloxCommand.speedCapPercent === 'number'
      ? clamp(state.pictobloxCommand.speedCapPercent, 10, 100)
      : 100;

  if (state.pictobloxCommand.action === 'ultrasonic_halt') {
    return {
      quarkyTurnDeg,
      netSpeedPercent: 0,
      leftMotorPwm: 0,
      rightMotorPwm: 0,
      effectiveLeftSignal,
      effectiveRightSignal,
      brakeLightsActive: true,
      reverseLightsActive: state.gear === 'R',
    };
  }

  const rawDrive = clamp(state.throttle - state.brake * 1.25, 0, 100);
  const cappedDrive = Math.round((rawDrive * cap) / 100);
  const direction = state.gear === 'R' ? -1 : 1;
  const baseSpeed = cappedDrive * direction;

  // Differential steering mix: larger steering angle -> larger turn differential on Quarky
  // When stationary with steering turned, allow gentle pivot if throttle > 0, or differential curve
  const turnFactor = steeringRatio * 0.85;
  let left = baseSpeed * (1 + (direction > 0 ? turnFactor : -turnFactor));
  let right = baseSpeed * (1 - (direction > 0 ? turnFactor : -turnFactor));

  // Simultaneous PictoBlox motor assist blending if active
  if (state.pictobloxCommand.action === 'motor_assist') {
    left += state.pictobloxCommand.motorAssistLeft ?? 0;
    right += state.pictobloxCommand.motorAssistRight ?? 0;
  }

  return {
    quarkyTurnDeg,
    netSpeedPercent: baseSpeed,
    leftMotorPwm: Math.round(clamp(left, -100, 100)),
    rightMotorPwm: Math.round(clamp(right, -100, 100)),
    effectiveLeftSignal,
    effectiveRightSignal,
    brakeLightsActive: state.brake > 0,
    reverseLightsActive: state.gear === 'R',
  };
}
