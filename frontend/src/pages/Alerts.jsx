import { useState } from 'react';
import { BellOff, CheckCheck, Info, OctagonAlert, TriangleAlert } from 'lucide-react';
import { useLive } from '../context/LiveContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api, queryString } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { dateTime } from '../lib/format.js';
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader, Pagination, Segmented } from '../components/ui.jsx';

const ICONS = { critical: [OctagonAlert, 'text-red-500'], warning: [TriangleAlert, 'text-amber-500'], info: [Info, 'text-sky-500'] };

export default function Alerts() {
  const toast = useToast();
  const { mode, alertTick } = useLive();
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const list = useApi(`/alerts${queryString({ active: filter, page, limit: 15 })}`, [mode, alertTick]);

  const read = (path) => api.post(path).then(list.reload).catch((e) => toast.error(e.message));

  return (
    <>
      <PageHeader title="Alerts and notifications" subtitle={list.data ? `${list.data.unread} unread` : undefined}>
        <Segmented label="Filter" value={filter} onChange={(v) => { setFilter(v); setPage(1); }} options={[['', 'All'], ['true', 'Active'], ['false', 'Resolved']]} />
        <button className="btn-secondary" onClick={() => read('/alerts/read-all')} disabled={!list.data?.unread}><CheckCheck className="size-4" /> Mark all read</button>
      </PageHeader>
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {list.loading && !list.data && <Loading />}
      {list.data && (
        <>
          {!list.data.items.length && <Card><Empty icon={BellOff}>No alerts here.</Empty></Card>}
          <ul className="space-y-3">
            {list.data.items.map((a) => {
              const [Icon, color] = ICONS[a.severity];
              return (
                <li key={a._id} className={`card animate-rise flex flex-wrap items-start gap-3 p-4 ${a.acknowledged ? 'opacity-70' : ''}`}>
                  <Icon className={`mt-0.5 size-5 shrink-0 ${color}`} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">{a.title} {a.active && <Badge tone="amber">Active</Badge>} {!a.acknowledged && <Badge tone="blue">New</Badge>}</p>
                    <p className="text-sm">{a.message}</p>
                    {a.recommendation && <p className="muted mt-1 text-sm">Recommendation: {a.recommendation}</p>}
                    <p className="muted mt-1 text-xs">{dateTime(a.createdAt)}{a.resolvedAt && a.resolvedAt !== a.createdAt && ` · cleared ${dateTime(a.resolvedAt)}`}</p>
                  </div>
                  {!a.acknowledged && <button className="btn-secondary" onClick={() => read(`/alerts/${a._id}/read`)}>Mark read</button>}
                </li>
              );
            })}
          </ul>
          <Pagination page={list.data.page} pages={list.data.pages} total={list.data.total} onChange={setPage} />
        </>
      )}
    </>
  );
}
