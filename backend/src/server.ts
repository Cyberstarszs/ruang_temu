import http from 'http';
import dotenv from 'dotenv';
import { createApp } from './app';
import { initializeWebSocket, emitToClients } from './services/websocketService';
import { testConnection, pool } from './config/database';
import { ensureCategorySchema } from './database/ensureCategorySchema';
import { ensureVariantSchema } from './database/ensureVariantSchema';
import { ensureAttendanceSchema } from './database/ensureAttendanceSchema';
import { ensureStockAccessSchema } from './database/ensureStockAccessSchema';
import { ensureIngredientStationSchema } from './database/ensureIngredientStationSchema';
import { ensurePrinterSchema } from './database/ensurePrinterSchema';
import { ensureQrisSchema } from './database/ensureQrisSchema';
import { ensureOfflineSyncSchema } from './database/ensureOfflineSyncSchema';
import { ensureShiftSchema } from './database/ensureShiftSchema';
import { ensureHeldOrderSchema } from './database/ensureHeldOrderSchema';
import { ensureReferralSchema } from './database/ensureReferralSchema';
import { ensureLiveMusicSchema } from './database/ensureLiveMusicSchema';
import { initializePrintListener } from './modules/printing/printListener';
import { initializeOrderSocketListener } from './modules/orders/orderSocketListener';
import { ensureWhatsappSchema } from './database/ensureWhatsappSchema';
import { ensureDepositSchema } from './database/ensureDepositSchema';
import { ensureCashHouseSchema } from './database/ensureCashHouseSchema';
import { ensurePurchasingSchema } from './database/ensurePurchasingSchema';
import { ensurePayrollSchema } from './database/ensurePayrollSchema';
import { ensureExpenseApprovalSchema } from './database/ensureExpenseApprovalSchema';
import { resumeWaAccounts, stopWaService } from './modules/whatsapp/whatsappService';

dotenv.config();

const PORT = parseInt(process.env.PORT || '5000', 10);
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3003';

async function bootstrap() {
  const app = createApp();
  const server = http.createServer(app);
  // Keep sockets alive longer than upstream proxy pools (avoids ECONNRESET on keep-alive reuse)
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  // Initialize Real-time WebSocket Service
  initializeWebSocket(server, FRONTEND_URL);

  // Initialize In-Process Domain Event Subscribers
  initializePrintListener();
  initializeOrderSocketListener();

  // Test Database Connection & Ensure Schemas
  console.log('[System] Verifying database connectivity...');
  await testConnection();
  await ensureCategorySchema();
  await ensureVariantSchema();
  await ensureAttendanceSchema();
  await ensureStockAccessSchema();
  await ensureIngredientStationSchema();
  await ensurePrinterSchema();
  await ensureQrisSchema();
  await ensureOfflineSyncSchema();
  await ensureShiftSchema();
  await ensureHeldOrderSchema();
  await ensureReferralSchema();
  await ensureLiveMusicSchema();
  await ensureWhatsappSchema();
  await ensureDepositSchema();
  await ensureCashHouseSchema();
  await ensurePurchasingSchema();
  await ensurePayrollSchema();
  await ensureExpenseApprovalSchema();

  server.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(`   RUANG TEMU BACKEND API (POS & BACKOFFICE)`);
    console.log(`   Status     : ONLINE`);
    console.log(`   Port       : ${PORT}`);
    console.log(`   Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`   Health     : http://localhost:${PORT}/health`);
    console.log(`====================================================`);
  });
  await resumeWaAccounts();
  const shutdown = async () => { await stopWaService(); server.close(() => { void pool.end().finally(() => process.exit(0)); }); };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[System Fatal Error] Failed to bootstrap server:', err);
  process.exit(1);
});
