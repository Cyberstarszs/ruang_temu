'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { isAndroidApkRuntime, getRuntimeServerUrl } from '@/lib/api';
import { NO_SAVE_PASSWORD_ATTRS } from '@/lib/noPasswordPopup';
import { Eye, EyeOff } from 'lucide-react';

export function LoginForm() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isApk, setIsApk] = useState(false);
  const [serverOrigin, setServerOrigin] = useState('');

  useEffect(() => {
    setIsApk(isAndroidApkRuntime());
    setServerOrigin(getRuntimeServerUrl());
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setErrorMessage('Username dan kata sandi wajib diisi.');
      return;
    }

    try {
      setProcessing(true);
      const res = await login(cleanUsername, password);
      if (!res.success) {
        setErrorMessage(res.message || 'Username atau kata sandi salah.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Gagal masuk ke sistem.');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <main className="staff-login">
      {/* Brand Panel Kiri: Default Ruang Temu Green (#57695b) */}
      <section className="staff-login-brand">
        <div>
          <img
            src="/brand/ruang-temu-navbar.png"
            alt="RUANG TEMU"
          />
        </div>
      </section>

      {/* Form Kanan: Rapi, Sederhana, Tanpa Elemen Berlebih */}
      <section className="staff-login-form">
        <form onSubmit={handleSubmit} autoComplete="off" noValidate>
          <header>
            <h1>Masuk</h1>
            <i />
          </header>

          {errorMessage && (
            <div className="staff-login-error" role="alert">
              <span>{errorMessage}</span>
            </div>
          )}

          <label>
            <span>Username</span>
            <input
              {...NO_SAVE_PASSWORD_ATTRS}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              required
              autoFocus
              disabled={processing}
            />
          </label>

          <label>
            <span>Kata Sandi</span>
            <div className="staff-password-field">
              <input
                {...NO_SAVE_PASSWORD_ATTRS}
                className={showPassword ? undefined : 'masked-secret-input'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                required
                disabled={processing}
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={processing}
            className="staff-login-submit"
          >
            {processing ? (
              <>
                <i />
                <span>Memproses...</span>
              </>
            ) : (
              <span>Masuk</span>
            )}
          </button>

          <div style={{ marginTop: '14px', textAlign: 'center' }}>
            <Link
              href="/absensi/login"
              style={{
                fontSize: '12px',
                color: '#57695b',
                textDecoration: 'none',
                fontWeight: 600,
              }}
            >
              Masuk Halaman Absensi Karyawan →
            </Link>
          </div>

          {isApk && (
            <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px dashed #e2e8e4', textAlign: 'center' }}>
              <button
                type="button"
                onClick={() => (window as any).AndroidGateway?.openSettings?.()}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#475569',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                Pengaturan Server VPS & Izin Notifikasi Bank ({serverOrigin || 'Belum diatur'})
              </button>
            </div>
          )}
        </form>
      </section>
    </main>
  );
}
