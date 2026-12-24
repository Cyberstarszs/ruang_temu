import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import {
  agentAckJob,
  agentPullJob,
  fallbackPrintJob,
  getPrintQueue,
  getPrintStatus,
  refreshAgentToken,
  reportLocalPrinterStatus,
  openCashDrawerEndpoint,
  printCashierReceiptEndpoint,
  retryPrintJob,
  testPrinterStation,
} from './printController';

const router = Router();

// Print Bridge (ESP32 / Local Print Agent) endpoints authenticated via X-Agent-Token
router.get('/agent/pull', agentPullJob);
router.post('/agent/ack', agentAckJob);
router.get('/agent/token', refreshAgentToken);
router.post('/agent/status', reportLocalPrinterStatus);

// Cashier & Owner management routes
router.use(requireAuth, requireRoles('OWNER', 'CASHIER'));

router.get('/status', getPrintStatus);
router.get('/queue', getPrintQueue);
router.post('/retry/:id', retryPrintJob);
router.post('/fallback/:id', fallbackPrintJob);
router.post('/test', testPrinterStation);
router.post('/open-drawer', openCashDrawerEndpoint);
router.post('/cashier-receipt', printCashierReceiptEndpoint);

export default router;
