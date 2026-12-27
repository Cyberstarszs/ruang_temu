import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import { validateBody, validateDateRangeQuery } from '../../middlewares/validate';
import { directCheckoutSchema, voidOrderSchema, changePaymentMethodSchema } from './orderValidation';
import { checkoutDirect, voidOrder, getOrders, changePaymentMethod } from './orderController';

const router = Router();

// Cashier & Owner endpoints
router.get('/', requireAuth, requireRoles('OWNER', 'CASHIER'), validateDateRangeQuery, getOrders);
router.post('/checkout-direct', requireAuth, requireRoles('OWNER', 'CASHIER'), validateBody(directCheckoutSchema), checkoutDirect);
router.post('/:id/void', requireAuth, requireRoles('OWNER', 'CASHIER'), validateBody(voidOrderSchema), voidOrder);
router.patch('/:id/payment-method', requireAuth, requireRoles('OWNER'), validateBody(changePaymentMethodSchema), changePaymentMethod);

export default router;
