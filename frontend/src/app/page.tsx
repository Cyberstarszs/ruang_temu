'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';

export default function RootPage() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    let target = '/login';
    if (isAuthenticated && user) {
      if (user.role === 'EMPLOYEE') {
        target = '/absensi';
      } else if (user.role === 'CASHIER') {
        target = '/pos';
      } else {
        const savedMode = localStorage.getItem('ruang_temu_view_mode');
        target = savedMode === 'POS' ? '/pos' : '/dashboard';
      }
    }

    const isBundledApk =
      typeof window !== 'undefined' &&
      window.location.hostname === 'appassets.androidplatform.net';

    if (isBundledApk) {
      window.location.replace(`${target}/`);
      return;
    }

    router.replace(target);

    const fallbackTimer = setTimeout(() => {
      if (typeof window !== 'undefined' && window.location.pathname === '/') {
        window.location.replace(target);
      }
    }, 1200);

    return () => clearTimeout(fallbackTimer);
  }, [user, isAuthenticated, isLoading, router]);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100dvh',
        background: '#f8f8f6',
        color: '#57695b',
        fontFamily: "'Plus Jakarta Sans', var(--font-jakarta), sans-serif",
      }}
    >
      <div style={{ textAlign: 'center' }}>
        <div
          className="rt-spinner"
          style={{
            width: '40px',
            height: '40px',
            border: '3px solid #dcdfd5',
            borderTopColor: '#57695b',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
            margin: '0 auto 16px',
          }}
        />
        <p style={{ fontSize: '13.5px', fontWeight: 600 }}>Memuat Ruang Temu...</p>
      </div>
    </div>
  );
}
