import { Router } from 'express';
import { getNotifications } from './notificationController';
import { requireAuth, requireRoles } from '../../middlewares/auth';

const router = Router();

router.use(requireAuth, requireRoles('OWNER', 'CASHIER'));
router.get('/', getNotifications);

export default router;
