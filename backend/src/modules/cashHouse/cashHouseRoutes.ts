import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import {
  getCashHouseOverview, createCashEntry, createCashTransfer, uploadCashReceipt,
  getExpenseRequests, createExpenseRequest, approveExpenseRequest, rejectExpenseRequest,
} from './cashHouseController';

const router = Router();
router.use(requireAuth);
router.get('/overview', requireRoles('OWNER'), getCashHouseOverview);
router.post('/receipts/upload', requireRoles('OWNER'), uploadCashReceipt);
router.post('/entries', requireRoles('OWNER'), createCashEntry);
router.post('/transfers', requireRoles('OWNER'), createCashTransfer);
router.get('/expense-requests', requireRoles('OWNER', 'CASHIER'), getExpenseRequests);
router.post('/expense-requests', requireRoles('OWNER', 'CASHIER'), createExpenseRequest);
router.post('/expense-requests/:id/approve', requireRoles('OWNER'), approveExpenseRequest);
router.post('/expense-requests/:id/reject', requireRoles('OWNER'), rejectExpenseRequest);
export default router;
