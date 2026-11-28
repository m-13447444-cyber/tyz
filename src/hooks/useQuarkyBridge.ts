import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeQuarkyKinematics,
  type BridgeEnvelope,
  type ClientCounts,
  type PictoBloxCommand,
  type QuarkyKinematics,
  type QuarkyVehicleState,
} from '../types/quarky';

const DEFAULT_STATE: QuarkyVehicleState = {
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

export interface BridgeLogEntry {
  id: string;
  source: string;
  message: string;
  timestamp: number;
}

export function useQuarkyBridge() {
  const [state, setState] = useState<QuarkyVehicleState>(DEFAULT_STATE);
  const [clients, setClients] = useState<ClientCounts>({
    cockpit: 1,
    python: 0,
    pictoblox: 0,
  });
  const [connected, setConnected] = useState(false);
  const [logs, setLogs] = useState<BridgeLogEntry[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const lastLocalAnalogAtRef = useRef<number>(0);
  const lastLocalControlAtRef = useRef<number>(0);

  const connect = useCallback(() => {
    if (typeof window === 'undefined') return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/quarky?role=cockpit`;

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as BridgeEnvelope;
          if (msg.state) {
            const incoming = msg.state;
            const now = Date.now();
            setState((prev) => {
              // Preserve ultra-smooth local analog controls during active drag/release
              const protectAnalog = now - lastLocalAnalogAtRef.current < 220;
              const protectAll = now - lastLocalControlAtRef.current < 120;
              if (protectAll) {
                return {
                  ...prev,
                  pictobloxCommand: incoming.pictobloxCommand,
                };
              }
              if (protectAnalog) {
                return {
                  ...incoming,
                  steeringAngle: prev.steeringAngle,
                  throttle: prev.throttle,
                  brake: prev.brake,
                };
              }
              return incoming;
            });
          }
          if (msg.clients) {
            setClients(msg.clients);
          }
          if (msg.log) {
            const logItem = msg.log;
            setLogs((prev) => [logItem, ...prev].slice(0, 12));
          }
        } catch {
          // Ignore invalid packet
        }
      };

      ws.onclose = () => {
        setConnected(false);
        wsRef.current = null;
        if (reconnectTimerRef.current) {
          window.clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = window.setTimeout(connect, 1500);
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      setConnected(false);
    }
  }, []);

  useEffect(() => {
    connect();
    return () => {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [connect]);

  const updateControl = useCallback(
    (
      patch: Partial<
        Pick<
          QuarkyVehicleState,
          | 'steeringAngle'
          | 'throttle'
          | 'brake'
          | 'gear'
          | 'leftSignal'
          | 'rightSignal'
          | 'hazard'
          | 'eStop'
        >
      >
    ) => {
      const now = Date.now();
      lastLocalControlAtRef.current = now;
      if (
        patch.steeringAngle !== undefined ||
        patch.throttle !== undefined ||
        patch.brake !== undefined
      ) {
        lastLocalAnalogAtRef.current = now;
      }

      setState((prev) => {
        const next: QuarkyVehicleState = { ...prev, ...patch, updatedAt: now };
        if (patch.eStop === true) {
          next.hazard = true;
          next.throttle = 0;
          next.brake = 100;
        } else if (patch.eStop === false && patch.hazard === undefined) {
          next.hazard = false;
        }
        if (patch.hazard === true) {
          next.leftSignal = false;
          next.rightSignal = false;
        }
        if (patch.leftSignal === true) {
          next.rightSignal = false;
          next.hazard = false;
        }
        if (patch.rightSignal === true) {
          next.leftSignal = false;
          next.hazard = false;
        }
        if (next.eStop) {
          next.throttle = 0;
          next.brake = 100;
        }
        return next;
      });

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'control', payload: patch }));
      } else {
        fetch('/api/quarky/control', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }).catch(() => {});
      }
    },
    []
  );

  const sendPictobloxCommand = useCallback(
    (
      command: Partial<Omit<PictoBloxCommand, 'id' | 'timestamp'>> & {
        action: PictoBloxCommand['action'];
        label: string;
      }
    ) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'pictoblox', payload: command }));
      } else {
        fetch('/api/quarky/pictoblox', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
        })
          .then((res) => res.json())
          .then((data) => {
            if (data?.state) setState(data.state);
          })
          .catch(() => {});
      }
    },
    []
  );

  const resetSession = useCallback(async () => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'reset' }));
    } else {
      await fetch('/api/quarky/reset', { method: 'POST' }).catch(() => {});
    }
    setState({ ...DEFAULT_STATE, updatedAt: Date.now() });
  }, []);

  const kinematics: QuarkyKinematics = useMemo(
    () => computeQuarkyKinematics(state),
    [state]
  );

  return {
    state,
    kinematics,
    clients,
    connected,
    logs,
    updateControl,
    sendPictobloxCommand,
    resetSession,
  };
}
