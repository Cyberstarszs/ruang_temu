import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { errorHandler } from './middlewares/errorHandler';
import { generalLimiter } from './middlewares/rateLimiter';

import authRoutes from './modules/auth/authRoutes';
import shiftRoutes from './modules/shifts/shiftRoutes';
import tableRoutes from './modules/tables/tableRoutes';
import productRoutes from './modules/products/productRoutes';
import orderRoutes from './modules/orders/orderRoutes';
import inventoryRoutes from './modules/inventory/inventoryRoutes';
import reportRoutes from './modules/reports/reportRoutes';
import promoRoutes from './modules/promos/promoRoutes';
import customerRoutes from './modules/customers/customerRoutes';
import reservationRoutes from './modules/reservations/reservationRoutes';
import printRoutes from './modules/printing/printRoutes';
import auditRoutes from './modules/audit/auditRoutes';
import purchasingRoutes from './modules/purchasing/purchasingRoutes';
import cashHouseRoutes from './modules/cashHouse/cashHouseRoutes';
import attendanceRoutes from './modules/attendance/attendanceRoutes';
import settingsRoutes from './modules/settings/settingsRoutes';
import notificationRoutes from './modules/notifications/notificationRoutes';
import qrisRoutes from './modules/qris/qrisRoutes';
import heldOrderRoutes from './modules/heldOrders/heldOrderRoutes';
import referralRoutes from './modules/referrals/referralRoutes';
import liveMusicRoutes from './modules/liveMusic/liveMusicRoutes';
import whatsappRoutes from './modules/whatsapp/whatsappRoutes';
import payrollRoutes from './modules/payroll/payrollRoutes';

export function createApp(): Application {
  const app = express();

  // Security & Hardening
  app.set('trust proxy', 1); // Respect X-Forwarded-For behind Cloudflare Tunnel / reverse proxy
  app.disable('x-powered-by');
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));

  // Safe CORS with allowed origins (supports comma-separated FRONTEND_URL)
  const envOrigins = (process.env.FRONTEND_URL || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const allowedOrigins = [
    'http://localhost:3003',
    'http://127.0.0.1:3003',
    'https://ruangtemu.cc',
    'https://www.ruangtemu.cc',
    'https://appassets.androidplatform.net',
    'http://appassets.androidplatform.net',
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    ...envOrigins,
  ];

  app.use(cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Origin tidak diizinkan oleh kebijakan keamanan CORS.'));
      }
    },
    credentials: true,
  }));

  // DoS Protection
  app.use(generalLimiter);

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Static files for uploads (products, receipts, faces, attendances)
  const uploadsDir = path.resolve(__dirname, '..', 'uploads');
  for (const sub of ['products', 'faces', 'attendances']) {
    const dir = path.join(uploadsDir, sub);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  // Product filenames are unique on upload, so long-lived immutable caching is safe.
  app.use(
    '/uploads/products',
    express.static(path.join(uploadsDir, 'products'), { maxAge: '30d', immutable: true })
  );
  app.use('/uploads', express.static(uploadsDir));

  // Health Check
  app.get('/health', (req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'RUANG TEMU Backend API',
      timestamp: new Date().toISOString(),
    });
  });

  // API v1 Routes
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/shifts', shiftRoutes);
  app.use('/api/v1/tables', tableRoutes);
  app.use('/api/v1/products', productRoutes);
  app.use('/api/v1/orders', orderRoutes);
  app.use('/api/v1/inventory', inventoryRoutes);
  app.use('/api/v1/reports', reportRoutes);
  app.use('/api/v1/promos', promoRoutes);
  app.use('/api/v1/customers', customerRoutes);
  app.use('/api/v1/reservations', reservationRoutes);
  app.use('/api/v1/print', printRoutes);
  app.use('/api/v1/audit-logs', auditRoutes);
  app.use('/api/v1/purchasing', purchasingRoutes);
  app.use('/api/v1/cash-house', cashHouseRoutes);
  app.use('/api/v1/attendance', attendanceRoutes);
  app.use('/api/v1/settings', settingsRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/qris', qrisRoutes);
  app.use('/api/v1/held-orders', heldOrderRoutes);
  app.use('/api/v1/referrals', referralRoutes);
  app.use('/api/v1/live-music', liveMusicRoutes);
  app.use('/api/v1/whatsapp', whatsappRoutes);
  app.use('/api/v1/payroll', payrollRoutes);

  // Global Error Handler
  app.use(errorHandler);

  return app;
}
