import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { erpApi, setCustomerCsrf } from '@/lib/api/client';

/**
 * Customer session: verified by SMS OTP on the server; the session lives in an HttpOnly cookie
 * (never in localStorage). Only the CSRF token for mutations is held in memory.
 */
interface AuthState {
  isAuthenticated: boolean;
  ready: boolean;
  name: string | null;
  phone: string | null;
  requestOtp: (phone: string) => Promise<{ challengeId: string; sentTo: string; devCode?: string }>;
  verifyOtp: (challengeId: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  /** legacy compatibility */
  token: string | null;
}

const AuthContext = createContext<AuthState | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<{ ready: boolean; name: string | null; phone: string | null }>({ ready: false, name: null, phone: null });

  const refresh = useCallback(async () => {
    try {
      const me = await erpApi.customerMe();
      setCustomerCsrf(me.csrf);
      setState({ ready: true, name: me.profile.fullName, phone: me.profile.phone });
    } catch {
      setCustomerCsrf('');
      setState({ ready: true, name: null, phone: null });
    }
  }, []);

  useEffect(() => {
    // Only check the session where it matters (keeps public pages free of extra requests).
    const p = window.location.pathname;
    if (p.startsWith('/account') || p.startsWith('/loyalty') || p.startsWith('/booking')) void refresh();
    else setState((s) => ({ ...s, ready: true }));
  }, [refresh]);

  const value: AuthState = {
    isAuthenticated: Boolean(state.phone),
    ready: state.ready,
    name: state.name,
    phone: state.phone,
    token: state.phone ? 'session' : null,
    requestOtp: (phone) => erpApi.requestOtp(phone),
    verifyOtp: async (challengeId, code) => {
      const r = await erpApi.verifyOtp(challengeId, code);
      setCustomerCsrf(r.csrf);
      await refresh();
    },
    logout: async () => {
      await erpApi.customerLogout();
      setCustomerCsrf('');
      setState({ ready: true, name: null, phone: null });
    },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
