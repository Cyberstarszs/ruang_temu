import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { Server as HttpServer } from 'http';
import { pool } from '../config/database';
import { getJwtSecret } from '../middlewares/auth';

export interface ConnectedSocketAgent {
  socketId: string;
  agentName: string;
  station: string;
  connectedAt: string;
  lastSeenAt: string;
}

export interface AgentAckPayload {
  jobId: string;
  success: boolean;
  errorMessage?: string;
  isTest?: boolean;
  station?: 'BAR' | 'KITCHEN' | 'CASHIER';
}

let io: SocketIOServer | null = null;
const connectedSocketAgents = new Map<string, ConnectedSocketAgent>();
let ackHandler: ((payload: AgentAckPayload) => Promise<void> | void) | null = null;

/** Constant-time token comparison via SHA-256 digests; rejects empty values. */
export function safeTokenEqual(provided: string | undefined | null, expected: string | undefined | null): boolean {
  const a = (provided || '').trim();
  const b = (expected || '').trim();
  if (!a || !b) return false;
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function registerPrintAckHandler(handler: (payload: AgentAckPayload) => Promise<void> | void) {
  ackHandler = handler;
}

export function getConnectedSocketAgents(): ConnectedSocketAgent[] {
  return Array.from(connectedSocketAgents.values());
}

export function dispatchToSocketAgents(payload: Record<string, any>): boolean {
  if (!io || connectedSocketAgents.size === 0) return false;
  io.to('print_agents').emit('print:dispatch', payload);
  return true;
}

async function resolveExpectedAgentToken(): Promise<string> {
  try {
    const res = await pool.query(`SELECT print_agent_token FROM store_settings LIMIT 1`);
    const dbToken = res.rows[0]?.print_agent_token;
    if (typeof dbToken === 'string' && dbToken.trim()) {
      return dbToken.trim();
    }
  } catch {
    // Fallback to env below
  }
  return (process.env.PRINT_AGENT_TOKEN || '').trim();
}

export function initializeWebSocket(httpServer: HttpServer, frontendUrl: string): SocketIOServer {
  const configuredOrigins = (frontendUrl || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const defaultOrigins = [
    'http://localhost:3003',
    'http://127.0.0.1:3003',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'https://ruangtemu.cc',
    'https://www.ruangtemu.cc',
    'https://appassets.androidplatform.net',
    'http://appassets.androidplatform.net',
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
  ];
  const corsOrigin = Array.from(new Set([...defaultOrigins, ...configuredOrigins]));

  io = new SocketIOServer(httpServer, {
    cors: {
      origin: corsOrigin,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
      credentials: true,
    },
  });

  io.on('connection', async (socket) => {
    const authAgentToken = typeof socket.handshake.auth?.agentToken === 'string'
      ? socket.handshake.auth.agentToken
      : '';

    if (authAgentToken) {
      const expectedToken = await resolveExpectedAgentToken();
      if (!safeTokenEqual(authAgentToken, expectedToken)) {
        socket.emit('print:auth_error', { message: 'Token Print Agent tidak valid.' });
        socket.disconnect(true);
        return;
      }

      const agentName = String(socket.handshake.auth?.agentName || 'Cafe Print Bridge').slice(0, 60);
      const rawStation = String(socket.handshake.auth?.station || 'ALL').toUpperCase();
      const station = rawStation === 'BAR' || rawStation === 'KITCHEN' ? rawStation : 'ALL';
      const nowIso = new Date().toISOString();

      socket.join('print_agents');
      connectedSocketAgents.set(socket.id, {
        socketId: socket.id,
        agentName,
        station,
        connectedAt: nowIso,
        lastSeenAt: nowIso,
      });
      io?.emit('printer:agent_status', { online: true, agentCount: connectedSocketAgents.size });

      socket.on('print:heartbeat', () => {
        const entry = connectedSocketAgents.get(socket.id);
        if (entry) {
          entry.lastSeenAt = new Date().toISOString();
        }
      });

      socket.on('print:ack', async (payload: AgentAckPayload) => {
        if (!payload || typeof payload.jobId !== 'string') return;
        const entry = connectedSocketAgents.get(socket.id);
        if (entry) {
          entry.lastSeenAt = new Date().toISOString();
        }
        if (ackHandler) {
          await Promise.resolve(ackHandler(payload)).catch((err) => {
            console.error('[WebSocket Print ACK Error]', err?.message || err);
          });
        }
      });

      socket.on('disconnect', () => {
        connectedSocketAgents.delete(socket.id);
        io?.emit('printer:agent_status', {
          online: connectedSocketAgents.size > 0,
          agentCount: connectedSocketAgents.size,
        });
      });
      return;
    }

    const authToken = typeof socket.handshake.auth?.token === 'string'
      ? socket.handshake.auth.token
      : '';

    if (!authToken) {
      socket.disconnect(true);
      return;
    }

    try {
      const decoded = jwt.verify(authToken, getJwtSecret(), { algorithms: ['HS256'] }) as any;
      if (!decoded?.id || !['OWNER', 'CASHIER'].includes(decoded.role)) {
        socket.disconnect(true);
        return;
      }
    } catch {
      socket.disconnect(true);
      return;
    }

    socket.on('join_room', (room: string) => {
      if (typeof room !== 'string' || room === 'print_agents') return;
      socket.join(room);
    });

    socket.on('disconnect', () => {
      // Standard client disconnect
    });
  });

  return io;
}

export function getIO(): SocketIOServer {
  if (!io) {
    throw new Error('Socket.IO has not been initialized yet.');
  }
  return io;
}

export function emitToClients(event: string, data: any, room?: string) {
  if (!io) return;
  if (room) {
    io.to(room).emit(event, data);
  } else {
    io.emit(event, data);
  }
}
