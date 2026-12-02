import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import {
  getCurrentShift,
  getShiftHandoverInfo,
  openShift,
  closeShift,
  recordCashMovement,
  getCashMovements,
  getCashJournalSummary,
  getShiftHistory,
  forceCloseShift,
  uploadReceiptImage,
} from './shiftController';

const router = Router();

router.use(requireAuth, requireRoles('OWNER', 'CASHIER'));

router.get('/current', getCurrentShift);
router.get('/handover-info', getShiftHandoverInfo);
router.post('/open', openShift);
router.post('/close', closeShift);
router.get('/cash-movements', getCashMovements);
router.post('/cash-movements', recordCashMovement);
router.post('/upload-receipt', uploadReceiptImage);
router.get('/cash-journal', requireRoles('OWNER'), getCashJournalSummary);
router.get('/history', requireRoles('OWNER'), getShiftHistory);
router.post('/:id/force-close', requireRoles('OWNER'), forceCloseShift);

export default router;
