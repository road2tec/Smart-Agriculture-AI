import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Activity, Bell, Camera, ChartColumn, Cpu, Database, Droplet, History, LayoutDashboard,
  LogOut, Menu, Moon, ScanSearch, Settings, Sprout, Sun, UserRound, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useLive } from '../context/LiveContext.jsx';
import { Badge, Dot } from './ui.jsx';

const NAV = [
  ['Overview', [['/', 'Dashboard', LayoutDashboard], ['/monitoring', 'Live sensors', Activity], ['/irrigation', 'Irrigation', Droplet]]],
  ['Fruit health', [['/detection', 'Health detection', ScanSearch], ['/camera', 'ESP32-CAM', Camera], ['/detections', 'Detection history', History]]],
  ['Insights', [['/sensor-history', 'Sensor history', Database], ['/analytics', 'Analytics', ChartColumn], ['/alerts', 'Alerts', Bell]]],
  ['System', [['/hardware', 'Hardware', Cpu], ['/settings', 'Settings', Settings], ['/profile', 'Profile', UserRound]]],
];

export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const toggle = () => {
    const next = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('theme', next ? 'dark' : 'light');
    setDark(next);
  };
  return { dark, toggle };
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { logout, user } = useAuth();
  const { mode, controller, camera, unread, serverConnected } = useLive();
  const theme = useTheme();
  useEffect(() => setOpen(false), [pathname]);

  const sidebar = (
    <aside className="flex h-full w-64 flex-col bg-gradient-to-b from-emerald-900 to-[#06251a] text-emerald-50">
      <div className="flex items-center gap-3 px-5 py-5">
        <span className="grid size-10 place-items-center rounded-xl bg-white/15"><Sprout className="size-6" /></span>
        <div className="flex-1">
          <p className="text-lg leading-tight font-bold">AgriSense</p>
          <p className="text-xs text-emerald-200/80">Precision agriculture</p>
        </div>
        <button className="cursor-pointer lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X /></button>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {NAV.map(([group, items]) => (
          <div key={group} className="mt-3">
            <p className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-emerald-300/70 uppercase">{group}</p>
            {items.map(([to, label, Icon]) => (
              <NavLink key={to} to={to} end className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${isActive ? 'bg-white text-emerald-900 shadow' : 'text-emerald-50/85 hover:bg-white/10'}`}>
                <Icon className="size-[18px]" />
                {label}
                {to === '/alerts' && unread > 0 && <span className="ml-auto rounded-full bg-amber-400 px-2 text-xs font-bold text-amber-950">{unread > 99 ? '99+' : unread}</span>}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <button onClick={logout} className="flex cursor-pointer items-center gap-3 border-t border-white/10 px-6 py-4 text-sm text-emerald-100/80 hover:text-white">
        <LogOut className="size-4" /> Sign out
      </button>
    </aside>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <div className="fixed inset-y-0 left-0 z-30 hidden lg:block">{sidebar}</div>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <div className="relative h-full w-64">{sidebar}</div>
        </div>
      )}
      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-emerald-900/10 bg-white/85 px-4 py-3 backdrop-blur sm:gap-4 sm:px-6 dark:border-white/8 dark:bg-[#0a110d]/85">
        <button className="cursor-pointer lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu /></button>
        <Link to="/settings" title="Change operating mode">
          {mode === 'real' ? <Badge tone="green">● REAL HARDWARE</Badge> : mode ? <Badge tone="blue">● SIMULATION MODE</Badge> : <Badge>Connecting…</Badge>}
        </Link>
        <div className="muted ml-auto hidden items-center gap-4 text-xs md:flex">
          <span className="flex items-center gap-1.5"><Dot on={controller.online} /> ESP32 {controller.online ? 'online' : 'offline'}</span>
          <span className="flex items-center gap-1.5"><Dot on={camera.online} /> Camera {camera.online ? 'online' : 'offline'}</span>
        </div>
        <button onClick={theme.toggle} className="muted ml-auto cursor-pointer rounded-lg p-2 hover:bg-slate-100 md:ml-0 dark:hover:bg-white/10" aria-label="Toggle dark mode">
          {theme.dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
        </button>
        <Link to="/alerts" className="muted relative rounded-lg p-2" aria-label={`${unread} unread alerts`}>
          <Bell className="size-5" />
          {unread > 0 && <span className="absolute top-1 right-1 size-2.5 rounded-full bg-amber-500" />}
        </Link>
        <Link to="/profile" className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-700 text-sm font-bold text-white" title={user.name}>
          {user.name.charAt(0).toUpperCase()}
        </Link>
      </header>
      {!serverConnected && mode && <div className="bg-red-600 px-4 py-1.5 text-center text-sm text-white">Connection to the server lost. Reconnecting…</div>}
      <main className="mx-auto max-w-[1500px] p-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  );
}
