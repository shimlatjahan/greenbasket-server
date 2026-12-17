import { Router } from 'express';
import {
  getMyProfile,
  updateMyProfile,
  getAllUsers,
  updateUserRole,
  toggleUserStatus,
} from './user.controller.ts';
import { protect, authorize } from '../../middlewares/auth.middleware.ts';

const router = Router();

router.use(protect);

router.get('/profile', getMyProfile);
router.patch('/profile', updateMyProfile);

router.get('/', authorize('admin'), getAllUsers);
router.patch('/:id/role', authorize('admin'), updateUserRole);
router.patch('/:id/status', authorize('admin'), toggleUserStatus);

export default router;