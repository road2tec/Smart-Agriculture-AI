import { LoaderCircle, TriangleAlert } from 'lucide-react';

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="muted mt-1 text-sm">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Card({ title, action, className = '', children }) {
  return (
    <section className={`card animate-rise min-w-0 p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const TONES = {
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  red: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300',
  amber: 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300',
  blue: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  gray: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300',
};

export const Badge = ({ tone = 'gray', children }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${TONES[tone]}`}>{children}</span>
);

export const Dot = ({ on }) => <span className={`inline-block size-2.5 rounded-full ${on ? 'bg-emerald-500' : 'bg-slate-400'}`} aria-hidden />;

export const Spinner = ({ className = 'size-5' }) => <LoaderCircle className={`animate-spin ${className}`} aria-label="Loading" />;

export const Loading = () => <div className="muted flex justify-center py-12"><Spinner className="size-7" /></div>;

export const ErrorBox = ({ message, onRetry }) => (
  <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
    <TriangleAlert className="size-5 shrink-0" />
    <span className="flex-1">{message}</span>
    {onRetry && <button className="btn-secondary" onClick={onRetry}>Retry</button>}
  </div>
);

export const Empty = ({ icon: Icon, children }) => (
  <div className="muted flex flex-col items-center gap-2 py-10 text-center text-sm">
    {Icon && <Icon className="size-8 opacity-60" />}
    <div>{children}</div>
  </div>
);

export const Field = ({ label, hint, children }) => (
  <label className="block text-sm">
    <span className="mb-1 block font-medium">{label}</span>
    {children}
    {hint && <span className="muted mt-1 block text-xs">{hint}</span>}
  </label>
);

export function Segmented({ value, onChange, options, disabled, label }) {
  return (
    <div className="inline-flex flex-wrap rounded-xl bg-slate-200/70 p-1 dark:bg-white/8" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          disabled={disabled}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-semibold transition disabled:opacity-50 ${value === key ? 'bg-white text-emerald-800 shadow-sm dark:bg-emerald-600 dark:text-white' : 'muted'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Pagination({ page, pages, total, onChange }) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
      <span className="muted">{total} record{total === 1 ? '' : 's'}</span>
      <div className="flex items-center gap-2">
        <button className="btn-secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
        <span>{page} / {pages}</span>
        <button className="btn-secondary" disabled={page >= pages} onClick={() => onChange(page + 1)}>Next</button>
      </div>
    </div>
  );
}
