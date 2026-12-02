import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import { getPrintQueue, retryPrintJob, fallbackPrintJob } from './printController';

const router = Router();

router.use(requireAuth, requireRoles('OWNER', 'CASHIER'));

router.get('/queue', getPrintQueue);
router.post('/retry/:id', retryPrintJob);
router.post('/fallback/:id', fallbackPrintJob);

export default router;
