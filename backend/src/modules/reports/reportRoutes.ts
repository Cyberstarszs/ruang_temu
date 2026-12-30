import { Router } from 'express';
import { validateDateRangeQuery } from '../../middlewares/validate';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import { getDailySummary, getHourlyHeatmap, getMenuMatrix, getProfitLoss } from './reportController';

const router = Router();

router.use(requireAuth);

// Menu Matrix & BCG Engineering (accessible by Kasir & Owner)
router.get('/menu-matrix', requireRoles('OWNER', 'CASHIER'), validateDateRangeQuery, getMenuMatrix);

// Executive financial reports (Owner only)
router.get('/daily-summary', requireRoles('OWNER'), validateDateRangeQuery, getDailySummary);
router.get('/profit-loss', requireRoles('OWNER'), validateDateRangeQuery, getProfitLoss);
router.get('/hourly-heatmap', requireRoles('OWNER'), validateDateRangeQuery, getHourlyHeatmap);

export default router;
