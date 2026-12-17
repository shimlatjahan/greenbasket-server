import { Router } from 'express';
import {
  getAllStores,
  getAdminStores,
  getMyStore,
  updateMyStore,
  getStoreById,
  toggleStoreStatus,
} from './store.controller.ts';
import { protect, authorize } from '../../middlewares/auth.middleware.ts';

const router = Router();

router.get('/', getAllStores);
router.get('/my-store', protect, authorize('manager', 'admin'), getMyStore);
router.patch('/my-store', protect, authorize('manager', 'admin'), updateMyStore);
router.get('/admin/all', protect, authorize('admin'), getAdminStores);
router.get('/:id', getStoreById);
router.patch('/:id/status', protect, authorize('admin'), toggleStoreStatus);

export default router;