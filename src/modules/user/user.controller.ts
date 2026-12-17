import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { User } from './user.model.ts';
import type { UserRole } from './user.model.ts';
import { Store } from '../store/store.model.ts';

const ALLOWED_ROLES: UserRole[] = ['admin', 'manager', 'customer'];
const SAFE_USER_FIELDS = 'name email image phone address role storeId isActive createdAt updatedAt';

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const findUserByIdOrEmail = async (id: string, email: string) => {
  if (mongoose.Types.ObjectId.isValid(id)) {
    const byId = await User.findById(id);
    if (byId) return byId;
  }
  return User.findOne({ email: email.toLowerCase() });
};

// GET /api/v1/users/profile - নিজের প্রোফাইল দেখা
export const getMyProfile = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const user = await findUserByIdOrEmail(req.user.id, req.user.email);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    res.json({
      success: true,
      data: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        image: user.image || '',
        phone: user.phone || '',
        address: user.address || '',
        role: user.role,
        storeId: user.storeId || '',
        isActive: user.isActive,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
    });
  } catch (error) {
    console.error('getMyProfile error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch profile' });
  }
};

// PATCH /api/v1/users/profile - নিজের প্রোফাইল আপডেট (role/isActive পরিবর্তন করা যাবে না)
export const updateMyProfile = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const user = await findUserByIdOrEmail(req.user.id, req.user.email);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const body = req.body ?? {};
    if (typeof body.name === 'string' && body.name.trim()) {
      user.name = body.name.trim();
    }
    if (typeof body.phone === 'string') {
      user.phone = body.phone.trim();
    }
    if (typeof body.address === 'string') {
      user.address = body.address.trim();
    }
    if (typeof body.image === 'string') {
      user.image = body.image.trim();
    }

    await user.save();

    res.json({
      success: true,
      message: 'Profile updated successfully',
      data: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        image: user.image || '',
        phone: user.phone || '',
        address: user.address || '',
        role: user.role,
        storeId: user.storeId || '',
        isActive: user.isActive,
      },
    });
  } catch (error) {
    console.error('updateMyProfile error:', error);
    res.status(500).json({ success: false, message: 'Failed to update profile' });
  }
};

// GET /api/v1/users - সব ইউজার লিস্ট (শুধু Admin)
export const getAllUsers = async (req: Request, res: Response): Promise<void> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const role = typeof req.query.role === 'string' ? req.query.role.trim() : '';

    const filter: Record<string, any> = {};
    if (search) {
      const pattern = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: pattern }, { email: pattern }];
    }
    if (ALLOWED_ROLES.includes(role as UserRole)) {
      filter.role = role;
    }
    if (req.query.isActive === 'true') filter.isActive = true;
    if (req.query.isActive === 'false') filter.isActive = false;

    const [users, total] = await Promise.all([
      User.find(filter).select(SAFE_USER_FIELDS).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      User.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: users,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('getAllUsers error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch users' });
  }
};

// PATCH /api/v1/users/:id/role - ইউজারের রোল পরিবর্তন (শুধু Admin)
export const updateUserRole = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = String(req.params.id || '').trim();
    const role = typeof req.body?.role === 'string' ? req.body.role.trim() : '';

    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: 'Invalid user ID' });
      return;
    }

    if (!ALLOWED_ROLES.includes(role as UserRole)) {
      res.status(400).json({ success: false, message: 'Role must be admin, manager, or customer' });
      return;
    }

    if (id === req.user.id && role !== 'admin') {
      res.status(400).json({ success: false, message: 'You cannot remove your own admin role' });
      return;
    }

    const user = await User.findById(id);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    user.role = role as UserRole;

    // কাউকে Manager বানালে তার স্টোর না থাকলে অটোমেটিক তৈরি করে দেওয়া
    if (role === 'manager' && !user.storeId) {
      let store = await Store.findOne({ managerId: String(user._id) });
      if (!store) {
        store = await Store.create({
          name: `${user.name}'s Store`,
          managerId: String(user._id),
        });
      }
      user.storeId = String(store._id);
    }

    await user.save();

    res.json({
      success: true,
      message: `User role updated to ${role}`,
      data: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        storeId: user.storeId || '',
        isActive: user.isActive,
      },
    });
  } catch (error) {
    console.error('updateUserRole error:', error);
    res.status(500).json({ success: false, message: 'Failed to update user role' });
  }
};

// PATCH /api/v1/users/:id/status - ইউজার অ্যাক্টিভ/ডিঅ্যাক্টিভ করা (শুধু Admin)
export const toggleUserStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = String(req.params.id || '').trim();
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: 'Invalid user ID' });
      return;
    }

    if (id === req.user.id) {
      res.status(400).json({ success: false, message: 'You cannot deactivate your own account' });
      return;
    }

    const user = await User.findById(id);
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }

    const nextActive =
      typeof req.body?.isActive === 'boolean' ? req.body.isActive : !user.isActive;
    user.isActive = nextActive;
    await user.save();

    res.json({
      success: true,
      message: nextActive ? 'User account activated' : 'User account deactivated',
      data: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
      },
    });
  } catch (error) {
    console.error('toggleUserStatus error:', error);
    res.status(500).json({ success: false, message: 'Failed to update user status' });
  }
};