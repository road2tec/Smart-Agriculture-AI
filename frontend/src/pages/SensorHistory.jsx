import { useState } from 'react';
import { Database, Download } from 'lucide-react';
import { useLive } from '../context/LiveContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { download, queryString } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { dateTime, toIso } from '../lib/format.js';
import { SENSORS } from '../components/SensorCards.jsx';
import { Card, Empty, ErrorBox, Field, Loading, PageHeader, Pagination } from '../components/ui.jsx';

const empty = { sensor: '', from: '', to: '', source: '' };

export default function SensorHistory() {
  const toast = useToast();
  const { mode } = useLive();
  const [filters, setFilters] = useState(empty);
  const [page, setPage] = useState(1);
  const params = { ...filters, from: toIso(filters.from), to: toIso(filters.to) };
  const list = useApi(`/sensors${queryString({ ...params, page, limit: 25 })}`, [mode]);
  const set = (key) => (e) => { setFilters({ ...filters, [key]: e.target.value }); setPage(1); };
  const columns = filters.sensor ? SENSORS.filter((s) => s.key === filters.sensor) : SENSORS;

  return (
    <>
      <PageHeader title="Sensor history" subtitle={`Showing ${filters.source || mode || ''} records`}>
        <button className="btn-secondary" onClick={list.reload}>Refresh</button>
        <button className="btn-secondary" onClick={() => download(`/sensors/export.csv${queryString(params)}`, 'sensor-readings.csv').catch((e) => toast.error(e.message))}>
          <Download className="size-4" /> Export CSV
        </button>
      </PageHeader>
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Sensor type">
            <select className="input" value={filters.sensor} onChange={set('sensor')}>
              <option value="">All sensors</option>
              {SENSORS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </Field>
          <Field label="From"><input type="datetime-local" className="input" value={filters.from} onChange={set('from')} /></Field>
          <Field label="To"><input type="datetime-local" className="input" value={filters.to} onChange={set('to')} /></Field>
          <Field label="Records"><select className="input" value={filters.source} onChange={set('source')}><option value="">Current mode</option><option value="real">Real hardware</option><option value="simulation">Simulation</option></select></Field>
        </div>
      </Card>
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {list.loading && !list.data && <Loading />}
      {list.data && (
        <Card>
          {!list.data.items.length ? <Empty icon={Database}>No readings match these filters.</Empty> : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Time</th>{columns.map((s) => <th key={s.key}>{s.label}{s.unit && ` (${s.unit})`}</th>)}</tr></thead>
                <tbody>
                  {list.data.items.map((r) => (
                    <tr key={r._id}>
                      <td className="whitespace-nowrap">{dateTime(r.timestamp)}</td>
                      {columns.map((s) => <td key={s.key}>{(r[s.key]?.valid ? s.value(r[s.key]) : null) ?? <span className="muted">—</span>}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={list.data.page} pages={list.data.pages} total={list.data.total} onChange={setPage} />
        </Card>
      )}
    </>
  );
}
