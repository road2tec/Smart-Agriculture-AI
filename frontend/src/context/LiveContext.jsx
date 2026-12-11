// Live system state pushed over Socket.IO.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api, getToken } from '../lib/api.js';
import { useToast } from './ToastContext.jsx';

const LiveContext = createContext(null);
export const useLive = () => useContext(LiveContext);

const initial = {
  mode: null, reading: null, pump: null, broker: { connected: false }, controller: { online: false },
  camera: { online: false, configured: false }, simulator: {}, unread: 0, config: null, interval: 5,
  serverConnected: false, detectionTick: 0, alertTick: 0, logTick: 0,
};

export function LiveProvider({ children }) {
  const [state, setState] = useState(initial);
  const toast = useToast();
  const mode = useRef(null);
  const patch = useCallback((values) => setState((s) => ({ ...s, ...(typeof values === 'function' ? values(s) : values) })), []);

  const refresh = useCallback(async () => {
    const [hardware, latest, irrigation, alerts, settings] = await Promise.all([
      api.get('/hardware/status'), api.get('/sensors/latest'), api.get('/irrigation/status'),
      api.get('/alerts?limit=1'), api.get('/settings'),
    ]);
    mode.current = hardware.operatingMode;
    patch({
      mode: hardware.operatingMode, broker: hardware.broker, controller: hardware.controller, camera: hardware.camera,
      simulator: hardware.simulator, reading: latest.reading, pump: irrigation.pump, config: irrigation.config,
      unread: alerts.unread, interval: settings.system.sensorIntervalSec,
    });
  }, [patch]);

  useEffect(() => {
    const socket = io({ auth: { token: getToken() } });
    const reload = () => refresh().catch(() => {});
    const mine = (data) => data.source === mode.current;
    socket.on('connect', () => { patch({ serverConnected: true }); reload(); });
    socket.on('disconnect', () => patch({ serverConnected: false, reading: null, pump: null }));
    socket.on('sensor', (reading) => mine(reading) && patch({ reading }));
    socket.on('pump', (pump) => mine(pump) && patch((s) => ({ pump, logTick: s.pump?.on !== pump.on ? s.logTick + 1 : s.logTick })));
    socket.on('device', (controller) => {
      patch({ controller });
      if (mode.current === 'real' && !controller.online) patch({ reading: null, pump: null });
    });
    socket.on('broker', (broker) => patch({ broker }));
    socket.on('camera', (camera) => patch({ camera }));
    socket.on('alert', (alert) => {
      if (!mine(alert)) return;
      patch((s) => ({ unread: s.unread + 1, alertTick: s.alertTick + 1 }));
      toast[alert.severity === 'critical' ? 'error' : 'warning'](`${alert.title}: ${alert.message}`);
    });
    socket.on('alert:resolved', () => patch((s) => ({ alertTick: s.alertTick + 1 })));
    socket.on('alert:read', () => { reload(); patch((s) => ({ alertTick: s.alertTick + 1 })); });
    socket.on('detection', (d) => mine(d) && patch((s) => ({ detectionTick: s.detectionTick + 1 })));
    socket.on('mode', ({ operatingMode }) => {
      mode.current = operatingMode;
      patch({ mode: operatingMode, reading: null, pump: null });
      reload();
    });
    socket.on('settings', reload);
    reload();
    return () => socket.close();
  }, [refresh, patch, toast]);

  // A reading that stopped updating must not keep looking live.
  useEffect(() => {
    const timer = setInterval(() => setState((s) => {
      if (!s.reading || Date.now() - new Date(s.reading.timestamp) < s.interval * 3000 + 10_000) return s;
      return { ...s, reading: null };
    }), 3000);
    return () => clearInterval(timer);
  }, []);

  return <LiveContext.Provider value={{ ...state, refresh }}>{children}</LiveContext.Provider>;
}
