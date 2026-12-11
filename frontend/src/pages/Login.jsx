import { useEffect, useState } from 'react';
import { CloudSun, Droplet, ScanSearch, Sprout } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import { ErrorBox, Field, Loading, Spinner } from '../components/ui.jsx';

export default function Login() {
  const { login, register } = useAuth();
  const [needsSetup, setNeedsSetup] = useState(null);
  const [serverError, setServerError] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '' });

  const check = () => {
    setServerError(null);
    api.get('/auth/status').then((s) => setNeedsSetup(s.needsSetup)).catch((e) => setServerError(e.message));
  };
  useEffect(check, []);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (needsSetup) await register(form);
      else await login({ email: form.email, password: form.password });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }), className: 'input', required: true });

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-emerald-700 via-emerald-900 to-[#04180f] p-12 text-white lg:flex">
        <div className="flex items-center gap-3 text-xl font-bold"><Sprout className="size-8" /> AgriSense</div>
        <div>
          <h2 className="max-w-md text-4xl leading-tight font-bold">Smarter fields, healthier fruit.</h2>
          <ul className="mt-8 space-y-4 text-emerald-50/90">
            <li className="flex items-center gap-3"><CloudSun className="size-5" /> Live soil, climate and light monitoring</li>
            <li className="flex items-center gap-3"><Droplet className="size-5" /> Automatic irrigation with safety limits</li>
            <li className="flex items-center gap-3"><ScanSearch className="size-5" /> AI health checks for apple and banana</li>
          </ul>
        </div>
        <p className="text-sm text-emerald-200/70">IoT-enabled precision agriculture · runs on your computer</p>
        <div className="absolute -right-24 -bottom-24 size-96 rounded-full bg-lime-300/10 blur-2xl" />
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="animate-rise w-full max-w-sm">
          <div className="mb-6 flex items-center gap-2 text-xl font-bold text-emerald-700 lg:hidden"><Sprout /> AgriSense</div>
          {serverError ? <ErrorBox message={serverError} onRetry={check} /> : needsSetup === null ? <Loading /> : (
            <form onSubmit={submit} className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold">{needsSetup ? 'Create your account' : 'Welcome back'}</h1>
                <p className="muted mt-1 text-sm">{needsSetup ? 'This is the first start. The account you create owns this system.' : 'Sign in to your dashboard.'}</p>
              </div>
              {error && <ErrorBox message={error} />}
              {needsSetup && <Field label="Name"><input {...bind('name')} minLength={2} autoComplete="name" /></Field>}
              <Field label="Email"><input {...bind('email')} type="email" autoComplete="username" /></Field>
              <Field label="Password" hint={needsSetup ? 'At least 8 characters.' : undefined}>
                <input {...bind('password')} type="password" minLength={needsSetup ? 8 : 1} maxLength={72} autoComplete={needsSetup ? 'new-password' : 'current-password'} />
              </Field>
              <button className="btn-primary w-full py-2.5" disabled={busy}>{busy && <Spinner className="size-4" />}{needsSetup ? 'Create account' : 'Sign in'}</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
