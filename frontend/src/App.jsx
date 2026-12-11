import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import { Loading } from './components/ui.jsx';
import { useAuth } from './context/AuthContext.jsx';
import { LiveProvider } from './context/LiveContext.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Monitoring from './pages/Monitoring.jsx';
import Detection from './pages/Detection.jsx';
import CameraPage from './pages/CameraPage.jsx';
import Irrigation from './pages/Irrigation.jsx';
import DetectionHistory from './pages/DetectionHistory.jsx';
import SensorHistory from './pages/SensorHistory.jsx';
import Alerts from './pages/Alerts.jsx';
import Hardware from './pages/Hardware.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import Profile from './pages/Profile.jsx';

const Analytics = lazy(() => import('./pages/Analytics.jsx'));

export default function App() {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  if (!user) return <Login />;
  return (
    <LiveProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="monitoring" element={<Monitoring />} />
          <Route path="detection" element={<Detection />} />
          <Route path="camera" element={<CameraPage />} />
          <Route path="irrigation" element={<Irrigation />} />
          <Route path="detections" element={<DetectionHistory />} />
          <Route path="sensor-history" element={<SensorHistory />} />
          <Route path="analytics" element={<Suspense fallback={<Loading />}><Analytics /></Suspense>} />
          <Route path="alerts" element={<Alerts />} />
          <Route path="hardware" element={<Hardware />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="profile" element={<Profile />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </LiveProvider>
  );
}
