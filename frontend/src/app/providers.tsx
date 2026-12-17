'use client';

import React, { useEffect } from 'react';
import { AuthProvider } from '@/context/AuthContext';
import { SocketProvider } from '@/context/SocketContext';
import { OfflineSyncProvider } from '@/context/OfflineSyncContext';
import { ShiftProvider } from '@/context/ShiftContext';
import { CartProvider } from '@/context/CartContext';

export function AppProviders({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    // Di Android APK (WebViewAssetLoader https://appassets.androidplatform.net),
    // seluruh aset UI sudah tersimpan lokal di APK dan ServiceWorker justru memblokir AssetLoader.
    if (window.location.hostname === 'appassets.androidplatform.net') {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      return;
    }

    if (process.env.NODE_ENV === 'production') {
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
