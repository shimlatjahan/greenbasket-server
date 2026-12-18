import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { User } from '../user/user.model.ts';
import { Store } from '../store/store.model.ts';
import { Category } from '../category/category.model.ts';
import { Product } from '../product/product.model.ts';
import { Order } from '../order/order.model.ts';
import { Review } from '../review/review.model.ts';

const getManagerStore = async (userId: string, userStoreId: string) => {
  if (userStoreId && mongoose.Types.ObjectId.isValid(userStoreId)) {
    const byId = await Store.findById(userStoreId).lean();
    if (byId) return byId;
  }
  return Store.findOne({ managerId: userId }).lean();
};

const toStatusMap = (rows: Array<{ _id: string; count: number }>): Record<string, number> => {
  const map: Record<string, number> = {
    pending: 0,
    confirmed: 0,
    processing: 0,
    shipped: 0,
    delivered: 0,
    cancelled: 0,
  };
  for (const row of rows) {
    map[row._id] = row.count;
  }
  return map;
};

// GET /api/v1/dashboard/admin - অ্যাডমিন ড্যাশবোর্ড অ্যানালিটিক্স
export const getAdminStats = async (_req: Request, res: Response): Promise<void> => {
  try {
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setDate(1);
    sixMonthsAgo.setHours(0, 0, 0, 0);
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);

    const [
      totalUsers,
      totalCustomers,
      totalManagers,
      totalStores,
      totalCategories,
      totalProducts,
      totalOrders,
      totalReviews,
      revenueRows,
      grossRows,
      statusRows,
      monthlyRows,
      topProducts,
      lowStockProducts,
      recentOrders,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ role: 'customer' }),
      User.countDocuments({ role: 'manager' }),
      Store.countDocuments(),
      Category.countDocuments(),
      Product.countDocuments(),
      Order.countDocuments(),
      Review.countDocuments(),
      Order.aggregate<{ _id: null; total: number }>([
        {
          $match: {
            orderStatus: { $ne: 'cancelled' },$or: [{ paymentStatus: 'paid' }, { orderStatus: 'delivered' }],
          },
        },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } },
      ]),
      Order.aggregate<{ _id: null; total: number }>([
        { $match: { orderStatus: {$ne: 'cancelled' } } },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } },
      ]),
      Order.aggregate<{ _id: string; count: number }>([
        { $group: { _id: '$orderStatus', count: {$sum: 1 } } },
      ]),
      Order.aggregate<{ _id: string; revenue: number; orders: number }>([
        {
          $match: {
            createdAt: { $gte: sixMonthsAgo },
            orderStatus: { $ne: 'cancelled' },
          },
        },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
            revenue: { $sum: '$totalAmount' },
            orders: { $sum: 1 }, }, }, {$sort: { _id: 1 } },
      ]),
      Product.find({ isActive: true })
        .select('title slug price discountPrice stock soldCount averageRating images')
        .sort({ soldCount: -1 })
        .limit(5)
        .lean(),
      Product.find({ isActive: true, stock: { $lte: 10 } })
        .select('title slug stock unit price')
        .sort({ stock: 1 })
        .limit(5)
        .lean(),
      Order.find()
        .select('orderNumber totalAmount paymentMethod paymentStatus orderStatus shippingAddress.fullName createdAt')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
    ]);

    const paidRevenueRow = revenueRows[0];
    const grossRow = grossRows[0];

    res.json({
      success: true,
      data: {
        overview: {
          totalUsers,
          totalCustomers,
          totalManagers,
          totalStores,
          totalCategories,
          totalProducts,
          totalOrders,
          totalReviews,
          paidRevenue: paidRevenueRow ? paidRevenueRow.total : 0,
          grossOrderValue: grossRow ? grossRow.total : 0,
        },
        ordersByStatus: toStatusMap(statusRows),
        monthlySales: monthlyRows.map((row) => ({
          month: row._id,
          revenue: row.revenue,
          orders: row.orders,
        })),
        topProducts,
        lowStockProducts,
        recentOrders,
      },
    });
  } catch (error) {
    console.error('getAdminStats error:', error);
    res.status(500).json({ success: false, message: 'Failed to load admin dashboard stats' });
  }
};

