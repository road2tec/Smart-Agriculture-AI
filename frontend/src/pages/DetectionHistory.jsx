import { useEffect, useState } from 'react';
import { Download, History, Trash2, X } from 'lucide-react';
import { useLive } from '../context/LiveContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api, download, queryString } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { dateTime, percent, toIso, words } from '../lib/format.js';
import AuthImage from '../components/AuthImage.jsx';
import { AnnotatedImage } from '../components/DetectionResult.jsx';
import { Badge, Card, Empty, ErrorBox, Field, Loading, PageHeader, Pagination } from '../components/ui.jsx';

const empty = { fruit: '', healthy: '', from: '', to: '', source: '' };

function Detail({ record, onClose, onDelete }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let objectUrl;
    let cancelled = false;
    api.blob(`/detections/${record._id}/image`).then((blob) => {
      if (cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => {});
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [record._id]);
  const close = onClose;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={close}>
      <div role="dialog" aria-modal="true" className="card max-h-[92vh] w-full max-w-2xl overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">{words(record.fruit)} · {record.diseaseName}</h2>
          <button className="cursor-pointer" onClick={close} aria-label="Close"><X /></button>
        </div>
        {url ? <AnnotatedImage src={url} result={{ ...record, status: 'ok' }} /> : <Loading />}
        <dl className="mt-4 grid grid-cols-2 gap-y-1 text-sm">
          <dt className="muted">Date and time</dt><dd>{dateTime(record.createdAt)}</dd>
          <dt className="muted">Model confidence</dt><dd>{percent(record.confidence)}</dd>
          <dt className="muted">Input</dt><dd>{record.inputSource}</dd>
          <dt className="muted">Record type</dt><dd>{record.source}</dd>
          <dt className="muted">Model version</dt><dd className="break-all">{record.modelVersion}</dd>
        </dl>
        <ul className="mt-4 list-disc space-y-1 pl-5 text-sm">{record.suggestions.map((s) => <li key={s}>{s}</li>)}</ul>
        <p className="muted mt-2 text-xs">{record.disclaimer}</p>
        <button className="btn-danger mt-4" onClick={() => { onDelete(record); close(); }}><Trash2 className="size-4" /> Delete record</button>
      </div>
    </div>
  );
}

export default function DetectionHistory() {
  const toast = useToast();
  const { mode, detectionTick } = useLive();
  const [filters, setFilters] = useState(empty);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);

  const params = { ...filters, from: toIso(filters.from), to: toIso(filters.to) };
  const list = useApi(`/detections${queryString({ ...params, page, limit: 12 })}`, [mode, detectionTick]);
  const set = (key) => (e) => { setFilters({ ...filters, [key]: e.target.value }); setPage(1); };

  const remove = async (record) => {
    if (!window.confirm('Delete this detection and its image?')) return;
    try {
      await api.delete(`/detections/${record._id}`);
      toast.success('Detection deleted.');
      list.reload();
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <>
      <PageHeader title="Fruit health history" subtitle={`Showing ${filters.source || mode || ''} records`}>
        <button className="btn-secondary" onClick={() => download(`/detections/export.csv${queryString(params)}`, 'fruit-health-scans.csv').catch((e) => toast.error(e.message))}>
          <Download className="size-4" /> Export CSV
        </button>
      </PageHeader>
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Fruit"><select className="input" value={filters.fruit} onChange={set('fruit')}><option value="">All</option><option value="apple">Apple</option><option value="banana">Banana</option></select></Field>
          <Field label="Condition"><select className="input" value={filters.healthy} onChange={set('healthy')}><option value="">All</option><option value="true">Healthy</option><option value="false">Unhealthy</option></select></Field>
          <Field label="From"><input type="datetime-local" className="input" value={filters.from} onChange={set('from')} /></Field>
          <Field label="To"><input type="datetime-local" className="input" value={filters.to} onChange={set('to')} /></Field>
          <Field label="Records"><select className="input" value={filters.source} onChange={set('source')}><option value="">Current mode</option><option value="real">Real hardware</option><option value="simulation">Simulation</option></select></Field>
        </div>
      </Card>
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {list.loading && !list.data && <Loading />}
      {list.data && (
        <Card>
          {!list.data.items.length ? <Empty icon={History}>No detections match these filters.</Empty> : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Image</th><th>Date and time</th><th>Fruit</th><th>Condition</th><th>Confidence</th><th>Input</th><th /></tr></thead>
                <tbody>
                  {list.data.items.map((d) => (
                    <tr key={d._id}>
                      <td><button className="cursor-pointer" onClick={() => setSelected(d)} aria-label="View details"><AuthImage path={`/detections/${d._id}/image`} alt={d.diseaseName} className="size-12 rounded-lg object-cover" /></button></td>
                      <td>{dateTime(d.createdAt)}</td>
                      <td>{words(d.fruit)}</td>
                      <td><Badge tone={d.healthy ? 'green' : 'amber'}>{d.healthy ? 'Healthy' : 'Unhealthy'}</Badge></td>
                      <td>{percent(d.confidence)}</td>
                      <td>{d.inputSource}</td>
                      <td><button className="btn-secondary" onClick={() => setSelected(d)}>View</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={list.data.page} pages={list.data.pages} total={list.data.total} onChange={setPage} />
        </Card>
      )}
      {selected && <Detail record={selected} onClose={() => setSelected(null)} onDelete={remove} />}
    </>
  );
}
