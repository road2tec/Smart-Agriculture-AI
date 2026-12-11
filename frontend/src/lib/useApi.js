import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/** GET a path; refetches when the path or any dependency changes. */
export function useApi(path, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const ticket = useRef(0);
  const load = useCallback(async () => {
    const mine = ++ticket.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await api.get(path);
      if (mine === ticket.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (mine === ticket.current) setState({ data: null, error: error.message, loading: false });
    }
  }, [path]);
  useEffect(() => { load(); }, [load, ...deps]);
  return { ...state, reload: load };
}
