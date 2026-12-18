import { Router } from 'express';
import {
  getAdminStats,
  getManagerStats,
  getCustomerStats,
} from './dashboard.controller.ts';
import { getAdminTransactions } from './transactions.controller.ts';
import { protect, authorize } from '../../middlewares/auth.middleware.ts';

const router = Router();

router.use(protect);

router.get('/admin', authorize('admin'), getAdminStats);
router.get('/admin/transactions', authorize('admin'), getAdminTransactions);
router.get('/manager', authorize('manager', 'admin'), getManagerStats);
router.get('/customer', getCustomerStats);

export default router;