'use client';

import React, { useEffect } from 'react';
import { AuthProvider } from '@/context/AuthContext';
import { SocketProvider } from '@/context/SocketContext';
import { OfflineSyncProvider } from '@/context/OfflineSyncContext';
import { ShiftProvider } from '@/context/ShiftContext';
import { CartProvider } from '@/context/CartContext';

export function AppProviders({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (
      process.env.NODE_ENV === 'production' &&
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator
    ) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        // Silent fallback if browser restricts service worker registration
      });
    }
  }, []);

  return (
    <AuthProvider>
      <SocketProvider>
        <OfflineSyncProvider>
          <ShiftProvider>
            <CartProvider>
              {children}
            </CartProvider>
          </ShiftProvider>
        </OfflineSyncProvider>
      </SocketProvider>
    </AuthProvider>
  );
}
