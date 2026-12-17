import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Store } from './store.model.ts';
import { Product } from '../product/product.model.ts';

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const attachProductCounts = async (stores: Array<Record<string, any>>) => {
  const counts = await Product.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
    { $match: { isActive: true } },
    { $group: { _id: '$storeId', count: {$sum: 1 } } },
  ]);

  const countMap = new Map<string, number>(
    counts.map((item) => [String(item._id), item.count])
  );

  return stores.map((store) => ({
    ...store,
    productCount: countMap.get(String(store._id)) || 0,
  }));
};

const getManagerStoreDoc = async (userId: string, userStoreId: string) => {
  if (userStoreId && mongoose.Types.ObjectId.isValid(userStoreId)) {
    const byId = await Store.findById(userStoreId);
    if (byId) return byId;
  }
  return Store.findOne({ managerId: userId });
};

// GET /api/v1/stores - সব অ্যাক্টিভ স্টোর (পাবলিক)
export const getAllStores = async (req: Request, res: Response): Promise<void> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
    const skip = (page - 1) * limit;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const filter: Record<string, any> = { isActive: true };
    if (search) {
      const pattern = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: pattern }, { description: pattern }, { address: pattern }];
    }

    const [stores, total] = await Promise.all([
      Store.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Store.countDocuments(filter),
    ]);

    const data = await attachProductCounts(stores as Array<Record<string, any>>);

    res.json({
      success: true,
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('getAllStores error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch stores' });
  }
};

// GET /api/v1/stores/admin/all - সব স্টোর (শুধু Admin)
export const getAdminStores = async (req: Request, res: Response): Promise<void> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const [stores, total] = await Promise.all([
      Store.find().sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Store.countDocuments(),
    ]);

    const data = await attachProductCounts(stores as Array<Record<string, any>>);

    res.json({
      success: true,
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('getAdminStores error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch all stores' });
  }
};

// GET /api/v1/stores/my-store - ম্যানেজারের নিজের স্টোর তথ্য
export const getMyStore = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const store = await getManagerStoreDoc(req.user.id, req.user.storeId);
    if (!store) {
      res.status(404).json({ success: false, message: 'No store found for this account' });
      return;
    }

    const productCount = await Product.countDocuments({ storeId: store._id });
    res.json({
      success: true,
      data: {
        ...store.toObject(),
        productCount,
      },
    });
  } catch (error) {
    console.error('getMyStore error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch store info' });
  }
};

// PATCH /api/v1/stores/my-store - ম্যানেজারের স্টোর প্রোফাইল আপডেট
export const updateMyStore = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const store = await getManagerStoreDoc(req.user.id, req.user.storeId);
    if (!store) {
      res.status(404).json({ success: false, message: 'No store found for this account' });
      return;
    }

    const body = req.body ?? {};
    if (typeof body.name === 'string' && body.name.trim()) store.name = body.name.trim();
    if (typeof body.description === 'string') store.description = body.description.trim();
    if (typeof body.logo === 'string') store.logo = body.logo.trim();
    if (typeof body.address === 'string') store.address = body.address.trim();

    await store.save();

    res.json({
      success: true,
      message: 'Store updated successfully',
      data: store,
    });
  } catch (error) {
    console.error('updateMyStore error:', error);
    res.status(500).json({ success: false, message: 'Failed to update store' });
  }
};

// GET /api/v1/stores/:id - সিঙ্গেল স্টোর (পাবলিক)
export const getStoreById = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id || '').trim();
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: 'Invalid store ID' });
      return;
    }

    const store = await Store.findOne({ _id: id, isActive: true }).lean();
    if (!store) {
      res.status(404).json({ success: false, message: 'Store not found' });
      return;
    }

    const productCount = await Product.countDocuments({ storeId: store._id, isActive: true });

    res.json({
      success: true,
      data: {
        ...store,
        productCount,
      },
    });
  } catch (error) {
    console.error('getStoreById error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch store' });
  }
};

// PATCH /api/v1/stores/:id/status - স্টোর অ্যাক্টিভ/ডিঅ্যাক্টিভ (শুধু Admin)
export const toggleStoreStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const id = String(req.params.id || '').trim();
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: 'Invalid store ID' });
      return;
    }

    const store = await Store.findById(id);
    if (!store) {
      res.status(404).json({ success: false, message: 'Store not found' });
      return;
    }

    const nextActive =
      typeof req.body?.isActive === 'boolean' ? req.body.isActive : !store.isActive;
    store.isActive = nextActive;
    await store.save();

    res.json({
      success: true,
      message: nextActive ? 'Store activated' : 'Store deactivated',
      data: store,
    });
  } catch (error) {
    console.error('toggleStoreStatus error:', error);
    res.status(500).json({ success: false, message: 'Failed to update store status' });
  }
};