import { useMemo, useState } from 'react';
import { useLive } from '../context/LiveContext.jsx';
import { queryString } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { toIso } from '../lib/format.js';
import { CountBars, HealthDonut, TrendChart } from '../components/charts.jsx';
import { Card, ErrorBox, Field, Loading, PageHeader, Segmented } from '../components/ui.jsx';

const RANGES = { '1h': 1 / 24, '24h': 1, '7d': 7, '30d': 30 };
const SENSOR_CHARTS = [
  ['temperature', 'Temperature', '°C', 'var(--series-orange)'],
  ['humidity', 'Humidity', '%', 'var(--series-blue)'],
  ['soil', 'Soil moisture', '%', 'var(--series-green)'],
  ['ph', 'pH', 'pH', 'var(--series-violet)'],
  ['gas', 'Gas sensor (relative)', '%', 'var(--series-aqua)'],
  ['light', 'Light intensity', '%', 'var(--series-yellow)'],
];

export default function Analytics() {
  const { mode } = useLive();
  const [range, setRange] = useState('24h');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [nonce, setNonce] = useState(0);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const query = useMemo(() => {
    if (range === 'custom') return queryString({ from: toIso(custom.from), to: toIso(custom.to), tz });
    return queryString({ from: new Date(Date.now() - RANGES[range] * 86_400_000).toISOString(), tz });
  }, [range, custom, tz, nonce]);

  const sensors = useApi(`/analytics/sensors${query}`, [mode]);
  const irrigation = useApi(`/analytics/irrigation${query}`, [mode]);
  const diseases = useApi(`/analytics/diseases${query}`, [mode]);
  const error = sensors.error || irrigation.error || diseases.error;
  const long = range === '7d' || range === '30d' || range === 'custom';
  const formatTime = (v) => new Date(v).toLocaleString([], long ? { month: 'short', day: 'numeric', hour: '2-digit' } : { hour: '2-digit', minute: '2-digit' });

  return (
    <>
      <PageHeader title="Analytics" subtitle={`Built from stored ${mode ?? ''} records only.`}>
        <Segmented label="Date range" value={range} onChange={setRange} options={[['1h', '1 hour'], ['24h', '24 hours'], ['7d', '7 days'], ['30d', '30 days'], ['custom', 'Custom']]} />
        <button className="btn-secondary" onClick={() => setNonce((n) => n + 1)}>Refresh</button>
      </PageHeader>
      {range === 'custom' && (
        <Card className="mb-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From"><input type="datetime-local" className="input" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></Field>
            <Field label="To"><input type="datetime-local" className="input" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></Field>
          </div>
        </Card>
      )}
      {error && <div className="mb-4"><ErrorBox message={error} /></div>}
      {!sensors.data && !error ? <Loading /> : (
        <div className="grid gap-4 xl:grid-cols-2">
          {SENSOR_CHARTS.map(([key, name, unit, color]) => (
            <Card key={key} title={`${name} history (${unit})`}>
              <TrendChart data={sensors.data?.points ?? []} dataKey={key} name={name} unit={unit} color={color} formatTime={formatTime} />
            </Card>
          ))}
          <Card title="Irrigation frequency (runs per day)">
            <CountBars data={irrigation.data?.days ?? []} x="date" bars={[{ key: 'runs', name: 'Runs', color: 'var(--series-blue)' }]} />
          </Card>
          <Card title="Pump operating duration (minutes per day)">
            <CountBars data={irrigation.data?.days ?? []} x="date" unit=" min" bars={[{ key: 'minutes', name: 'Duration', color: 'var(--series-aqua)' }]} />
          </Card>
          <Card title="Healthy versus unhealthy fruit">
            <HealthDonut healthy={diseases.data?.healthy ?? 0} affected={diseases.data?.affected ?? 0} />
          </Card>
          <Card title="Daily detection count">
            <CountBars data={diseases.data?.daily ?? []} x="date" bars={[{ key: 'healthy', name: 'Healthy', color: 'var(--series-blue)' }, { key: 'affected', name: 'Unhealthy', color: 'var(--series-orange)' }]} />
          </Card>
          <Card title="Apple results">
            <CountBars data={diseases.data?.apple ?? []} x="name" layout="vertical" bars={[{ key: 'count', name: 'Detections', color: 'var(--series-red)' }]} />
          </Card>
          <Card title="Banana results">
            <CountBars data={diseases.data?.banana ?? []} x="name" layout="vertical" bars={[{ key: 'count', name: 'Detections', color: 'var(--series-orange)' }]} />
          </Card>
        </div>
      )}
    </>
  );
}
