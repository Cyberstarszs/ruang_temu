import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(__filename);
const isStaticExport = process.env.NEXT_STATIC_EXPORT === '1';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  turbopack: {
    root: dirname,
  },
  ...(isStaticExport
    ? {
        output: 'export',
        trailingSlash: true,
      }
    : {}),
  images: {
    ...(isStaticExport ? { unoptimized: true } : {}),
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
  ...(!isStaticExport
    ? {
        async rewrites() {
          const backendUrl = (process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
          return [
            {
              source: '/api/v1/:path*',
              destination: `${backendUrl}/api/v1/:path*`,
            },
            {
              source: '/uploads/:path*',
              destination: `${backendUrl}/uploads/:path*`,
            },
            {
              source: '/socket.io/:path*',
              destination: `${backendUrl}/socket.io/:path*`,
            },
            {
              source: '/health',
              destination: `${backendUrl}/health`,
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;
