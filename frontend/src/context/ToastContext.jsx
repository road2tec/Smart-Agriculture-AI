import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-react';

const ToastContext = createContext(null);
export const useToast = () => useContext(ToastContext);

const STYLE = {
  success: [CircleCheck, 'text-emerald-600'],
  error: [CircleX, 'text-red-500'],
  warning: [TriangleAlert, 'text-amber-500'],
  info: [Info, 'text-sky-500'],
};

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const dismiss = useCallback((id) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const show = useCallback((type, message) => {
    const id = crypto.randomUUID();
    setItems((list) => [...list.slice(-3), { id, type, message }]);
    setTimeout(() => dismiss(id), 5000);
  }, [dismiss]);
  const toast = useMemo(() => ({
    success: (m) => show('success', m),
    error: (m) => show('error', m),
    warning: (m) => show('warning', m),
    info: (m) => show('info', m),
  }), [show]);
  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(92vw,22rem)] flex-col gap-2" aria-live="polite">
        {items.map(({ id, type, message }) => {
          const [Icon, color] = STYLE[type];
          return (
            <div key={id} role="status" className="card animate-rise pointer-events-auto flex items-start gap-3 p-3 text-sm shadow-lg">
              <Icon className={`mt-0.5 size-5 shrink-0 ${color}`} />
              <p className="flex-1">{message}</p>
              <button onClick={() => dismiss(id)} aria-label="Dismiss" className="muted cursor-pointer"><X className="size-4" /></button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
