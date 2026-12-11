// A small schema-driven form used for settings groups.
import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { Field, Spinner } from './ui.jsx';

/**
 * fields: [{ key, label, type: 'number'|'text'|'password'|'checkbox', step, min, max, hint, nullable }]
 * toBody turns the edited values into the request body.
 */
export default function SettingsForm({ fields, values, path, toBody = (v) => v, onSaved, columns = 'sm:grid-cols-2', children }) {
  const toast = useToast();
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const snapshot = JSON.stringify(fields.map((f) => values?.[f.key] ?? ''));

  useEffect(() => {
    setDraft(Object.fromEntries(fields.map((f) => [f.key, values?.[f.key] ?? (f.type === 'checkbox' ? false : '')])));
  }, [snapshot]);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const parsed = {};
      for (const f of fields) {
        const value = draft[f.key];
        if (f.type === 'number') {
          if (value === '' && !f.nullable) continue;
          parsed[f.key] = value === '' ? null : Number(value);
        } else if (f.type === 'password') {
          if (value) parsed[f.key] = value;
        } else {
          parsed[f.key] = value;
        }
      }
      const result = await api.put(path, toBody(parsed));
      toast.success(result.sentToDevice ? 'Saved and sent to the ESP32.' : 'Saved.');
      await onSaved?.();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <div className={`grid gap-3 ${columns}`}>
        {fields.map((f) => (f.type === 'checkbox' ? (
          <label key={f.key} className="flex items-start gap-2 text-sm sm:col-span-full">
            <input type="checkbox" className="mt-0.5 size-4 accent-emerald-700" checked={Boolean(draft[f.key])} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.checked })} />
            <span><span className="font-medium">{f.label}</span>{f.hint && <span className="muted block text-xs">{f.hint}</span>}</span>
          </label>
        ) : (
          <Field key={f.key} label={f.label} hint={f.hint}>
            <input
              className="input" type={f.type ?? 'text'} step={f.step ?? 'any'} min={f.min} max={f.max} placeholder={f.placeholder}
              autoComplete={f.type === 'password' ? 'new-password' : 'off'}
              value={draft[f.key] ?? ''} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
            />
          </Field>
        )))}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={busy}>{busy ? <Spinner className="size-4" /> : <Save className="size-4" />} Save</button>
        {children}
      </div>
    </form>
  );
}

export const IRRIGATION_FIELDS = [
  { key: 'startBelow', label: 'Start below soil moisture (%)', type: 'number', min: 0, max: 100 },
  { key: 'stopAbove', label: 'Stop above soil moisture (%)', type: 'number', min: 0, max: 100 },
  { key: 'maxRuntimeSec', label: 'Pump maximum runtime (s)', type: 'number', min: 5, max: 1800 },
  { key: 'cooldownSec', label: 'Rest between automatic runs (s)', type: 'number', min: 10, max: 7200, hint: 'Lets water soak in before measuring again.' },
  { key: 'rainSensorEnabled', label: 'Use the water sensor as a rain sensor', type: 'checkbox', hint: 'Irrigation stops while it is wet. Turn off if the sensor is not mounted where rain reaches it.' },
];
