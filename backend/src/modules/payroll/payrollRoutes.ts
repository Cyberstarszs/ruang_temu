import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import {
  createCashAdvance,
  createPayrollPeriod,
  getPayrollOverview,
  payPayrollPeriod,
  updatePayrollItem,
  updateEmployeePayRate,
} from './payrollController';

const router = Router();
router.use(requireAuth, requireRoles('OWNER'));
router.get('/overview', getPayrollOverview);
router.put('/employees/:userId/rate', updateEmployeePayRate);
router.post('/periods', createPayrollPeriod);
router.patch('/periods/:periodId/items/:itemId', updatePayrollItem);
router.post('/periods/:periodId/pay', payPayrollPeriod);
router.post('/advances', createCashAdvance);

export default router;
