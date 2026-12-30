import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import { getCashHouseOverview, createCashEntry, createCashTransfer } from './cashHouseController';

const router = Router();
router.use(requireAuth, requireRoles('OWNER'));
router.get('/overview', getCashHouseOverview);
router.post('/entries', createCashEntry);
router.post('/transfers', createCashTransfer);
export default router;
