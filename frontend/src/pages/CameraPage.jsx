import { useEffect, useRef, useState } from 'react';
import { Camera, Download, RefreshCw, Save, VideoOff } from 'lucide-react';
import { useLive } from '../context/LiveContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { Badge, Card, Empty, ErrorBox, Field, Loading, PageHeader, Spinner } from '../components/ui.jsx';

export default function CameraPage() {
  const toast = useToast();
  const { camera } = useLive();
  const info = useApi('/hardware/camera');
  const [form, setForm] = useState(null);
  const [streaming, setStreaming] = useState(true);
  const [streamError, setStreamError] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [snapshot, setSnapshot] = useState(null);
  const [busy, setBusy] = useState(null);
  const stream = useRef(null);

  useEffect(() => {
    if (info.data && !form) setForm({ ip: info.data.settings.ip, streamUrl: info.data.settings.streamUrl, resolution: info.data.settings.resolution });
  }, [info.data, form]);
  // The camera serves one stream client at a time; release it when leaving the page.
  useEffect(() => () => stream.current?.setAttribute('src', ''), []);
  useEffect(() => () => { if (snapshot) URL.revokeObjectURL(snapshot); }, [snapshot]);

  const run = async (name, task) => {
    setBusy(name);
    try {
      await task();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };

  const save = (event) => {
    event.preventDefault();
    run('save', async () => {
      const result = await api.put('/settings/camera', form);
      toast[result.applied ? 'success' : 'warning'](result.message);
      setStreamError(false);
      setNonce((n) => n + 1);
      await info.reload();
    });
  };

  const test = () => run('test', async () => {
    const result = await api.post('/hardware/test/camera');
    toast[result.ok ? 'success' : 'error'](result.message);
    if (result.ok) { setStreamError(false); setNonce((n) => n + 1); }
  });

  const capture = () => run('capture', async () => setSnapshot(URL.createObjectURL(await api.blob('/hardware/camera/capture'))));

  if (info.error) return <ErrorBox message={info.error} onRetry={info.reload} />;
  if (!form) return <Loading />;
  const url = info.data.urls?.stream;
  const status = camera.info;

  return (
    <>
      <PageHeader title="ESP32-CAM" subtitle="Live stream and still capture. Disease analysis runs on this computer, not on the camera.">
        <Badge tone={camera.online ? 'green' : 'red'}>{camera.online ? 'Connected' : camera.configured ? 'Disconnected' : 'Not configured'}</Badge>
      </PageHeader>
      <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
        <Card title="Live stream" action={url && <button className="btn-secondary" onClick={() => { setStreaming(!streaming); setStreamError(false); }}>{streaming ? 'Stop stream' : 'Start stream'}</button>}>
          {url && streaming && !streamError ? (
            <img ref={stream} key={nonce} src={url} alt="ESP32-CAM live stream" onError={() => setStreamError(true)} className="w-full rounded-xl bg-black" />
          ) : (
            <Empty icon={VideoOff}>
              {!url ? 'Enter the camera IP address to see the stream.' : streamError ? 'The stream could not be loaded. Check the camera and try again.' : 'Stream stopped.'}
              {streamError && <div><button className="btn-secondary mt-3" onClick={() => { setStreamError(false); setNonce((n) => n + 1); }}><RefreshCw className="size-4" /> Retry</button></div>}
            </Empty>
          )}
          <button className="btn-primary mt-4" onClick={capture} disabled={!url || busy === 'capture'}>
            {busy === 'capture' ? <Spinner className="size-4" /> : <Camera className="size-4" />} Capture image
          </button>
        </Card>
        <div className="space-y-4">
          <Card title="Camera connection">
            <form onSubmit={save} className="space-y-3">
              <Field label="Camera IP address" hint="Printed in the ESP32-CAM serial monitor, e.g. 192.168.1.50">
                <input className="input" value={form.ip} onChange={(e) => setForm({ ...form, ip: e.target.value.trim() })} placeholder="192.168.1.50" />
              </Field>
              <Field label="Stream URL (optional)" hint="Leave empty to use http://<ip>:81/stream">
                <input className="input" value={form.streamUrl} onChange={(e) => setForm({ ...form, streamUrl: e.target.value })} />
              </Field>
              <Field label="Resolution">
                <select className="input" value={form.resolution} onChange={(e) => setForm({ ...form, resolution: e.target.value })}>
                  <option value="QVGA">QVGA (320×240)</option>
                  <option value="VGA">VGA (640×480)</option>
                  <option value="SVGA">SVGA (800×600)</option>
                  <option value="XGA">XGA (1024×768)</option>
                  <option value="UXGA">UXGA (1600×1200)</option>
                </select>
              </Field>
              <div className="flex gap-2">
                <button className="btn-primary" disabled={busy === 'save'}>{busy === 'save' ? <Spinner className="size-4" /> : <Save className="size-4" />} Save</button>
                <button type="button" className="btn-secondary" onClick={test} disabled={busy === 'test'}>{busy === 'test' && <Spinner className="size-4" />} Test connection</button>
              </div>
            </form>
            {status && <p className="muted mt-3 text-xs">Reported by camera: {status.resolution} · signal {status.rssi} dBm · up {status.uptimeSec} s</p>}
            {!camera.online && camera.error && <p className="muted mt-3 text-xs">Last error: {camera.error}</p>}
          </Card>
          {snapshot && (
            <Card title="Captured image" action={<a className="btn-secondary" href={snapshot} download={`capture-${Date.now()}.jpg`}><Download className="size-4" /> Save</a>}>
              <img src={snapshot} alt="Captured from ESP32-CAM" className="w-full rounded-xl" />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
