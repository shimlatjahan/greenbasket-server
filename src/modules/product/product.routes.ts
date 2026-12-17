import { Router } from 'express';
import {
  getProducts,
  getFilterMeta,
  getMyProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
} from './product.controller.ts';
import { protect, authorize } from '../../middlewares/auth.middleware.ts';

const router = Router();

router.get('/', getProducts);
router.get('/filters', getFilterMeta);
router.get('/my-products', protect, authorize('manager', 'admin'), getMyProducts);
router.get('/:id', getProductById);

router.post('/', protect, authorize('manager', 'admin'), createProduct);
router.patch('/:id', protect, authorize('manager', 'admin'), updateProduct);
router.delete('/:id', protect, authorize('manager', 'admin'), deleteProduct);

export default router;