import { useEffect, useState } from 'react';
import { CloudRain, Droplet, Power, PowerOff } from 'lucide-react';
import { useLive } from '../context/LiveContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { dateTime, duration, words } from '../lib/format.js';
import SettingsForm, { IRRIGATION_FIELDS } from '../components/SettingsForm.jsx';
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader, Pagination, Segmented, Spinner } from '../components/ui.jsx';

export default function Irrigation() {
  const toast = useToast();
  const live = useLive();
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(null);
  const [, setTick] = useState(0);
  const status = useApi('/irrigation/status', [live.mode, live.config, live.controller.online]);
  const logs = useApi(`/irrigation/logs?limit=10&page=${page}`, [live.mode, live.logTick]);

  const pump = live.pump;
  const config = live.config;
  const simulated = live.mode === 'simulation';
  const online = simulated || live.controller.online;

  useEffect(() => {
    if (!pump?.on) return undefined;
    const timer = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [pump?.on]);

  const runtime = pump?.on ? Math.max(0, Math.round((Date.now() - new Date(pump.startedAt)) / 1000)) : 0;

  const act = async (name, task) => {
    setBusy(name);
    try {
      await task();
      await live.refresh();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  const command = (action) => act(action, async () => {
    await api.post('/irrigation/pump', { action });
    toast.success(`Pump ${action} confirmed by the ${simulated ? 'simulator' : 'ESP32'}.`);
  });

  const setMode = (mode) => mode !== config.mode && act('mode', async () => {
    const result = await api.put('/irrigation/mode', { mode });
    toast[result.sentToDevice ? 'success' : 'warning'](result.sentToDevice ? `${words(mode)} mode set.` : 'Saved, but the ESP32 could not be reached. It will apply on reconnection.');
  });

  if (!config) return <Loading />;
  const water = live.reading?.water;
  const soil = live.reading?.soil;

  return (
    <>
      <PageHeader title="Irrigation control" subtitle={simulated ? 'Virtual pump: no command is sent to any hardware.' : 'The ESP32 enforces every safety rule itself.'}>
        {!simulated && status.data && <Badge tone={status.data.settingsSynced ? 'green' : 'amber'}>{status.data.settingsSynced ? 'Settings synced' : 'Settings pending'}</Badge>}
      </PageHeader>
      {!online && <div className="mb-4"><ErrorBox message="The ESP32 is offline. The pump state is unknown and commands cannot be sent. Automatic irrigation continues on the device if it is powered." /></div>}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Water pump" className="text-center">
          <div className={`mx-auto grid size-36 place-items-center rounded-full border-8 transition ${pump?.on ? 'border-sky-400 bg-sky-50 text-sky-600 dark:bg-sky-500/10' : 'border-slate-200 text-slate-400 dark:border-white/10'}`}>
            <Droplet className={`size-14 ${pump?.on ? 'animate-pulse' : ''}`} />
          </div>
          <p className="mt-3 text-2xl font-bold">{!pump?.known ? 'UNKNOWN' : pump.on ? 'ON' : 'OFF'}</p>
          <p className="muted text-sm">{pump?.reason ? `Reason: ${words(pump.reason).toLowerCase()}` : 'No status received'}</p>
          <dl className="mt-4 grid grid-cols-2 gap-y-2 text-left text-sm">
            <dt className="muted">Start time</dt><dd className="text-right">{pump?.on ? dateTime(pump.startedAt) : '—'}</dd>
            <dt className="muted">Runtime</dt><dd className="text-right">{pump?.on ? duration(runtime) : '—'}</dd>
            <dt className="muted">Last irrigation</dt><dd className="text-right">{dateTime(pump?.lastIrrigation)}</dd>
          </dl>
        </Card>

        <Card title="Control">
          <p className="mb-2 text-sm font-medium">Operating mode</p>
          <Segmented label="Irrigation mode" value={config.mode} onChange={setMode} disabled={busy === 'mode'} options={[['auto', 'Automatic'], ['manual', 'Manual']]} />
          <p className="muted mt-2 text-sm">
            {config.mode === 'auto'
              ? `Starts below ${config.startBelow}% soil moisture and stops at ${config.stopAbove}%, after at most ${duration(config.maxRuntimeSec)}.`
              : `You control the pump. It still stops after ${duration(config.maxRuntimeSec)}, on rain or on a sensor fault.`}
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button className="btn-primary py-3" disabled={config.mode !== 'manual' || !online || pump?.on || busy} onClick={() => command('ON')}>
              {busy === 'ON' ? <Spinner className="size-4" /> : <Power className="size-4" />} Pump ON
            </button>
            <button className="btn-danger py-3" disabled={!online || busy === 'OFF'} onClick={() => command('OFF')}>
              {busy === 'OFF' ? <Spinner className="size-4" /> : <PowerOff className="size-4" />} Pump OFF
            </button>
          </div>
          <div className="mt-5 flex flex-wrap gap-2 text-sm">
            <Badge tone="green">Soil {soil?.valid ? `${soil.percent.toFixed(0)}%` : '—'}</Badge>
            <Badge tone={water?.wet ? 'amber' : 'gray'}><CloudRain className="size-3.5" /> {!water?.valid ? 'Water sensor —' : water.wet ? 'Wet' : 'Dry'}</Badge>
            {soil?.calibrated === false && <Badge tone="amber">Soil not calibrated: automatic mode will not start</Badge>}
          </div>
          <p className="muted mt-3 text-xs">Water volume is not measured: there is no flow sensor. Only run time is recorded.</p>
        </Card>

        <Card title="Irrigation rules">
          <SettingsForm fields={IRRIGATION_FIELDS} values={config} path="/settings/system" toBody={(irrigation) => ({ irrigation })} onSaved={live.refresh} columns="grid-cols-1" />
        </Card>
      </div>

      <Card title="Irrigation history" className="mt-4">
        {logs.error && <ErrorBox message={logs.error} onRetry={logs.reload} />}
        {logs.data && !logs.data.items.length && <Empty icon={Droplet}>No irrigation runs recorded.</Empty>}
        {logs.data?.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Started</th><th>Mode</th><th>Duration</th><th>Started because</th><th>Stopped because</th></tr></thead>
                <tbody>
                  {logs.data.items.map((log) => (
                    <tr key={log._id}>
                      <td>{dateTime(log.startedAt)} {log.recordedOffline && <Badge>offline</Badge>}</td>
                      <td>{words(log.mode)}</td>
                      <td>{log.open ? <Badge tone="blue">Running</Badge> : duration(log.durationSec)}</td>
                      <td>{words(log.startReason)}</td>
                      <td>{words(log.stopReason)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={logs.data.page} pages={logs.data.pages} total={logs.data.total} onChange={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
