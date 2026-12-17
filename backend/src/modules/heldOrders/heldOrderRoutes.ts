import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import {
  getHeldOrders,
  createHeldOrder,
  updateHeldOrder,
  deleteHeldOrder,
  printHeldOrderCheckers,
} from './heldOrderController';

const router = Router();

router.use(requireAuth, requireRoles('OWNER', 'CASHIER'));

router.get('/', getHeldOrders);
router.post('/', createHeldOrder);
router.put('/:id', updateHeldOrder);
router.post('/:id/print-checkers', printHeldOrderCheckers);
router.delete('/:id', deleteHeldOrder);

export default router;
