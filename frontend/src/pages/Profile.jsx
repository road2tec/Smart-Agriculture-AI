import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { dateTime } from '../lib/format.js';
import { Card, Field, PageHeader } from '../components/ui.jsx';

export default function Profile() {
  const { user, setUser, logout } = useAuth();
  const toast = useToast();
  const [profile, setProfile] = useState({ name: user.name, email: user.email });
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirm: '' });

  const saveProfile = async (event) => {
    event.preventDefault();
    try {
      setUser(await api.patch('/auth/me', profile));
      toast.success('Profile updated.');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const changePassword = async (event) => {
    event.preventDefault();
    if (passwords.newPassword !== passwords.confirm) return toast.error('The new passwords do not match.');
    try {
      await api.post('/auth/password', { currentPassword: passwords.currentPassword, newPassword: passwords.newPassword });
      setPasswords({ currentPassword: '', newPassword: '', confirm: '' });
      toast.success('Password changed.');
    } catch (e) {
      toast.error(e.message);
    }
    return undefined;
  };

  const password = (key, label, autoComplete) => (
    <Field label={label}>
      <input type="password" className="input" required minLength={key === 'currentPassword' ? 1 : 8} maxLength={72} autoComplete={autoComplete}
        value={passwords[key]} onChange={(e) => setPasswords({ ...passwords, [key]: e.target.value })} />
    </Field>
  );

  return (
    <>
      <PageHeader title="User profile" subtitle={`Account created ${dateTime(user.createdAt)}`}>
        <button className="btn-secondary" onClick={logout}><LogOut className="size-4" /> Sign out</button>
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Details">
          <form onSubmit={saveProfile} className="space-y-3">
            <Field label="Name"><input className="input" required minLength={2} value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></Field>
            <Field label="Email"><input type="email" className="input" required value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} /></Field>
            <button className="btn-primary">Save changes</button>
          </form>
        </Card>
        <Card title="Change password">
          <form onSubmit={changePassword} className="space-y-3">
            {password('currentPassword', 'Current password', 'current-password')}
            {password('newPassword', 'New password', 'new-password')}
            {password('confirm', 'Repeat new password', 'new-password')}
            <button className="btn-primary">Change password</button>
          </form>
        </Card>
      </div>
    </>
  );
}
