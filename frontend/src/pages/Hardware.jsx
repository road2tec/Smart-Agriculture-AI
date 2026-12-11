import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, CircleX, PlugZap } from 'lucide-react';
import { useLive } from '../context/LiveContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { dateTime, words } from '../lib/format.js';
import SettingsForm, { IRRIGATION_FIELDS } from '../components/SettingsForm.jsx';
import { Badge, Card, ErrorBox, Loading, PageHeader, Segmented, Spinner } from '../components/ui.jsx';

const TESTS = [['mongodb', 'MongoDB'], ['mqtt', 'MQTT broker'], ['esp32', 'Main ESP32'], ['camera', 'ESP32-CAM'], ['ai', 'AI inference server']];

const number = (key, label, extra = {}) => ({ key, label, type: 'number', ...extra });

const CONNECTION = [
  { key: 'deviceId', label: 'ESP32 device ID', hint: 'Must match DEVICE_ID in secrets.h' },
  number('sensorIntervalSec', 'Sensor update interval (s)', { min: 2, max: 300 }),
];
const BROKER = [
  { key: 'host', label: 'MQTT broker address', hint: '127.0.0.1 when the broker runs on this computer' },
  number('port', 'MQTT port', { min: 1, max: 65535 }),
  { key: 'username', label: 'MQTT username' },
  { key: 'password', label: 'MQTT password', type: 'password', placeholder: 'Leave empty to keep' },
];
const THRESHOLDS = [
  number('soilLow', 'Low soil moisture (%)'), number('soilHigh', 'Excessive soil moisture (%)'),
  number('tempHigh', 'High temperature (°C)'), number('gasHigh', 'Abnormal gas level (%)'),
  number('humidityLow', 'Low humidity (%)'), number('humidityHigh', 'High humidity (%)'),
  number('phLow', 'Low pH'), number('phHigh', 'High pH'),
  number('lightLow', 'Low light (%)'), number('lightHigh', 'High light (%)'),
];

/** Calibration groups; `capture` copies the live raw reading into a field. */
const CALIBRATION = [
  {
    title: 'Soil moisture',
    help: 'Hold the probe in dry soil and press "Use as dry", then in saturated soil and press "Use as wet". Finally tick calibrated. Automatic irrigation stays off until then.',
    fields: [number('soilDryRaw', 'Raw value, dry soil'), number('soilWetRaw', 'Raw value, wet soil'), { key: 'soilCalibrated', label: 'Soil sensor is calibrated', type: 'checkbox' }],
    capture: [['soilDryRaw', 'Use as dry', (r) => r.soil?.raw], ['soilWetRaw', 'Use as wet', (r) => r.soil?.raw]],
  },
  {
    title: 'pH (two-point)',
    help: 'Rinse the probe, place it in pH 7 buffer, wait for a steady value and press "Use for pH 7". Repeat with pH 4 buffer. No pH is shown until both are stored.',
    fields: [
      number('phNeutralVoltage', 'Voltage in neutral buffer (V)', { nullable: true }), number('phNeutralBuffer', 'Neutral buffer pH'),
      number('phAcidVoltage', 'Voltage in acid buffer (V)', { nullable: true }), number('phAcidBuffer', 'Acid buffer pH'),
    ],
    capture: [['phNeutralVoltage', 'Use for pH 7', (r) => r.ph?.voltage], ['phAcidVoltage', 'Use for pH 4', (r) => r.ph?.voltage]],
  },
  {
    title: 'Gas (relative level)',
    help: 'After a few minutes of warm-up in clean air press "Use as clean air". The result is a relative level, not a concentration or air-quality index.',
    fields: [number('gasCleanRaw', 'Raw value, clean air (0%)'), number('gasMaxRaw', 'Raw value treated as 100%')],
    capture: [['gasCleanRaw', 'Use as clean air', (r) => r.gas?.raw]],
  },
  {
    title: 'Light (LDR)',
    help: 'Cover the sensor for the dark value; place it in bright light for the bright value.',
    fields: [number('ldrDarkRaw', 'Raw value, dark'), number('ldrBrightRaw', 'Raw value, bright')],
    capture: [['ldrDarkRaw', 'Use as dark', (r) => r.light?.raw], ['ldrBrightRaw', 'Use as bright', (r) => r.light?.raw]],
  },
  {
    title: 'Water / rain sensor',
    help: 'Compare the raw value dry and wet, then set a threshold between them. Raindrop boards usually read LOWER when wet.',
    fields: [number('waterThresholdRaw', 'Wet threshold (raw)'), { key: 'waterWetWhenAbove', label: 'Wet means the raw value is ABOVE the threshold', type: 'checkbox' }],
    capture: [],
  },
];

const RAW = { 'Soil moisture': (r) => r.soil?.raw, 'pH (two-point)': (r) => r.ph?.voltage, 'Gas (relative level)': (r) => r.gas?.raw, 'Light (LDR)': (r) => r.light?.raw, 'Water / rain sensor': (r) => r.water?.raw };

