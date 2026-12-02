import { Router } from 'express';
import { getSettings, updateSettings } from './settingsController';
import { optionalAuth, requireAuth, requireRoles } from '../../middlewares/auth';

const router = Router();

// Public receives safe storefront settings; Cashier/Owner receive role-scoped fields
router.get('/', optionalAuth, getSettings);

// Only Owner can update store configuration
router.put('/', requireAuth, requireRoles('OWNER'), updateSettings);

export default router;
