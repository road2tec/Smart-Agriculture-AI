const TOKEN = 'agri-token';

export const getToken = () => localStorage.getItem(TOKEN);
export const setToken = (value) => (value ? localStorage.setItem(TOKEN, value) : localStorage.removeItem(TOKEN));

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (handler) => { onUnauthorized = handler; };

async function request(path, { method = 'GET', body, blob } = {}) {
  const isForm = body instanceof FormData;
  const headers = {};
  if (getToken()) headers.Authorization = `Bearer ${getToken()}`;
  if (body && !isForm) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(`/api${path}`, { method, headers, body: isForm ? body : body && JSON.stringify(body) });
  } catch {
    throw new Error('Cannot reach the server. Is the backend running?');
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    if (response.status === 401 && getToken() && !path.startsWith('/auth/login')) onUnauthorized();
    const message = data?.error ?? (response.status >= 500 ? 'The backend is not responding. Is it running?' : `Request failed (${response.status}).`);
    throw Object.assign(new Error(message), { status: response.status });
  }
  return blob ? response.blob() : response.json();
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  delete: (path) => request(path, { method: 'DELETE' }),
  blob: (path) => request(path, { blob: true }),
};

export async function download(path, filename) {
  const url = URL.createObjectURL(await api.blob(path));
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function queryString(params) {
  const search = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));
  return search.size ? `?${search}` : '';
}
