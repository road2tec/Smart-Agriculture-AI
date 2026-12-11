import { CircleCheck, CircleHelp, TriangleAlert } from 'lucide-react';
import { dateTime, percent, words } from '../lib/format.js';
import { Badge } from './ui.jsx';

const REASONS = {
  too_dark: 'The picture is too dark.',
  overexposed: 'The picture is overexposed.',
  blurred: 'The picture is blurred. Hold still and keep the fruit in focus.',
  not_a_supported_fruit: 'No apple or banana was recognised. Move the fruit closer, avoid glare, or choose Apple or Banana yourself.',
  looks_like_banana: 'This looks like a banana, not an apple.',
  looks_like_apple: 'This looks like an apple, not a banana.',
};

/** One box, positioned as a share of the analysed picture so it scales with the display. */
function Box({ box, width, height, color, label }) {
  return (
    <div
      className={`pointer-events-none absolute rounded-sm border-2 ${color.border}`}
      style={{ left: `${(box[0] / width) * 100}%`, top: `${(box[1] / height) * 100}%`, width: `${((box[2] - box[0]) / width) * 100}%`, height: `${((box[3] - box[1]) / height) * 100}%` }}
    >
      <span className={`absolute top-0 left-0 px-1 text-[11px] font-semibold whitespace-nowrap text-black ${color.fill}`}>{label}</span>
    </div>
  );
}

const GREEN = { border: 'border-emerald-400', fill: 'bg-emerald-400' };
const AMBER = { border: 'border-amber-400', fill: 'bg-amber-400' };

/** The located fruit. Parent must be `relative`. */
export function Boxes({ result }) {
  const { imageWidth: width, imageHeight: height, fruitBox, status } = result ?? {};
  if (!width || !height || fruitBox?.length !== 4 || status !== 'ok') return null;
  return (
    <Box
      box={fruitBox} width={width} height={height} color={result.healthy ? GREEN : AMBER}
      label={`${words(result.fruit)}: ${result.healthy ? 'Healthy' : 'Unhealthy'} ${Math.round(result.confidence * 100)}%`}
    />
  );
}

export function AnnotatedImage({ src, result }) {
  return (
    <div className="relative mx-auto w-fit max-w-full">
      <img src={src} alt="Analysed fruit" className="block max-h-[420px] max-w-full rounded-xl" />
      <Boxes result={result} />
    </div>
  );
}

export default function DetectionResult({ result, saved }) {
  if (result.status !== 'ok') {
    return (
      <div className="animate-rise text-center" role="status">
        <CircleHelp className="mx-auto size-10 text-slate-400" />
        <p className="mt-3 font-semibold">{result.message}</p>
        <p className="muted mt-1 text-sm">{REASONS[result.reason]}</p>
      </div>
    );
  }
  const Icon = result.healthy ? CircleCheck : TriangleAlert;
  return (
    <div className="animate-rise space-y-4" role="status">
      <div className="flex items-start gap-3">
        <Icon className={`size-10 shrink-0 ${result.healthy ? 'text-emerald-600' : 'text-amber-500'}`} />
        <div>
          <p className="muted text-sm">{words(result.fruit)}</p>
          <p className="text-2xl font-bold">{result.healthy ? 'Healthy' : 'Unhealthy'}</p>
          {result.lowCertainty && <div className="mt-1"><Badge tone="blue">Low certainty: check the fruit yourself</Badge></div>}
        </div>
      </div>
      <div>
        <div className="flex justify-between text-sm"><span className="muted">Model confidence</span><span className="font-semibold">{percent(result.confidence)}</span></div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${result.confidence * 100}%` }} />
        </div>
      </div>
      <dl className="muted grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <dt>Fruit identification</dt><dd className="text-right">{percent(result.fruitConfidence)}</dd>
        <dt>Model</dt><dd className="truncate text-right" title={result.model?.name}>{result.model?.version}</dd>
        <dt>Analysed</dt><dd className="text-right">{dateTime(result.analysedAt)}</dd>
        <dt>Time taken</dt><dd className="text-right">{result.inferenceMs} ms</dd>
      </dl>
      <div>
        <p className="mb-1 text-sm font-semibold">General suggestions</p>
        <ul className="list-disc space-y-1 pl-5 text-sm">{result.suggestions.map((s) => <li key={s}>{s}</li>)}</ul>
        <p className="muted mt-2 text-xs">{result.disclaimer}</p>
      </div>
      {saved === false && <p className="muted text-xs">Same finding as the last saved scan; not stored again.</p>}
    </div>
  );
}
