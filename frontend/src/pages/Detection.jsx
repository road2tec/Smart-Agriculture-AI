import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, ImageUp, Play, ScanSearch, Square, SwitchCamera, VideoOff } from 'lucide-react';
import { useLive } from '../context/LiveContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { percent, shortTime, words } from '../lib/format.js';
import AuthImage from '../components/AuthImage.jsx';
import DetectionResult, { AnnotatedImage, Boxes } from '../components/DetectionResult.jsx';
import { Badge, Card, Empty, PageHeader, Segmented, Spinner } from '../components/ui.jsx';

const LIVE_PAUSE_MS = 300; // the next frame is sent only after the previous answer arrives

export default function Detection() {
  const toast = useToast();
  const { detectionTick, mode, camera } = useLive();
  const [source, setSource] = useState('upload');
  const [fruit, setFruit] = useState('auto');
  const [frame, setFrame] = useState(null); // { blob, url }
  const [outcome, setOutcome] = useState(null); // { result, saved, url }
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [webcam, setWebcam] = useState('idle');
  const video = useRef(null);
  const loop = useRef(0);
  const fruitRef = useRef(fruit);
  fruitRef.current = fruit;

  const cameraInfo = useApi('/hardware/camera', [camera.configured, camera.online]);
  const history = useApi('/detections?limit=6', [detectionTick, mode]);

  const stop = useCallback(() => {
    loop.current += 1;
    setRunning(false);
  }, []);

  // Webcam lifetime follows the selected input.
  useEffect(() => {
    if (source !== 'webcam') return undefined;
    let stream;
    let cancelled = false;
    setWebcam('starting');
    if (!navigator.mediaDevices?.getUserMedia) {
      setWebcam('This browser does not allow camera access here. Open the site as http://localhost:5173.');
      return undefined;
    }
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        video.current.srcObject = s;
        return video.current.play().then(() => setWebcam('ready'));
      })
      .catch((e) => !cancelled && setWebcam(e.name === 'NotAllowedError' ? 'Camera permission was denied.' : `No webcam available (${e.name}).`));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
      setWebcam('idle');
    };
  }, [source]);

  useEffect(() => () => { loop.current += 1; }, []);
  useEffect(() => () => { if (frame) URL.revokeObjectURL(frame.url); }, [frame]);

  const changeSource = (next) => {
    stop();
    setSource(next);
    setFrame(null);
    setOutcome(null);
  };

  const grab = async () => {
    if (source === 'webcam') {
      const element = video.current;
      if (!element?.videoWidth) throw new Error('The webcam is not ready yet.');
      const canvas = Object.assign(document.createElement('canvas'), { width: element.videoWidth, height: element.videoHeight });
      canvas.getContext('2d').drawImage(element, 0, 0);
      return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    }
    if (source === 'esp32cam') return api.blob('/hardware/camera/capture');
    if (!frame) throw new Error('Choose an image first.');
    return frame.blob;
  };

  const analyse = async (blob, live) => {
    const form = new FormData();
    form.append('fruit', fruitRef.current);
    form.append('inputSource', source);
    form.append('live', String(live));
    form.append('image', blob, 'fruit.jpg');
    const response = await api.post('/detections/analyze', form);
    setOutcome((previous) => {
      if (previous) URL.revokeObjectURL(previous.url);
      return { result: response.result, saved: live ? response.saved : undefined, url: URL.createObjectURL(blob) };
    });
  };

  const capture = async () => {
    try {
      const blob = await grab();
      setFrame({ blob, url: URL.createObjectURL(blob) });
      setOutcome(null);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const analyseOnce = async () => {
    setBusy(true);
    try {
      await analyse(frame?.blob ?? (await grab()), false);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    const mine = ++loop.current;
    setRunning(true);
    setFrame(null);
    while (loop.current === mine) {
      try {
        const blob = await grab();
        if (loop.current !== mine) break;
        await analyse(blob, true);
      } catch (e) {
        toast.error(e.message);
        stop();
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, LIVE_PAUSE_MS));
    }
  };

  const choose = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Please choose an image file.');
    if (file.size > 8 * 1024 * 1024) return toast.error('The image must be smaller than 8 MB.');
    setFrame({ blob: file, url: URL.createObjectURL(file) });
    setOutcome(null);
    return undefined;
  };

  const streamUrl = cameraInfo.data?.urls?.stream;

  const preview = () => {
    if (source === 'upload') {
      return frame ? <img src={frame.url} alt="Selected" className="mx-auto max-h-[380px] rounded-xl" /> : (
        <label
          className="muted flex h-64 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 text-sm hover:border-emerald-500 dark:border-white/15"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}
        >
          <ImageUp className="size-8" />
          Drop a fruit photo here or click to choose
          <input type="file" accept="image/jpeg,image/png,image/webp,image/bmp" className="sr-only" onChange={(e) => choose(e.target.files[0])} />
        </label>
      );
    }
    if (source === 'webcam') {
      return (
        <>
          <div className={`relative mx-auto w-fit max-w-full ${frame ? 'hidden' : ''}`}>
            <video ref={video} muted playsInline className="block max-h-[380px] max-w-full rounded-xl bg-black" />
            {running && <Boxes result={outcome?.result} />}
          </div>
          {frame && <img src={frame.url} alt="Captured" className="mx-auto max-h-[380px] rounded-xl" />}
          {webcam !== 'ready' && <p className="muted mt-2 text-center text-sm">{webcam === 'starting' ? 'Starting webcam…' : webcam}</p>}
        </>
      );
    }
    if (frame) return <img src={frame.url} alt="Captured" className="mx-auto max-h-[380px] rounded-xl" />;
    return streamUrl && camera.online
      ? (
        <div className="relative mx-auto w-fit max-w-full">
          <img src={streamUrl} alt="ESP32-CAM live view" className="block max-h-[380px] max-w-full rounded-xl bg-black" />
          {running && <Boxes result={outcome?.result} />}
        </div>
      )
      : <Empty icon={VideoOff}>ESP32-CAM is not connected. <Link to="/camera" className="font-semibold text-emerald-700 underline dark:text-emerald-400">Set its IP address</Link>, or use the webcam or an upload.</Empty>;
  };

  const unavailable = (source === 'webcam' && webcam !== 'ready') || (source === 'esp32cam' && !camera.online) || (source === 'upload' && !frame);

  return (
    <>
      <PageHeader title="AI fruit health detection" subtitle="Apple and banana only: is the fruit healthy or unhealthy? One fruit, close to the camera, in good light gives the best result.">
        <Badge tone={mode === 'real' ? 'green' : 'blue'}>Saved as {mode === 'real' ? 'real' : 'simulation'} records</Badge>
      </PageHeader>
      <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Segmented label="Image source" value={source} onChange={changeSource} options={[['upload', 'Upload'], ['webcam', 'Laptop webcam'], ['esp32cam', 'ESP32-CAM']]} />
            <Segmented label="Fruit" value={fruit} onChange={setFruit} options={[['auto', 'Auto detect'], ['apple', 'Apple'], ['banana', 'Banana']]} />
          </div>
          {preview()}
          <div className="mt-4 flex flex-wrap gap-2">
            {source !== 'upload' && (
              <>
                {running
                  ? <button className="btn-danger" onClick={stop}><Square className="size-4" /> Stop detection</button>
                  : <button className="btn-primary" onClick={start} disabled={busy || (source === 'webcam' ? webcam !== 'ready' : !camera.online)}><Play className="size-4" /> Start detection</button>}
                <button className="btn-secondary" onClick={capture} disabled={running || (source === 'webcam' ? webcam !== 'ready' : !camera.online)}><Camera className="size-4" /> Capture image</button>
              </>
            )}
            <button className={source === 'upload' ? 'btn-primary' : 'btn-secondary'} onClick={analyseOnce} disabled={busy || running || (unavailable && !frame)}>
              {busy ? <Spinner className="size-4" /> : <ScanSearch className="size-4" />} Analyze image
            </button>
            {frame && !running && (
              <button className="btn-secondary" onClick={() => { setFrame(null); setOutcome(null); }}>
                <SwitchCamera className="size-4" /> {source === 'upload' ? 'Choose another' : 'Back to live view'}
              </button>
            )}
          </div>
          <p className="muted mt-3 text-xs">Automatic identification can mistake badly rotted fruit. Choose Apple or Banana yourself for the most reliable result.</p>
        </Card>

        <Card title={running ? 'Real-time result' : 'Result'} action={(busy || running) && <Spinner className="size-4 text-emerald-600" />}>
          {!outcome ? <Empty icon={ScanSearch}>Capture or upload a fruit image, then analyze it.</Empty> : (
            <div className="space-y-4">
              <AnnotatedImage src={outcome.url} result={outcome.result} />
              <DetectionResult result={outcome.result} saved={outcome.saved} />
            </div>
          )}
        </Card>
      </div>

      <Card title="Detection history" className="mt-4" action={<Link to="/detections" className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Full history</Link>}>
        {!history.data?.items.length ? <Empty>No saved detections yet.</Empty> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {history.data.items.map((d) => (
              <figure key={d._id} className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">
                <AuthImage path={`/detections/${d._id}/image`} alt={d.diseaseName} className="h-28 w-full object-cover" />
                <figcaption className="p-2 text-xs">
                  <p className="truncate font-semibold">{words(d.fruit)} · {d.diseaseName}</p>
                  <p className="muted">{percent(d.confidence)} · {shortTime(d.createdAt)}</p>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
