import { Router } from 'express';
import { protect } from '../middlewares/auth.middleware.ts';

const router = Router();

router.get('/', (_req, res) => {
  res.json({ success: true, message: 'GreenBasket API v1 is active' });
});

router.get('/me', protect, (req, res) => {
  res.json({ success: true, user: req.user });
});

export default router;