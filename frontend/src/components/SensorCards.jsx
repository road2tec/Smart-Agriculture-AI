import { CloudRain, Droplets, FlaskConical, Sprout, Sun, Thermometer, Wind } from 'lucide-react';
import { words } from '../lib/format.js';
import { Badge } from './ui.jsx';

const fixed = (v, digits = 1) => (v === undefined || v === null ? null : v.toFixed(digits));

export const SENSORS = [
  { key: 'temperature', label: 'Temperature', icon: Thermometer, unit: '°C', color: 'text-orange-500', value: (d) => fixed(d.value) },
  { key: 'humidity', label: 'Humidity', icon: Droplets, unit: '%', color: 'text-sky-500', value: (d) => fixed(d.value, 0) },
  { key: 'soil', label: 'Soil moisture', icon: Sprout, unit: '%', color: 'text-emerald-600', bar: true, value: (d) => fixed(d.percent, 0), note: (d) => (d.calibrated === false ? 'Not calibrated' : null) },
  { key: 'ph', label: 'pH value', icon: FlaskConical, unit: 'pH', color: 'text-violet-500', value: (d) => fixed(d.value, 2), note: (d) => (d.calibrated === false ? `Calibration needed${d.voltage !== undefined ? ` · ${d.voltage.toFixed(3)} V` : ''}` : null) },
  { key: 'gas', label: 'Gas level (relative)', icon: Wind, unit: '%', color: 'text-slate-500', bar: true, value: (d) => fixed(d.percent, 0), note: (d) => [d.warmingUp ? 'Warming up' : null, d.raw !== undefined ? `raw ${d.raw}` : null].filter(Boolean).join(' · ') || null },
  { key: 'light', label: 'Light intensity', icon: Sun, unit: '%', color: 'text-amber-500', bar: true, value: (d) => fixed(d.percent, 0) },
  { key: 'water', label: 'Water detection', icon: CloudRain, unit: '', color: 'text-blue-500', value: (d) => (d.wet === undefined ? null : d.wet ? 'Wet' : 'Dry') },
];

const tone = (state) => (['dry', 'low', 'acidic', 'high', 'alkaline', 'wet'].includes(state) ? 'amber' : 'green');

export function SensorCard({ sensor, data, simulated }) {
  const value = data?.valid ? sensor.value(data) : null;
  const note = data && sensor.note?.(data);
  const Icon = sensor.icon;
  return (
    <div className="card animate-rise p-4 transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-center justify-between gap-2">
        <span className="muted text-sm font-medium">{sensor.label}</span>
        <Icon className={`size-5 shrink-0 ${sensor.color}`} />
      </div>
      <div className="mt-2 flex items-baseline gap-1">
        <span className={`text-3xl font-bold tracking-tight ${value === null ? 'muted' : ''}`}>{value ?? '—'}</span>
        {value !== null && <span className="muted text-sm">{sensor.unit}</span>}
      </div>
      {sensor.bar && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
          <div className="h-full rounded-full bg-emerald-600 transition-all duration-700" style={{ width: `${value ?? 0}%` }} />
        </div>
      )}
      <div className="mt-2 flex min-h-5 flex-wrap items-center gap-1.5">
        {!data && <Badge>No live data</Badge>}
        {data && !data.valid && data.calibrated !== false && <Badge tone="red">Invalid reading</Badge>}
        {data?.valid && data.state && sensor.key !== 'water' && <Badge tone={tone(data.state)}>{words(data.state)}</Badge>}
        {data && simulated && <Badge tone="blue">Simulated</Badge>}
        {note && <span className="muted text-xs">{note}</span>}
      </div>
    </div>
  );
}

export default function SensorGrid({ reading, simulated }) {
  return (
    <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {SENSORS.map((sensor) => <SensorCard key={sensor.key} sensor={sensor} data={reading?.[sensor.key]} simulated={simulated} />)}
    </div>
  );
}
