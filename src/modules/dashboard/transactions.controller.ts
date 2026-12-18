import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Order } from '../order/order.model.ts';
import type { PaymentMethod, PaymentStatus } from '../order/order.model.ts';
import { User } from '../user/user.model.ts';

const VALID_PAYMENT_STATUSES: PaymentStatus[] = [
  'pending',
  'paid',
  'failed',
  'cancelled',
  'refunded',
];

const VALID_PAYMENT_METHODS: PaymentMethod[] = ['cod', 'sslcommerz', 'stripe'];

// GET /api/v1/dashboard/admin/transactions
export const getAdminTransactions = async (req: Request, res: Response): Promise<void> => {
  try {
    const rawStatus =
      typeof req.query.paymentStatus === 'string'
        ? req.query.paymentStatus.trim().toLowerCase()
        : '';
    const rawMethod =
      typeof req.query.paymentMethod === 'string'
        ? req.query.paymentMethod.trim().toLowerCase()
        : '';
    const rawSearch =
      typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20)
    );
    const skip = (page - 1) * limit;

    const filter: Record<string, unknown> = {};

    if (rawStatus && rawStatus !== 'all') {
      if (!VALID_PAYMENT_STATUSES.includes(rawStatus as PaymentStatus)) {
        res.status(400).json({
          success: false,
          message: `Invalid paymentStatus. Allowed: ${VALID_PAYMENT_STATUSES.join(', ')}`,
        });
        return;
      }
      filter.paymentStatus = rawStatus;
    }

    if (rawMethod && rawMethod !== 'all') {
      if (!VALID_PAYMENT_METHODS.includes(rawMethod as PaymentMethod)) {
        res.status(400).json({
          success: false,
          message: `Invalid paymentMethod. Allowed: ${VALID_PAYMENT_METHODS.join(', ')}`,
        });
        return;
      }
      filter.paymentMethod = rawMethod;
    }

    if (rawSearch) {
      const escaped = rawSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [
        { orderNumber: regex },
        { transactionId: regex },
        { 'shippingAddress.fullName': regex },
        { 'shippingAddress.phone': regex },
      ];
    }

    const [orders, total, summaryRows] = await Promise.all([
      Order.find(filter)
        .select(
          'orderNumber userId totalAmount subtotal deliveryFee discount paymentMethod paymentStatus transactionId valId orderStatus shippingAddress.fullName shippingAddress.phone paidAt createdAt'
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Order.countDocuments(filter),
      Order.aggregate<{ _id: PaymentStatus; count: number; totalAmount: number }>([
        {
          $group: {
            _id: '$paymentStatus',
            count: { $sum: 1 },
            totalAmount: { $sum: '$totalAmount' },
          },
        },
      ]),
    ]);

    const userObjectIds = Array.from(
      new Set(
        orders
          .map((o) => String(o.userId || ''))
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
      )
    ).map((id) => new mongoose.Types.ObjectId(id));

    const users =
      userObjectIds.length > 0
        ? await User.find({ _id: { $in: userObjectIds } })
            .select('name email')
            .lean()
        : [];

    const userMap = new Map<string, { name: string; email: string }>();
    for (const u of users) {
      const rec = u as { _id: unknown; name?: string; email?: string };
      userMap.set(String(rec._id), {
        name: typeof rec.name === 'string' ? rec.name : '',
        email: typeof rec.email === 'string' ? rec.email : '',
      });
    }

    const transactions = orders.map((o) => {
      const customer = userMap.get(String(o.userId || ''));
      return {
        _id: o._id,
        orderNumber: o.orderNumber,
        transactionId: o.transactionId || 'N/A',
        valId: o.valId || '',
        customerName: o.shippingAddress?.fullName || customer?.name || 'Unknown Customer',
        customerEmail: customer?.email || '',
        customerPhone: o.shippingAddress?.phone || '',
        amount: o.totalAmount,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        orderStatus: o.orderStatus,
        paidAt: o.paidAt,
        createdAt: o.createdAt,
      };
    });

    const summary: Record<PaymentStatus, { count: number; totalAmount: number }> = {
      pending: { count: 0, totalAmount: 0 },
      paid: { count: 0, totalAmount: 0 },
      failed: { count: 0, totalAmount: 0 },
      cancelled: { count: 0, totalAmount: 0 },
      refunded: { count: 0, totalAmount: 0 },
    };

    for (const row of summaryRows) {
      if (row._id in summary) {
        summary[row._id] = { count: row.count, totalAmount: row.totalAmount };
      }
    }

    res.json({
      success: true,
      data: {
        transactions,
        summary,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      },
    });
  } catch (error) {
    console.error('getAdminTransactions error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to load payment transactions',
    });
  }
};