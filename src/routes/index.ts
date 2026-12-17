import { Router } from 'express';
import { protect } from '../middlewares/auth.middleware.ts';
import categoryRoutes from '../modules/category/category.routes.ts';
import productRoutes from '../modules/product/product.routes.ts';

const router = Router();

router.get('/', (_req, res) => {
  res.json({ success: true, message: 'GreenBasket API v1 is active' });
});

router.get('/me', protect, (req, res) => {
  res.json({ success: true, user: req.user });
});

router.use('/categories', categoryRoutes);
router.use('/products', productRoutes);

export default router;