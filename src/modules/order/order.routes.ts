import { Router } from 'express';
import {
  createOrder,
  getMyOrders,
  getStoreOrders,
  getOrderById,
  cancelOrder,
  updateOrderStatus,
} from './order.controller.ts';
import { protect, authorize } from '../../middlewares/auth.middleware.ts';

const router = Router();

router.use(protect);

router.post('/', createOrder);
router.get('/my-orders', getMyOrders);
router.get('/store-orders', authorize('manager', 'admin'), getStoreOrders);
router.get('/:id', getOrderById);
router.patch('/:id/cancel', cancelOrder);
router.patch('/:id/status', authorize('manager', 'admin'), updateOrderStatus);

export default router;