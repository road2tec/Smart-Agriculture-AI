import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Cpu, FlaskConical, Moon, Sun } from 'lucide-react';
import { useLive } from '../context/LiveContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { useTheme } from '../components/Layout.jsx';
import { Badge, Card, ErrorBox, Loading, PageHeader, Spinner } from '../components/ui.jsx';

export default function SettingsPage() {
  const toast = useToast();
  const live = useLive();
  const theme = useTheme();
  const ai = useApi('/hardware/ai');
  const [busy, setBusy] = useState(false);

  const act = async (task) => {
    setBusy(true);
    try {
      await task();
      await live.refresh();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (operatingMode) => act(async () => {
    await api.put('/settings/mode', { operatingMode });
    toast.success(operatingMode === 'real' ? 'Real hardware mode.' : 'Simulation mode.');
  });
  const simulate = (body) => act(() => api.post('/hardware/simulator', body));

  const modes = [
    ['simulation', FlaskConical, 'Simulation mode', 'Run the whole website without hardware. Sensor values and the pump are simulated and clearly labelled. AI detection is genuine.'],
    ['real', Cpu, 'Real hardware mode', 'Values come only from your ESP32 over MQTT, images from the ESP32-CAM, and the pump button drives the real relay.'],
  ];

  return (
    <>
      <PageHeader title="System settings">{busy && <Spinner />}</PageHeader>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Operating mode" className="xl:col-span-2">
          <div className="grid gap-3 md:grid-cols-2">
            {modes.map(([key, Icon, title, text]) => (
              <button
                key={key} onClick={() => live.mode !== key && switchMode(key)} aria-pressed={live.mode === key} disabled={busy}
                className={`cursor-pointer rounded-2xl border-2 p-4 text-left transition ${live.mode === key ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-500/10' : 'border-slate-200 hover:border-emerald-400 dark:border-white/10'}`}
              >
                <span className="flex items-center gap-2 font-semibold"><Icon className="size-5" /> {title} {live.mode === key && <Badge tone="green">Selected</Badge>}</span>
                <span className="muted mt-1 block text-sm">{text}</span>
              </button>
            ))}
          </div>
          <p className="muted mt-3 text-xs">Records are stored separately for each mode. A powered ESP32 keeps irrigating by its own rules even while the website shows simulation mode.</p>
        </Card>

        {live.mode === 'simulation' && (
          <Card title="Simulator controls">
            <p className="muted mb-3 text-sm">Try the safety rules without hardware.</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-secondary" disabled={busy} onClick={() => simulate({ rain: !live.simulator.rain })}>{live.simulator.rain ? 'Stop rain' : 'Simulate rain'}</button>
              <button className="btn-secondary" disabled={busy} onClick={() => simulate({ soilFault: !live.simulator.soilFault })}>{live.simulator.soilFault ? 'Repair soil sensor' : 'Break soil sensor'}</button>
              <button className="btn-secondary" disabled={busy} onClick={() => simulate({ soil: 20 })}>Make soil dry</button>
              <button className="btn-secondary" disabled={busy} onClick={() => simulate({ soil: 75 })}>Make soil wet</button>
            </div>
          </Card>
        )}

        <Card title="Appearance">
          <button className="btn-secondary" onClick={theme.toggle}>{theme.dark ? <Sun className="size-4" /> : <Moon className="size-4" />} Switch to {theme.dark ? 'light' : 'dark'} mode</button>
        </Card>

        <Card title="Rules and connections">
          <p className="muted mb-3 text-sm">Thresholds, pump limits, calibration and broker settings are on the Hardware page.</p>
          <Link to="/hardware" className="btn-secondary">Open Hardware page</Link>
        </Card>

        <Card title="AI models" className="xl:col-span-2">
          {ai.loading && !ai.data && <Loading />}
          {ai.data && ai.data.status !== 'ok' && <ErrorBox message={ai.data.error} onRetry={ai.reload} />}
          {ai.data?.models && (
            <div className="grid gap-3 lg:grid-cols-2">
              {Object.entries(ai.data.models).map(([key, m]) => (
                <div key={key} className="rounded-xl border border-slate-200 p-4 text-sm dark:border-white/10">
                  <p className="font-semibold">{m.name}</p>
                  <p className="muted mt-1 text-xs break-all">{m.version}</p>
                  {m.classes && <p className="mt-2 flex flex-wrap gap-1">{m.classes.map((c) => <Badge key={c}>{c}</Badge>)}</p>}
                  <p className="muted mt-2 text-xs">{m.license}</p>
                </div>
              ))}
            </div>
          )}
          <p className="muted mt-3 text-xs">The system reports only healthy or unhealthy. It does not name diseases and cannot see problems inside the fruit.</p>
        </Card>
      </div>
    </>
  );
}
