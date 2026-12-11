import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from '../lib/api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(!getToken());

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (getToken()) api.get('/auth/me').then(setUser).catch(() => {}).finally(() => setReady(true));
  }, [logout]);

  const authenticate = async (path, body) => {
    const result = await api.post(path, body);
    setToken(result.token);
    setUser(result.user);
  };

  return (
    <AuthContext.Provider value={{
      user, ready, setUser, logout,
      login: (body) => authenticate('/auth/login', body),
      register: (body) => authenticate('/auth/register', body),
    }}
    >
      {children}
    </AuthContext.Provider>
  );
}
