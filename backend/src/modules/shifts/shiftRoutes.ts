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
  getDepositRequests, getDepositOwners, createDepositRequest, approveDepositRequest, rejectDepositRequest, getDepositSummary,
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
router.get('/deposit-requests', getDepositRequests);
router.get('/deposit-owners', getDepositOwners);
router.post('/deposit-requests', requireRoles('OWNER', 'CASHIER'), createDepositRequest);
router.post('/deposit-requests/:id/approve', requireRoles('OWNER'), approveDepositRequest);
router.post('/deposit-requests/:id/reject', requireRoles('OWNER'), rejectDepositRequest);
router.get('/deposit-summary', requireRoles('OWNER'), getDepositSummary);

export default router;
