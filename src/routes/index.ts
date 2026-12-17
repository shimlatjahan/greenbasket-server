import { Router } from 'express';
import { protect } from '../middlewares/auth.middleware.ts';
import categoryRoutes from '../modules/category/category.routes.ts';
import productRoutes from '../modules/product/product.routes.ts';
import cartRoutes from '../modules/cart/cart.routes.ts';
import orderRoutes from '../modules/order/order.routes.ts';
import paymentRoutes from '../modules/payment/payment.routes.ts';
import reviewRoutes from '../modules/review/review.routes.ts';

const router = Router();

router.get('/', (_req, res) => {
  res.json({ success: true, message: 'GreenBasket API v1 is active' });
});

router.get('/me', protect, (req, res) => {
  res.json({ success: true, user: req.user });
});

router.use('/categories', categoryRoutes);
router.use('/products', productRoutes);
router.use('/cart', cartRoutes);
router.use('/orders', orderRoutes);
router.use('/payments', paymentRoutes);
router.use('/reviews', reviewRoutes);

export default router;