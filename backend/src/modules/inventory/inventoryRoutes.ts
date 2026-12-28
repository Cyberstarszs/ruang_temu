import { Router } from 'express';
import { requireAuth, requireRoles } from '../../middlewares/auth';
import { getInventory, getIngredientMenuUsage, getEmployeeStock, updateEmployeeStock, recordWastage, submitStocktake, createIngredient, updateIngredient, deleteIngredient, toggleIngredientActive } from './inventoryController';

const router = Router();

router.post('/employee-view', requireAuth, requireRoles('EMPLOYEE'), getEmployeeStock);
router.post('/employee-update', requireAuth, requireRoles('EMPLOYEE'), updateEmployeeStock);

router.use(requireAuth, requireRoles('OWNER', 'CASHIER'));

router.get('/', getInventory);
router.get('/:id/usage', requireRoles('OWNER'), getIngredientMenuUsage);
router.post('/', requireRoles('OWNER'), createIngredient);
router.put('/:id', requireRoles('OWNER'), updateIngredient);
router.patch('/:id/toggle-active', requireRoles('OWNER'), toggleIngredientActive);
router.delete('/:id', requireRoles('OWNER'), deleteIngredient);
router.post('/wastage', requireRoles('OWNER', 'CASHIER'), recordWastage);
router.post('/stocktake', requireRoles('OWNER'), submitStocktake);

export default router;
