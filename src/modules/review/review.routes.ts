import { Router } from 'express';
import { getProductReviews, upsertReview, deleteReview } from './review.controller.ts';
import { protect } from '../../middlewares/auth.middleware.ts';

const router = Router();

router.get('/product/:productId', getProductReviews);
router.post('/', protect, upsertReview);
router.delete('/:id', protect, deleteReview);

export default router;