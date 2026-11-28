import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  clamp,
  computeQuarkyKinematics,
  GEAR_ORDER,
  type ClientCounts,
  type GearPosition,
  type PictoBloxCommand,
  type QuarkyVehicleState,
} from './src/types/quarky.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const initialState: QuarkyVehicleState = {
  steeringAngle: 0,
  throttle: 0,
  brake: 0,
  gear: 'P',
  leftSignal: false,
  rightSignal: false,
  hazard: false,
  eStop: false,
  pictobloxCommand: {
    id: 'init',
    source: 'pictoblox',
    action: 'none',
    label: 'Ready for simultaneous PictoBlox & Python commands',
    timestamp: Date.now(),
  },
  updatedAt: Date.now(),
};

let vehicleState: QuarkyVehicleState = { ...initialState };

type ClientRole = 'cockpit' | 'python' | 'pictoblox';
const socketRoles = new Map<WebSocket, ClientRole>();

function getClientCounts(): ClientCounts {
  let cockpit = 0;
  let python = 0;
  let pictoblox = 0;
  for (const role of socketRoles.values()) {
    if (role === 'python') python += 1;
    else if (role === 'pictoblox') pictoblox += 1;
    else cockpit += 1;
  }
  return { cockpit, python, pictoblox };
}

function sanitizeText(input: unknown, maxLen = 80): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[^\x20-\x7E\u4e00-\u9fa5]/g, '').trim().slice(0, maxLen);
}

function applyControlPatch(patch: Record<string, unknown>): QuarkyVehicleState {
  const next: QuarkyVehicleState = { ...vehicleState };

  if (typeof patch.eStop === 'boolean') {
    next.eStop = patch.eStop;
    if (next.eStop) {
      // Emergency stop synchronously enables hazard (double-flash) and cuts throttle
      next.hazard = true;
      next.throttle = 0;
      next.brake = 100;
    } else if (patch.hazard === undefined) {
      // Turning off E-Stop synchronously cancels hazard
      next.hazard = false;
    }
  }

  if (typeof patch.hazard === 'boolean') {
    next.hazard = patch.hazard;
    if (next.hazard) {
      next.leftSignal = false;
      next.rightSignal = false;
    }
  }

  if (typeof patch.leftSignal === 'boolean') {
    next.leftSignal = patch.leftSignal;
    if (next.leftSignal) {
      next.rightSignal = false;
      next.hazard = false;
    }
  }

  if (typeof patch.rightSignal === 'boolean') {
    next.rightSignal = patch.rightSignal;
    if (next.rightSignal) {
      next.leftSignal = false;
      next.hazard = false;
    }
  }

  if (typeof patch.gear === 'string' && GEAR_ORDER.includes(patch.gear as GearPosition)) {
    next.gear = patch.gear as GearPosition;
  }

  if (typeof patch.steeringAngle === 'number' && Number.isFinite(patch.steeringAngle)) {
    next.steeringAngle = Math.round(clamp(patch.steeringAngle, -360, 360));
  }

  if (typeof patch.throttle === 'number' && Number.isFinite(patch.throttle)) {
    next.throttle = next.eStop ? 0 : Math.round(clamp(patch.throttle, 0, 100));
  }

  if (typeof patch.brake === 'number' && Number.isFinite(patch.brake)) {
    next.brake = next.eStop ? 100 : Math.round(clamp(patch.brake, 0, 100));
  }

  next.updatedAt = Date.now();
  vehicleState = next;
  return vehicleState;
}

const VALID_ACTIONS = new Set<PictoBloxCommand['action']>([
  'none',
  'led_matrix',
  'buzzer',
  'speed_cap',
  'ultrasonic_halt',
  'motor_assist',
  'custom',
]);