// GET /api/v1/dashboard/manager - স্টোর ম্যানেজার ড্যাশবোর্ড অ্যানালিটিক্স
export const getManagerStats = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    let storeId: mongoose.Types.ObjectId | null = null;
    let storeName = '';

    if (
      req.user.role === 'admin' &&
      typeof req.query.storeId === 'string' &&
      mongoose.Types.ObjectId.isValid(req.query.storeId)
    ) {
      const target = await Store.findById(req.query.storeId).lean();
      if (target) {
        storeId = target._id as mongoose.Types.ObjectId;
        storeName = target.name;
      }
    } else {
      const store = await getManagerStore(req.user.id, req.user.storeId);
      if (store) {
        storeId = store._id as mongoose.Types.ObjectId;
        storeName = store.name;
      }
    }

    if (!storeId) {
      res.status(404).json({ success: false, message: 'No store found for this account' });
      return;
    }

    const [
      totalProducts,
      activeProducts,
      lowStockProducts,
      totalOrders,
      statusRows,
      storeRevenueRows,
      recentOrders,
    ] = await Promise.all([
      Product.countDocuments({ storeId }),
      Product.countDocuments({ storeId, isActive: true }),
      Product.find({ storeId, isActive: true, stock: { $lte: 10 } })
        .select('title slug stock unit price')
        .sort({ stock: 1 })
        .limit(5)
        .lean(),
      Order.countDocuments({ 'items.storeId': storeId }),
      Order.aggregate<{ _id: string; count: number }>([
        { $match: { 'items.storeId': storeId } },
        { $group: { _id: '$orderStatus', count: {$sum: 1 } } },
      ]),
      Order.aggregate<{ _id: null; revenue: number; unitsSold: number }>([
        { $match: { orderStatus: {$ne: 'cancelled' }, 'items.storeId': storeId } },
        { $unwind: '$items' },
        { $match: { 'items.storeId': storeId } },
        {
          $group: {
            _id: null,
            revenue: { $sum: '$items.lineTotal' },
            unitsSold: { $sum: '$items.quantity' },
          },
        },
      ]),
      Order.find({ 'items.storeId': storeId })
        .select('orderNumber totalAmount paymentStatus orderStatus shippingAddress.fullName createdAt')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
    ]);

    const revRow = storeRevenueRows[0];
    const [stockRow] = await Product.aggregate<{
      _id: null;
      availableProducts: number;
      lowStockCount: number;
      outOfStockProducts: number;
    }>([
      { $match: { storeId } },
      {
        $group: {
          _id: null,
          availableProducts: {
            $sum: {
              $cond: [{ $and: [{ $eq: ['$isActive', true] }, { $gt: ['$stock', 0] }] }, 1, 0],
            },
          },
          lowStockCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ['$isActive', true] },
                    { $gt: ['$stock', 0] },
                    { $lte: ['$stock', 10] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          outOfStockProducts: {
            $sum: { $cond: [{ $lte: ['$stock', 0] }, 1, 0] },
          },
        },
      },
    ]);
    const stockStatsRows = stockRow || {
      availableProducts: 0,
      lowStockCount: 0,
      outOfStockProducts: 0,
    };
    const pendingOrders = statusRows.find((r) => r._id === 'pending')?.count ?? 0;
    const completedOrders = statusRows.find((r) => r._id === 'delivered')?.count ?? 0;

    res.json({
      success: true,
      data: {
        store: { id: String(storeId), name: storeName },
        overview: {
          totalProducts,
          activeProducts,
          availableProducts: stockStatsRows.availableProducts,
          lowStockCount: stockStatsRows.lowStockCount,
          outOfStockProducts: stockStatsRows.outOfStockProducts,
          totalOrders,
          pendingOrders,
          completedOrders,
          storeRevenue: revRow ? revRow.revenue : 0,
          unitsSold: revRow ? revRow.unitsSold : 0,
        },
        ordersByStatus: toStatusMap(statusRows),
        lowStockProducts,
        recentOrders,
      },
    });
  } catch (error) {
    console.error('getManagerStats error:', error);
    res.status(500).json({ success: false, message: 'Failed to load manager dashboard stats' });
  }
};

// GET /api/v1/dashboard/customer - কাস্টমার ড্যাশবোর্ড সামারি
export const getCustomerStats = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const [totalOrders, statusRows, spentRows, reviewCount, recentOrders] = await Promise.all([
      Order.countDocuments({ userId: req.user.id }),
      Order.aggregate<{ _id: string; count: number }>([
        { $match: { userId: req.user.id } },
        { $group: { _id: '$orderStatus', count: {$sum: 1 } } },
      ]),
      Order.aggregate<{ _id: null; total: number }>([
        { $match: { userId: req.user.id, orderStatus: {$ne: 'cancelled' } } },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } },
      ]),
      Review.countDocuments({ userId: req.user.id }),
      Order.find({ userId: req.user.id })
        .select('orderNumber totalAmount paymentMethod paymentStatus orderStatus createdAt')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
    ]);

    const spentRow = spentRows[0];

    res.json({
      success: true,
      data: {
        overview: {
          totalOrders,
          totalSpent: spentRow ? spentRow.total : 0,
          reviewCount,
        },
        ordersByStatus: toStatusMap(statusRows),
        recentOrders,
      },
    });
  } catch (error) {
    console.error('getCustomerStats error:', error);
    res.status(500).json({ success: false, message: 'Failed to load customer stats' });
  }
};