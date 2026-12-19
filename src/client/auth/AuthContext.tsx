import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Account } from '../../shared/domain';
import { ApiClientError, authApi, setUnauthorizedHandler } from '../api';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthContextValue {
  status: AuthStatus;
  account: Account | null;
  sessionMessage: string | null;
  login(username: string, password: string): Promise<void>;
  logout(): Promise<void>;
  changePassword(oldPassword: string, newPassword: string): Promise<void>;
  clearSessionMessage(): void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function messageForAuthError(error: ApiClientError): string {
  if (error.code === 'SESSION_EXPIRED') {
    return '登录已过期，请重新登录';
  }
  if (error.code === 'UNAUTHENTICATED') {
    return '请先登录';
  }
  return error.message;
}

export interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [account, setAccount] = useState<Account | null>(null);
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);

  useEffect(() => {
    setUnauthorizedHandler((error) => {
      setAccount(null);
      setStatus('unauthenticated');
      setSessionMessage(messageForAuthError(error));
    });
    return () => {
      setUnauthorizedHandler(undefined);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    authApi
      .me()
      .then((data) => {
        if (cancelled) {
          return;
        }
        setAccount(data.account);
        setStatus('authenticated');
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        setAccount(null);
        setStatus('unauthenticated');
        if (error instanceof ApiClientError) {
          setSessionMessage(error.code === 'UNAUTHENTICATED' ? null : messageForAuthError(error));
        } else {
          setSessionMessage('登录状态校验失败，请重新登录');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const data = await authApi.login(username, password);
    setAccount(data.account);
    setStatus('authenticated');
    setSessionMessage(null);
  }, []);

  const logout = useCallback(async () => {
    await authApi.logout();
    setAccount(null);
    setStatus('unauthenticated');
    setSessionMessage(null);
  }, []);

  const changePassword = useCallback(async (oldPassword: string, newPassword: string) => {
    await authApi.changePassword(oldPassword, newPassword);
  }, []);

  const clearSessionMessage = useCallback(() => {
    setSessionMessage(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      account,
      sessionMessage,
      login,
      logout,
      changePassword,
      clearSessionMessage,
    }),
    [status, account, sessionMessage, login, logout, changePassword, clearSessionMessage],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth 必须在 AuthProvider 内使用');
  }
  return context;
}
