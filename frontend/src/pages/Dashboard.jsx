import { Link } from 'react-router-dom';
import { Apple, Bell, Camera, CircleCheck, Cpu, Droplet, Radio, ScanSearch, TriangleAlert } from 'lucide-react';
import { useLive } from '../context/LiveContext.jsx';
import { useApi } from '../lib/useApi.js';
import { duration, percent, shortTime, words } from '../lib/format.js';
import SensorGrid from '../components/SensorCards.jsx';
import AuthImage from '../components/AuthImage.jsx';
import { Badge, Card, Empty, ErrorBox, PageHeader } from '../components/ui.jsx';

function Status({ icon: Icon, label, value, on }) {
  return (
    <div className="card flex items-center gap-3 p-4">
      <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${on ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-slate-100 text-slate-400 dark:bg-white/8'}`}><Icon className="size-5" /></span>
      <div className="min-w-0">
        <p className="muted text-xs font-medium">{label}</p>
        <p className="truncate font-semibold">{value}</p>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const live = useLive();
  const { data, error, reload } = useApi('/analytics/dashboard', [live.mode, live.detectionTick, live.alertTick]);
  const simulated = live.mode === 'simulation';
  const pump = live.pump;

  return (
    <>
      <PageHeader title="Farm overview" subtitle={simulated ? 'Simulation mode: sensor values and the pump are simulated for testing.' : 'Live data from your ESP32 hardware.'}>
        <Link to="/detection" className="btn-primary"><ScanSearch className="size-4" /> Scan a fruit</Link>
      </PageHeader>

      <div className="mb-4 grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
        <Status icon={Cpu} label="ESP32 controller" on={live.controller.online} value={live.controller.online ? 'Connected' : 'Disconnected'} />
        <Status icon={Camera} label="ESP32-CAM" on={live.camera.online} value={live.camera.online ? 'Connected' : live.camera.configured ? 'Disconnected' : 'Not configured'} />
        <Status icon={Radio} label="MQTT broker" on={live.broker.connected} value={live.broker.connected ? 'Connected' : 'Disconnected'} />
        <Status icon={Droplet} label={simulated ? 'Water pump (virtual)' : 'Water pump'} on={pump?.on} value={!pump?.known ? 'Unknown' : pump.on ? `Running · ${duration(pump.runtimeSec)}` : 'Off'} />
      </div>

      {live.mode === 'real' && !live.controller.online && (
        <div className="mb-4"><ErrorBox message="The ESP32 is not connected. No values are shown until it reports. Check the Hardware page." /></div>
      )}
      <SensorGrid reading={live.reading} simulated={simulated} />

      {error && <div className="mt-4"><ErrorBox message={error} onRetry={reload} /></div>}
      {data && (
        <>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Status icon={Apple} label="Total fruit scans" on value={data.scans.total} />
            <Status icon={CircleCheck} label="Healthy fruit" on value={data.scans.healthy} />
            <Status icon={TriangleAlert} label="Unhealthy fruit" on value={data.scans.affected} />
          </div>
          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <Card title="Recent detections" action={<Link to="/detections" className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">View all</Link>}>
              {!data.detections.length ? <Empty icon={ScanSearch}>No fruit scans yet.</Empty> : (
                <ul className="space-y-3">
                  {data.detections.map((d) => (
                    <li key={d._id} className="flex items-center gap-3">
                      <AuthImage path={`/detections/${d._id}/image`} alt={d.fruit} className="size-12 shrink-0 rounded-lg object-cover" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{words(d.fruit)} · {d.diseaseName}</p>
                        <p className="muted text-xs">{shortTime(d.createdAt)} · confidence {percent(d.confidence)}</p>
                      </div>
                      <Badge tone={d.healthy ? 'green' : 'amber'}>{d.healthy ? 'Healthy' : 'Unhealthy'}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="Recent alerts" action={<Link to="/alerts" className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{data.activeAlerts} active</Link>}>
              {!data.alerts.length ? <Empty icon={Bell}>No alerts.</Empty> : (
                <ul className="space-y-3">
                  {data.alerts.map((a) => (
                    <li key={a._id} className="flex items-start gap-3 text-sm">
                      <TriangleAlert className={`mt-0.5 size-4 shrink-0 ${a.severity === 'critical' ? 'text-red-500' : a.severity === 'info' ? 'text-sky-500' : 'text-amber-500'}`} />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{a.title}</p>
                        <p className="muted text-xs">{a.message} · {shortTime(a.createdAt)}</p>
                      </div>
                      {a.active && <Badge tone="amber">Active</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
