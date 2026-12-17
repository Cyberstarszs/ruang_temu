import { Router } from 'express';
import { optionalAuth, requireAuth, requireRoles } from '../../middlewares/auth';
import { getReservations, createReservation, cancelReservation } from './reservationController';

const router = Router();

// Public: Customers can make online table reservations from landing page; staff may attach DP via optionalAuth
router.post('/', optionalAuth, createReservation);

// Protected: Only logged-in staff can view & cancel reservations
router.get('/', requireAuth, requireRoles('OWNER', 'CASHIER'), getReservations);
router.patch('/:id/cancel', requireAuth, requireRoles('OWNER', 'CASHIER'), cancelReservation);

export default router;
