import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiClientError, setCsrfTokenCache, type AuthUserDTO } from './api';

interface AuthContextValue {
  user: AuthUserDTO | null;
  loading: boolean;
  mfaState: AuthUserDTO['mfaState'] | null;
  refreshMe: () => Promise<AuthUserDTO | null>;
  login: (identifier: string, password: string) => Promise<AuthUserDTO>;
  register: (payload: {
    fullName: string;
    email?: string;
    phone?: string;
    password: string;
    preferredLocale?: 'ar' | 'en';
  }) => Promise<AuthUserDTO>;
  logout: () => Promise<void>;
  setupMfa: () => Promise<{ secretBase32: string; otpauthUri: string }>;
  enableMfa: (code: string) => Promise<{ recoveryCodes: string[] }>;
  verifyMfa: (code: string) => Promise<void>;
  recoverMfa: (recoveryCode: string) => Promise<{ remainingRecoveryCodesCount: number }>;
  stopImpersonation: () => Promise<void>;
  hasPermission: (perm: string) => boolean;
  hasAnyRole: (slugs: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUserDTO | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async (): Promise<AuthUserDTO | null> => {
    try {
      const res = await apiFetch<{ user: AuthUserDTO; csrfToken: string }>('/api/v1/auth/me');
      setCsrfTokenCache(res.csrfToken);
      setUser(res.user);
      return res.user;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setCsrfTokenCache(null);
        setUser(null);
        return null;
      }
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (identifier: string, password: string): Promise<AuthUserDTO> => {
    const res = await apiFetch<{
      user: AuthUserDTO;
      csrfToken: string;
      mfaState: AuthUserDTO['mfaState'];
    }>('/api/v1/auth/login', {
      method: 'POST',
      skipCsrf: true,
      body: { identifier, password },
    });
    setCsrfTokenCache(res.csrfToken);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(
    async (payload: {
      fullName: string;
      email?: string;
      phone?: string;
      password: string;
      preferredLocale?: 'ar' | 'en';
    }): Promise<AuthUserDTO> => {
      const res = await apiFetch<{
        user: AuthUserDTO;
        csrfToken: string;
      }>('/api/v1/auth/register', {
        method: 'POST',
        skipCsrf: true,
        body: payload,
      });
      setCsrfTokenCache(res.csrfToken);
      setUser(res.user);
      return res.user;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      setCsrfTokenCache(null);
      setUser(null);
    }
  }, []);

  const setupMfa = useCallback(async () => {
    return apiFetch<{ secretBase32: string; otpauthUri: string }>('/api/v1/auth/mfa/setup', {
      method: 'POST',
      body: {},
    });
  }, []);

  const enableMfa = useCallback(
    async (code: string) => {
      const res = await apiFetch<{
        enabled: boolean;
        mfaState: 'verified';
        recoveryCodes: string[];
      }>('/api/v1/auth/mfa/enable', {
        method: 'POST',
        body: { code },
      });
      await refreshMe();
      return { recoveryCodes: res.recoveryCodes };
    },
    [refreshMe]
  );

  const verifyMfa = useCallback(
    async (code: string) => {
      await apiFetch('/api/v1/auth/mfa/verify', {
        method: 'POST',
        body: { code },
      });
      await refreshMe();
    },
    [refreshMe]
  );

  const recoverMfa = useCallback(
    async (recoveryCode: string) => {
      const res = await apiFetch<{ remainingRecoveryCodesCount: number }>(
        '/api/v1/auth/mfa/recover',
        {
          method: 'POST',
          body: { recoveryCode },
        }
      );
      await refreshMe();
      return { remainingRecoveryCodesCount: res.remainingRecoveryCodesCount };
    },
    [refreshMe]
  );

  const stopImpersonation = useCallback(async () => {
    await apiFetch('/api/v1/super-admin/impersonation/stop', {
      method: 'POST',
      body: {},
    });
    await refreshMe();
  }, [refreshMe]);

  const hasPermission = useCallback(
    (perm: string) => Boolean(user?.permissions.includes(perm)),
    [user]
  );

  const hasAnyRole = useCallback(
    (slugs: string[]) => Boolean(user?.roles.some((r) => slugs.includes(r.slug))),
    [user]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      mfaState: user?.mfaState ?? null,
      refreshMe,
      login,
      register,
      logout,
      setupMfa,
      enableMfa,
      verifyMfa,
      recoverMfa,
      stopImpersonation,
      hasPermission,
      hasAnyRole,
    }),
    [
      user,
      loading,
      refreshMe,
      login,
      register,
      logout,
      setupMfa,
      enableMfa,
      verifyMfa,
      recoverMfa,
      stopImpersonation,
      hasPermission,
      hasAnyRole,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
