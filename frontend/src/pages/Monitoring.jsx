import { useEffect, useState } from 'react';
import { useLive } from '../context/LiveContext.jsx';
import { api } from '../lib/api.js';
import { dateTime } from '../lib/format.js';
import SensorGrid from '../components/SensorCards.jsx';
import { TrendChart } from '../components/charts.jsx';
import { Badge, Card, ErrorBox, PageHeader } from '../components/ui.jsx';

const CHARTS = [
  ['temperature', 'value', 'Temperature', '°C', 'var(--series-orange)'],
  ['humidity', 'value', 'Humidity', '%', 'var(--series-blue)'],
  ['soil', 'percent', 'Soil moisture', '%', 'var(--series-green)'],
  ['ph', 'value', 'pH', 'pH', 'var(--series-violet)'],
  ['gas', 'percent', 'Gas level', '%', 'var(--series-aqua)'],
  ['light', 'percent', 'Light', '%', 'var(--series-yellow)'],
];
const MAX_POINTS = 60;

const toPoint = (reading) => ({
  time: reading.timestamp,
  ...Object.fromEntries(CHARTS.map(([key, field]) => [key, reading[key]?.valid ? reading[key][field] ?? null : null])),
});
const clock = (value) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export default function Monitoring() {
  const { reading, mode, controller } = useLive();
  const [points, setPoints] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!mode) return;
    setPoints([]);
    const since = new Date(Date.now() - 15 * 60_000).toISOString();
    api.get(`/sensors?limit=${MAX_POINTS}&from=${since}&source=${mode}`)
      .then((page) => { setPoints(page.items.reverse().map(toPoint)); setError(null); })
      .catch((e) => setError(e.message));
  }, [mode]);

  useEffect(() => {
    if (!reading || reading.source !== mode) return;
    setPoints((list) => (list.at(-1)?.time === reading.timestamp ? list : [...list, toPoint(reading)].slice(-MAX_POINTS)));
  }, [reading, mode]);

  return (
    <>
      <PageHeader title="Live sensor monitoring" subtitle={reading ? `Last update ${dateTime(reading.timestamp)} from ${reading.deviceId}` : 'Waiting for sensor data…'}>
        {mode === 'simulation' ? <Badge tone="blue">Simulated data</Badge> : <Badge tone={controller.online ? 'green' : 'red'}>{controller.online ? 'ESP32 online' : 'ESP32 offline'}</Badge>}
      </PageHeader>
      {error && <div className="mb-4"><ErrorBox message={error} /></div>}
      <SensorGrid reading={reading} simulated={mode === 'simulation'} />
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {CHARTS.map(([key, , name, unit, color]) => (
          <Card key={key} title={`${name} (${unit}) · last 15 minutes`}>
            <TrendChart data={points} dataKey={key} name={name} unit={unit} color={color} formatTime={clock} height={190} />
          </Card>
        ))}
      </div>
    </>
  );
}
