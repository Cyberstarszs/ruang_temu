import { Router } from 'express';
import { optionalAuth, requireAuth, requireRoles } from '../../middlewares/auth';
import { getTables, clearTable, updateTableStatus } from './tableController';

const router = Router();

// Public: View table list & availability (staff receive active_orders via optionalAuth)
router.get('/', optionalAuth, getTables);

// Protected: Only Owner & Cashier can update or clear tables
router.post('/:id/clear', requireAuth, requireRoles('OWNER', 'CASHIER'), clearTable);
router.patch('/:id/status', requireAuth, requireRoles('OWNER', 'CASHIER'), updateTableStatus);

export default router;
