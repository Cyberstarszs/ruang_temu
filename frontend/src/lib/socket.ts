import { io, Socket } from 'socket.io-client';
import { resolveApiOrigin } from '@/lib/api';

let socket: Socket | null = null;
let connectedUrl: string | null = null;

/** Resolve Socket.IO endpoint: uses runtime Android/VPS server URL, NEXT_PUBLIC_SOCKET_URL, NEXT_PUBLIC_API_URL origin, local :5000 in HTTP dev, or same-origin HTTPS in production/tunnel. */
export function resolveSocketUrl(): string {
  const apiOrigin = resolveApiOrigin();
  if (apiOrigin) {
    return apiOrigin;
  }
  const configuredSocket = (process.env.NEXT_PUBLIC_SOCKET_URL || '').trim().replace(/\/+$/, '');
  if (configuredSocket) {
    return configuredSocket;
  }
  if (typeof window !== 'undefined') {
    const isLocalHttp =
      window.location.protocol === 'http:' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    return isLocalHttp ? `http://${window.location.hostname}:5000` : window.location.origin;
  }
  return 'http://localhost:5000';
}

export function getSocket(): Socket {
  const targetUrl = resolveSocketUrl();
  if (socket && connectedUrl !== targetUrl) {
    try {
      socket.disconnect();
    } catch {}
    socket = null;
  }
  if (!socket && typeof window !== 'undefined') {
    connectedUrl = targetUrl;
    socket = io(targetUrl, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2500,
    });

    socket.on('connect', () => {
      console.log('[Socket] Connected to RUANG TEMU server:', socket?.id);
    });

    socket.on('disconnect', (reason) => {
      console.log('[Socket] Disconnected:', reason);
    });
  }
  return socket as Socket;
}