function Tests() {
  const [results, setResults] = useState({});
  const [busy, setBusy] = useState({});
  const run = async (target) => {
    setBusy((b) => ({ ...b, [target]: true }));
    const result = await api.post(`/hardware/test/${target}`).catch((e) => ({ ok: false, message: e.message }));
    setResults((r) => ({ ...r, [target]: result }));
    setBusy((b) => ({ ...b, [target]: false }));
  };
  return (
    <Card title="Connection tests" action={<button className="btn-secondary" onClick={() => TESTS.forEach(([t]) => run(t))}><PlugZap className="size-4" /> Test all</button>}>
      <ul className="divide-y divide-slate-100 dark:divide-white/5">
        {TESTS.map(([target, label]) => (
          <li key={target} className="flex flex-wrap items-center gap-3 py-3">
            <span className="w-40 text-sm font-semibold">{label}</span>
            <span className="min-w-0 flex-1 basis-52 text-sm" role="status">
              {results[target] ? (
                <span className="flex items-start gap-2">
                  {results[target].ok ? <CircleCheck className="size-5 shrink-0 text-emerald-600" /> : <CircleX className="size-5 shrink-0 text-red-500" />}
                  {results[target].message}
                </span>
              ) : <span className="muted">Not tested</span>}
            </span>
            <button className="btn-secondary" onClick={() => run(target)} disabled={busy[target]}>{busy[target] && <Spinner className="size-4" />} Test</button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function Hardware() {
  const toast = useToast();
  const live = useLive();
  const [tab, setTab] = useState('connection');
  const settings = useApi('/settings');
  const hardware = useApi('/hardware/status', [live.controller.online, live.camera.online]);

  if (settings.error) return <ErrorBox message={settings.error} onRetry={settings.reload} />;
  if (!settings.data) return <Loading />;
  const { system, calibration } = settings.data;
  const saved = async () => { await settings.reload(); await live.refresh(); };

  const capture = async (key, read) => {
    const value = live.reading && read(live.reading);
    if (value === undefined || value === null || live.mode !== 'real') return toast.error('A live reading from the real ESP32 is needed. Switch to real hardware mode.');
    try {
      await api.put('/settings/calibration', { [key]: value });
      toast.success(`Stored ${value}.`);
      await settings.reload();
    } catch (e) {
      toast.error(e.message);
    }
    return undefined;
  };

  return (
    <>
      <PageHeader title="Hardware connection" subtitle="Connection details, thresholds and calibration for the physical system.">
        <Badge tone={live.broker.connected ? 'green' : 'red'}>Broker {live.broker.connected ? 'connected' : 'disconnected'}</Badge>
        <Badge tone={live.controller.online ? 'green' : 'red'}>ESP32 {live.controller.online ? 'online' : 'offline'}</Badge>
      </PageHeader>
      <div className="mb-4">
        <Segmented label="Section" value={tab} onChange={setTab} options={[['connection', 'Connections'], ['rules', 'Thresholds'], ['calibration', 'Calibration'], ['devices', 'Devices']]} />
      </div>

      {tab === 'connection' && (
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="space-y-4">
            <Card title="MQTT broker">
              <SettingsForm fields={BROKER} values={system.mqtt} path="/settings/system" toBody={(mqtt) => ({ mqtt })} onSaved={saved} />
            </Card>
            <Card title="ESP32 controller">
              <SettingsForm fields={CONNECTION} values={system} path="/settings/system" onSaved={saved}>
                <Link to="/camera" className="btn-secondary">Camera IP and stream</Link>
              </SettingsForm>
            </Card>
          </div>
          <Tests />
        </div>
      )}

      {tab === 'rules' && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card title="Irrigation and pump limits">
            <SettingsForm fields={IRRIGATION_FIELDS} values={system.irrigation} path="/settings/system" toBody={(irrigation) => ({ irrigation })} onSaved={saved} />
          </Card>
          <Card title="Alert thresholds">
            <SettingsForm fields={THRESHOLDS} values={system.thresholds} path="/settings/system" toBody={(thresholds) => ({ thresholds })} onSaved={saved} />
          </Card>
        </div>
      )}

      {tab === 'calibration' && (
        <div className="grid gap-4 xl:grid-cols-2">
          {CALIBRATION.map((group) => (
            <Card key={group.title} title={group.title} action={<Badge>Live raw: {(live.mode === 'real' && live.reading && RAW[group.title](live.reading)) ?? '—'}</Badge>}>
              <p className="muted mb-3 text-sm">{group.help}</p>
              <SettingsForm fields={group.fields} values={calibration} path="/settings/calibration" onSaved={saved}>
                {group.capture.map(([key, label, read]) => <button key={key} type="button" className="btn-secondary" onClick={() => capture(key, read)}>{label}</button>)}
              </SettingsForm>
            </Card>
          ))}
        </div>
      )}

      {tab === 'devices' && (
        <div className="grid gap-4 xl:grid-cols-2">
          {!hardware.data?.devices.length && <Card><p className="muted text-sm">No device has connected yet.</p></Card>}
          {hardware.data?.devices.map((device) => (
            <Card key={device.deviceId} title={device.deviceId} action={<Badge tone={device.online ? 'green' : 'gray'}>{device.online ? 'Online' : 'Offline'}</Badge>}>
              <p className="muted text-sm">{words(device.type)} · IP {device.ip || '—'} · firmware {device.firmware || '—'} · last seen {dateTime(device.lastSeen)}</p>
              <p className="mt-3 mb-1 text-sm font-semibold">Connection history</p>
              <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
                {[...(device.history ?? [])].reverse().map((h) => (
                  <li key={h.at} className="flex justify-between"><span>{h.online ? 'Connected' : 'Disconnected'}</span><span className="muted">{dateTime(h.at)}</span></li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
