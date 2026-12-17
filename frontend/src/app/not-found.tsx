import Link from 'next/link';

export default function NotFoundPage() {
  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#f8f8f6',
        color: '#1c2826',
        padding: '24px',
        textAlign: 'center',
        fontFamily: "'Plus Jakarta Sans', var(--font-jakarta), sans-serif",
      }}
    >
      <div style={{ fontSize: '48px', fontWeight: 800, color: '#57695b', lineHeight: 1 }}>404</div>
      <h1 style={{ fontSize: '18px', fontWeight: 700, marginTop: '12px' }}>Halaman Tidak Ditemukan</h1>
      <p style={{ fontSize: '13px', color: '#6b7280', marginTop: '6px', maxWidth: '340px' }}>
        Alamat yang Anda buka tidak tersedia atau sudah dipindahkan.
      </p>
      <Link
        href="/"
        style={{
          marginTop: '18px',
          padding: '10px 18px',
          borderRadius: '8px',
          background: '#57695b',
          color: '#ffffff',
          fontSize: '13px',
          fontWeight: 600,
          textDecoration: 'none',
        }}
      >
        Kembali ke Beranda
      </Link>
    </div>
  );
}
