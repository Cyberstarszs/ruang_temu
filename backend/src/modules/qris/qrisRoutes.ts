import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import {
  cancelQrisIntent,
  createQrisIntent,
  getQrisIntentStatus,
  getQrisLogs,
  receiveBankNotification,
  simulateBankNotification,
} from './qrisController';

const router = Router();

// Webhook endpoint called by Cashier's Android MacroDroid / Notification Listener (authenticated via X-QRIS-Secret / secret)
router.all('/notify', receiveBankNotification);

// Protected POS / Backoffice endpoints
router.use(requireAuth, requireRoles('OWNER', 'CASHIER'));

router.post('/intent', createQrisIntent);
router.get('/intent/:id', getQrisIntentStatus);
router.post('/intent/:id/cancel', cancelQrisIntent);
router.get('/logs', getQrisLogs);
router.post('/simulate', simulateBankNotification);

export default router;
