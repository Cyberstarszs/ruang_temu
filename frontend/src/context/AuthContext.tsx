'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { User } from '@/types';
import { api } from '@/lib/api';
import {
  isNetworkOrServerDownError,
  saveOfflineAuthVerifier,
  verifyOfflineAuthCredentials,
} from '@/lib/offlineQueue';

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isOfflineSession: boolean;
  login: (username: string, password: string) => Promise<{ success: boolean; message?: string; offline?: boolean }>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isOfflineSession, setIsOfflineSession] = useState(false);

  useEffect(() => {
    try {
      const savedToken = localStorage.getItem('ruang_temu_token');
      const savedUser = localStorage.getItem('ruang_temu_user');
      if (savedToken && savedUser) {
        setToken(savedToken);
        setUser(JSON.parse(savedUser));
        setIsOfflineSession(localStorage.getItem('ruang_temu_offline_session') === 'true');
      }
    } catch (e) {
      console.error('Error loading stored auth:', e);
    } finally {
      setIsLoading(false);
    }

    const handleAuthRevoked = () => {
      setUser(null);
      setToken(null);
      setIsOfflineSession(false);
      localStorage.removeItem('ruang_temu_token');
      localStorage.removeItem('ruang_temu_user');
      localStorage.removeItem('ruang_temu_offline_session');
    };

    const handleServerOnline = (e: Event) => {
      const online = (e as CustomEvent)?.detail?.online;
      if (online === true) {
        setIsOfflineSession(false);
        localStorage.removeItem('ruang_temu_offline_session');
      }
    };

    window.addEventListener('ruang-temu:auth-revoked', handleAuthRevoked);
    window.addEventListener('ruang-temu:server-status', handleServerOnline);
    return () => {
      window.removeEventListener('ruang-temu:auth-revoked', handleAuthRevoked);
      window.removeEventListener('ruang-temu:server-status', handleServerOnline);
    };
  }, []);

  const login = async (username: string, password: string) => {
    try {
      const res = await api.auth.login(username, password);
      if (res.success && res.data) {
        setToken(res.data.token);
        setUser(res.data.user);
        setIsOfflineSession(false);
        localStorage.setItem('ruang_temu_token', res.data.token);
        localStorage.setItem('ruang_temu_user', JSON.stringify(res.data.user));
        localStorage.removeItem('ruang_temu_offline_session');
        void saveOfflineAuthVerifier({
          username,
          password,
          user: res.data.user,
          token: res.data.token,
        });
        return { success: true };
      }
      return { success: false, message: res.message || 'Login gagal.' };
    } catch (err: any) {
      if (isNetworkOrServerDownError(err)) {
        const offlineMatch = await verifyOfflineAuthCredentials(username, password);
        if (offlineMatch.valid) {
          setToken(offlineMatch.token);
          setUser(offlineMatch.user);
          setIsOfflineSession(true);
          localStorage.setItem('ruang_temu_token', offlineMatch.token);
          localStorage.setItem('ruang_temu_user', JSON.stringify(offlineMatch.user));
          localStorage.setItem('ruang_temu_offline_session', 'true');
          return {
            success: true,
            offline: true,
            message: 'Masuk dalam Mode Offline menggunakan sesi perangkat tersimpan.',
          };
        }
        return {
          success: false,
          message:
            'Server VPS sedang offline & akun ini belum memiliki sesi offline tersimpan (atau kata sandi tidak cocok). Pastikan sudah pernah login online di perangkat ini.',
        };
      }
      return { success: false, message: err.message || 'Gagal terhubung ke server.' };
    }
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    setIsOfflineSession(false);
    localStorage.removeItem('ruang_temu_token');
    localStorage.removeItem('ruang_temu_user');
    localStorage.removeItem('ruang_temu_offline_session');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!token && !!user,
        isLoading,
        isOfflineSession,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
