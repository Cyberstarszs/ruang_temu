import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import {
  getReferralProgramConfig,
  getReferralReport,
  validateReferralCode,
} from './referralController';

const router = Router();

router.use(requireAuth, requireRoles('OWNER', 'CASHIER'));

router.get('/config', getReferralProgramConfig);
router.post('/validate', validateReferralCode);
router.get('/report', getReferralReport);

export default router;