function applyPictobloxPatch(payload: Record<string, unknown>): QuarkyVehicleState {
  const actionRaw =
    typeof payload.action === 'string' && VALID_ACTIONS.has(payload.action as PictoBloxCommand['action'])
      ? (payload.action as PictoBloxCommand['action'])
      : 'custom';

  const sourceRaw =
    payload.source === 'python' || payload.source === 'cockpit' ? payload.source : 'pictoblox';

  const label = sanitizeText(payload.label, 80) || `Command: ${actionRaw}`;
  const matrixPattern = sanitizeText(payload.matrixPattern, 35) || undefined;

  const buzzerHz =
    typeof payload.buzzerHz === 'number' && Number.isFinite(payload.buzzerHz)
      ? Math.round(clamp(payload.buzzerHz, 100, 4000))
      : undefined;

  const speedCapPercent =
    typeof payload.speedCapPercent === 'number' && Number.isFinite(payload.speedCapPercent)
      ? Math.round(clamp(payload.speedCapPercent, 10, 100))
      : undefined;

  const motorAssistLeft =
    typeof payload.motorAssistLeft === 'number' && Number.isFinite(payload.motorAssistLeft)
      ? Math.round(clamp(payload.motorAssistLeft, -100, 100))
      : undefined;

  const motorAssistRight =
    typeof payload.motorAssistRight === 'number' && Number.isFinite(payload.motorAssistRight)
      ? Math.round(clamp(payload.motorAssistRight, -100, 100))
      : undefined;

  vehicleState = {
    ...vehicleState,
    pictobloxCommand: {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      source: sourceRaw,
      action: actionRaw,
      label,
      matrixPattern,
      buzzerHz,
      speedCapPercent,
      motorAssistLeft,
      motorAssistRight,
      timestamp: Date.now(),
    },
    updatedAt: Date.now(),
  };

  return vehicleState;
}

