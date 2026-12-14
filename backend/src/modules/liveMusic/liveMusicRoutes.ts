import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import { createEvent, getEvents, payEvent, cancelEvent } from './liveMusicController';

const router = Router();
router.use(requireAuth, requireRoles('OWNER'));
router.get('/', getEvents);
router.post('/', createEvent);
router.post('/:id/pay', payEvent);
router.post('/:id/cancel', cancelEvent);
export default router;