function buildPythonBridgeScript(baseUrl: string): string {
  return `"""
Quarky Drive Bridge - Simultaneous PictoBlox & Python Controller
Connects PictoBlox Python / standalone Python to the live Remote Cockpit.
Requires: pip install requests (or works inside PictoBlox Python environment)
"""
import time
import requests

BRIDGE_URL = "${baseUrl}"

# Optional: initialize Quarky hardware when running inside PictoBlox / Python
try:
    from quarky import Quarky
    quarky = Quarky()
    HAS_QUARKY = True
except ImportError:
    quarky = None
    HAS_QUARKY = False
    print("[Bridge] Running in telemetry simulation mode (quarky library not found)")


def send_pictoblox_command(action: str, label: str, **kwargs):
    """Send simultaneous PictoBlox instruction alongside remote driving controls."""
    payload = {"source": "python", "action": action, "label": label, **kwargs}
    try:
        requests.post(f"{BRIDGE_URL}/api/quarky/pictoblox", json=payload, timeout=1.5)
    except Exception as exc:
        print(f"[Bridge] Command send error: {exc}")


def apply_to_quarky(data: dict):
    state = data["state"]
    kin = data["kinematics"]
    left_pwm = kin["leftMotorPwm"]
    right_pwm = kin["rightMotorPwm"]
    gear = state["gear"]

    if HAS_QUARKY and quarky is not None:
        if state["eStop"] or gear in ("P", "N"):
            quarky.stop()
        else:
            # Map -100..100 PWM to Quarky left & right wheel motors
            quarky.run_motor(1, left_pwm)
            quarky.run_motor(2, right_pwm)

        # Sync turn signals / hazard onto Quarky RGB LEDs
        if kin["effectiveLeftSignal"] and kin["effectiveRightSignal"]:
            quarky.setleds(1, 254, 240, 138)
        elif kin["effectiveLeftSignal"]:
            quarky.setleds(1, 254, 240, 138)
        elif kin["effectiveRightSignal"]:
            quarky.setleds(5, 254, 240, 138)
    else:
        print(
            f"Gear={gear} | Wheel={state['steeringAngle']}deg "
            f"(Quarky={kin['quarkyTurnDeg']}deg) | "
            f"L={left_pwm}% R={right_pwm}% | "
            f"Hazard={state['hazard']} E-Stop={state['eStop']} | "
            f"PictoBlox={state['pictobloxCommand']['label']}"
        )


def main():
    print(f"Connected to Quarky Drive Bridge at {BRIDGE_URL}")
    send_pictoblox_command("led_matrix", "PictoBlox Link Active", matrixPattern="ARROW_UP")
    while True:
        try:
            res = requests.get(f"{BRIDGE_URL}/api/quarky/state", timeout=1.5)
            if res.status_code == 200:
                apply_to_quarky(res.json())
        except Exception as exc:
            print(f"[Bridge] Poll error: {exc}")
        time.sleep(0.08)


if __name__ == "__main__":
    main()
`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/quarky' });

  function broadcastAll(extraLog?: { source: string; message: string }) {
    const kinematics = computeQuarkyKinematics(vehicleState);
    const clients = getClientCounts();
    const packet = JSON.stringify({
      type: 'state',
      state: vehicleState,
      kinematics,
      clients,
      ...(extraLog
        ? {
            log: {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              source: extraLog.source,
              message: extraLog.message,
              timestamp: Date.now(),
            },
          }
        : {}),
    });

    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(packet);
      }
    }
  }

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws/quarky', `http://${req.headers.host || 'localhost'}`);
    const roleParam = url.searchParams.get('role');
    const role: ClientRole =
      roleParam === 'python' || roleParam === 'pictoblox' ? roleParam : 'cockpit';
    socketRoles.set(ws, role);

    // Send initial authoritative state
    ws.send(
      JSON.stringify({
        type: 'state',
        state: vehicleState,
        kinematics: computeQuarkyKinematics(vehicleState),
        clients: getClientCounts(),
      })
    );
    broadcastAll();

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object') return;

        if (parsed.type === 'control' && parsed.payload && typeof parsed.payload === 'object') {
          applyControlPatch(parsed.payload as Record<string, unknown>);
          broadcastAll();
        } else if (
          parsed.type === 'pictoblox' &&
          parsed.payload &&
          typeof parsed.payload === 'object'
        ) {
          applyPictobloxPatch(parsed.payload as Record<string, unknown>);
          broadcastAll({
            source: vehicleState.pictobloxCommand.source,
            message: vehicleState.pictobloxCommand.label,
          });
        } else if (parsed.type === 'reset') {
          vehicleState = { ...initialState, updatedAt: Date.now() };
          broadcastAll({ source: 'system', message: 'Vehicle session terminated and reset' });
        }
      } catch {
        // Ignore malformed payloads cleanly
      }
    });

    ws.on('close', () => {
      socketRoles.delete(ws);
      broadcastAll();
    });
  });

  // REST API endpoints for Python & PictoBlox simultaneous access
  app.get('/api/quarky/state', (_req, res) => {
    res.json({
      state: vehicleState,
      kinematics: computeQuarkyKinematics(vehicleState),
      clients: getClientCounts(),
    });
  });

  app.post('/api/quarky/control', (req, res) => {
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({ error: 'Invalid control payload' });
      return;
    }
    const next = applyControlPatch(req.body as Record<string, unknown>);
    broadcastAll();
    res.json({ state: next, kinematics: computeQuarkyKinematics(next) });
  });

  app.post('/api/quarky/pictoblox', (req, res) => {
    if (!req.body || typeof req.body !== 'object') {
      res.status(400).json({ error: 'Invalid PictoBlox payload' });
      return;
    }
    const next = applyPictobloxPatch(req.body as Record<string, unknown>);
    broadcastAll({
      source: next.pictobloxCommand.source,
      message: next.pictobloxCommand.label,
    });
    res.json({ state: next, kinematics: computeQuarkyKinematics(next) });
  });

  app.post('/api/quarky/reset', (_req, res) => {
    vehicleState = { ...initialState, updatedAt: Date.now() };
    broadcastAll({ source: 'system', message: 'Vehicle session terminated and reset' });
    res.json({ state: vehicleState, kinematics: computeQuarkyKinematics(vehicleState) });
  });

  app.get('/api/quarky/python-script', (req, res) => {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
    const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || `localhost:${PORT}`;
    const baseUrl = `${proto}://${host}`;
    res.type('text/plain; charset=utf-8').send(buildPythonBridgeScript(baseUrl));
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Quarky Drive Bridge listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
