import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Order } from './order.model.ts';
import type { IOrderItem, OrderStatus, PaymentMethod } from './order.model.ts';
import { Cart } from '../cart/cart.model.ts';
import { Product } from '../product/product.model.ts';
import { Store } from '../store/store.model.ts';

const DELIVERY_FEE = 60;
const FREE_DELIVERY_THRESHOLD = 1000;

const ALLOWED_ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
];

const generateOrderNumber = (): string => {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `GB-${datePart}-${randomPart}`;
};

const getManagerStore = async (userId: string, userStoreId: string) => {
  if (userStoreId && mongoose.Types.ObjectId.isValid(userStoreId)) {
    const storeById = await Store.findById(userStoreId);
    if (storeById) return storeById;
  }
  return Store.findOne({ managerId: userId });
};

const restoreOrderStock = async (
  items: Array<{ product: mongoose.Types.ObjectId; quantity: number }>
): Promise<void> => {
  await Promise.all(
    items.map((item) =>
      Product.findByIdAndUpdate(item.product, {
        $inc: { stock: item.quantity, soldCount: -item.quantity },
      })
    )
  );
};

// POST /api/v1/orders - কার্ট অথবা সরাসরি items থেকে অর্ডার তৈরি (সার্ভার-সাইড প্রাইস ও স্টক ভ্যালিডেশনসহ)
export const createOrder = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const body = req.body ?? {};
    const address = body.shippingAddress ?? {};

    const fullName = typeof address.fullName === 'string' ? address.fullName.trim() : '';
    const phone = typeof address.phone === 'string' ? address.phone.trim() : '';
    const street = typeof address.street === 'string' ? address.street.trim() : '';
    const city = typeof address.city === 'string' ? address.city.trim() : '';
    const area = typeof address.area === 'string' ? address.area.trim() : '';
    const postalCode = typeof address.postalCode === 'string' ? address.postalCode.trim() : '';
    const note = typeof address.note === 'string' ? address.note.trim() : '';

    if (!fullName || !phone || !street || !city) {
      res.status(400).json({
        success: false,
        message: 'Shipping address requires fullName, phone, street, and city',
      });
      return;
    }

    const paymentMethod: PaymentMethod =
  body.paymentMethod === 'stripe'
    ? 'stripe'
    : body.paymentMethod === 'sslcommerz'
      ? 'sslcommerz'
      : 'cod';

    let requestedItems: Array<{ productId: string; quantity: number }> = [];
    let usedCart = false;

    if (Array.isArray(body.items) && body.items.length > 0) {
      for (const raw of body.items) {
        const productId = typeof raw?.productId === 'string' ? raw.productId.trim() : '';
        const quantity = Number(raw?.quantity);
        if (!mongoose.Types.ObjectId.isValid(productId) || !Number.isInteger(quantity) || quantity < 1) {
          res.status(400).json({
            success: false,
            message: 'Each item requires a valid productId and positive integer quantity',
          });
          return;
        }
        requestedItems.push({ productId, quantity });
      }
    } else {
      const cart = await Cart.findOne({ userId: req.user.id }).lean();
      if (!cart || cart.items.length === 0) {
        res.status(400).json({ success: false, message: 'Your cart is empty' });
        return;
      }
      requestedItems = cart.items.map((item) => ({
        productId: String(item.product),
        quantity: item.quantity,
      }));
      usedCart = true;
    }

    // ডুপ্লিকেট productId থাকলে মার্জ করে নেওয়া
    const mergedQty = new Map<string, number>();
    for (const item of requestedItems) {
      mergedQty.set(item.productId, (mergedQty.get(item.productId) || 0) + item.quantity);
    }

    const reservedItems: Array<{ product: mongoose.Types.ObjectId; quantity: number }> = [];
    const orderItems: IOrderItem[] = [];
    let subtotal = 0;
    let discount = 0;

    try {
      for (const [productId, quantity] of mergedQty.entries()) {
        const updatedProduct = await Product.findOneAndUpdate(
          { _id: productId, isActive: true, stock: { $gte: quantity } },
          { $inc: { stock: -quantity, soldCount: quantity } },
          { new: true }
        ).lean();

        if (!updatedProduct) {
          const exists = await Product.findById(productId).select('title stock isActive').lean();
          const reason = !exists || !exists.isActive
            ? 'One of the products is no longer available'
            : `Insufficient stock for "${exists.title}" (available: ${exists.stock})`;

          await restoreOrderStock(reservedItems);
          res.status(400).json({ success: false, message: reason });
          return;
        }

        const productObjId = updatedProduct._id as mongoose.Types.ObjectId;
        reservedItems.push({ product: productObjId, quantity });

        const effectivePrice =
          updatedProduct.discountPrice > 0 && updatedProduct.discountPrice < updatedProduct.price
            ? updatedProduct.discountPrice
            : updatedProduct.price;
        const lineTotal = effectivePrice * quantity;

        subtotal += lineTotal;
        discount += (updatedProduct.price - effectivePrice) * quantity;

        orderItems.push({
          product: productObjId,
          storeId: updatedProduct.storeId as mongoose.Types.ObjectId,
          title: updatedProduct.title,
          image: updatedProduct.images[0] || '',
          unit: updatedProduct.unit,
          price: effectivePrice,
          quantity,
          lineTotal,
        });
      }

      const deliveryFee = subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
      const totalAmount = subtotal + deliveryFee;

      const order = await Order.create({
        orderNumber: generateOrderNumber(),
        userId: req.user.id,
        items: orderItems,
        shippingAddress: { fullName, phone, street, city, area, postalCode, note },
        subtotal,
        deliveryFee,
        discount,
        totalAmount,
        paymentMethod,
        paymentStatus: 'pending',
        orderStatus: 'pending',
        statusHistory: [
          {
            status: 'pending',
            note: 'Order placed successfully',
            updatedAt: new Date(),
            updatedBy: req.user.id,
          },
        ],
      });

      if (usedCart) {
        await Cart.findOneAndUpdate({ userId: req.user.id }, { $set: { items: [] } });
      }

      res.status(201).json({
        success: true,
        message: 'Order placed successfully',
        data: order,
      });
    } catch (innerError) {
      await restoreOrderStock(reservedItems);
      throw innerError;
    }
  } catch (error) {
    console.error('createOrder error:', error);
    res.status(500).json({ success: false, message: 'Failed to place order' });
  }
};

// GET /api/v1/orders/my-orders - কাস্টমারের নিজের অর্ডার লিস্ট
export const getMyOrders = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const filter: Record<string, any> = { userId: req.user.id };
    if (typeof req.query.status === 'string' && ALLOWED_ORDER_STATUSES.includes(req.query.status as OrderStatus)) {
      filter.orderStatus = req.query.status;
    }

    const [orders, total] = await Promise.all([
      Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Order.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: orders,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('getMyOrders error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch orders' });
  }
};

// GET /api/v1/orders/store-orders - Store Manager নিজের স্টোরের অর্ডার ও Admin সব অর্ডার দেখবে
export const getStoreOrders = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const filter: Record<string, any> = {};

    if (req.user.role === 'manager') {
      const store = await getManagerStore(req.user.id, req.user.storeId);
      if (!store) {
        res.status(404).json({ success: false, message: 'No store found for this manager' });
        return;
      }
      filter['items.storeId'] = store._id;
    }

    if (typeof req.query.status === 'string' && ALLOWED_ORDER_STATUSES.includes(req.query.status as OrderStatus)) {
      filter.orderStatus = req.query.status;
    }

    const [orders, total] = await Promise.all([
      Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Order.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: orders,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('getStoreOrders error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch store orders' });
  }
};

// GET /api/v1/orders/:id
export const getOrderById = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = String(req.params.id || '').trim();
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: 'Invalid order ID' });
      return;
    }

    const order = await Order.findById(id).lean();
    if (!order) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    const isOwner = order.userId === req.user.id;
    const isAdmin = req.user.role === 'admin';
    let isAssignedManager = false;

    if (req.user.role === 'manager') {
      const store = await getManagerStore(req.user.id, req.user.storeId);
      if (store) {
        isAssignedManager = order.items.some(
          (item) => String(item.storeId) === String(store._id)
        );
      }
    }

    if (!isOwner && !isAdmin && !isAssignedManager) {
      res.status(403).json({ success: false, message: 'Forbidden: Access denied' });
      return;
    }

    res.json({ success: true, data: order });
  } catch (error) {
    console.error('getOrderById error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch order' });
  }
};

// PATCH /api/v1/orders/:id/cancel - কাস্টমার নিজের pending অর্ডার ক্যান্সেল করবে (স্টক ফেরত যাবে)
export const cancelOrder = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = String(req.params.id || '').trim();
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: 'Invalid order ID' });
      return;
    }

    const cancelledOrder = await Order.findOneAndUpdate(
      { _id: id, userId: req.user.id, orderStatus: 'pending' },
      {
        $set: { orderStatus: 'cancelled' },
        $push: {
          statusHistory: {
            status: 'cancelled',
            note: 'Cancelled by customer',
            updatedAt: new Date(),
            updatedBy: req.user.id,
          },
        },
      },
      { new: true }
    );

    if (!cancelledOrder) {
      res.status(400).json({
        success: false,
        message: 'Order not found or cannot be cancelled at this stage',
      });
      return;
    }

    await restoreOrderStock(cancelledOrder.items);
    res.json({
      success: true,
      message: 'Order cancelled and stock restored',
      data: cancelledOrder,
    });
  } catch (error) {
    console.error('cancelOrder error:', error);
    res.status(500).json({ success: false, message: 'Failed to cancel order' });
  }
};

// PATCH /api/v1/orders/:id/status - Manager/Admin অর্ডার স্ট্যাটাস আপডেট করবে
export const updateOrderStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const id = String(req.params.id || '').trim();
    const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
    const note =
      typeof req.body?.note === 'string' && req.body.note.trim()
        ? req.body.note.trim()
        : `Order status changed to ${nextStatus}`;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: 'Invalid order ID' });
      return;
    }

    if (!ALLOWED_ORDER_STATUSES.includes(nextStatus as OrderStatus)) {
      res.status(400).json({ success: false, message: 'Invalid order status value' });
      return;
    }

    const existing = await Order.findById(id).lean();
    if (!existing) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    if (req.user.role === 'manager') {
      const store = await getManagerStore(req.user.id, req.user.storeId);
      const belongsToStore =
        store && existing.items.some((item) => String(item.storeId) === String(store._id));
      if (!belongsToStore) {
        res.status(403).json({
          success: false,
          message: 'Forbidden: You can only manage orders containing your store items',
        });
        return;
      }
    }

    if (existing.orderStatus === 'cancelled' || existing.orderStatus === 'delivered') {
      res.status(400).json({
        success: false,
        message: `Cannot update an order that is already ${existing.orderStatus}`,
      });
      return;
    }

    const updateFields: Record<string, any> = { orderStatus: nextStatus };
    if (nextStatus === 'delivered') {
      updateFields.deliveredAt = new Date();
      if (existing.paymentMethod === 'cod') {
        updateFields.paymentStatus = 'paid';
        updateFields.paidAt = new Date();
      }
    }

    const updatedOrder = await Order.findOneAndUpdate(
      { _id: id, orderStatus: existing.orderStatus },
      {
        $set: updateFields,
        $push: {
          statusHistory: {
            status: nextStatus as OrderStatus,
            note,
            updatedAt: new Date(),
            updatedBy: req.user.id,
          },
        },
      },
      { new: true }
    );

    if (!updatedOrder) {
      res.status(409).json({
        success: false,
        message: 'Order status was changed concurrently. Please retry.',
      });
      return;
    }

    if (nextStatus === 'cancelled') {
      await restoreOrderStock(updatedOrder.items);
    }

    res.json({
      success: true,
      message: 'Order status updated',
      data: updatedOrder,
    });
  } catch (error) {
    console.error('updateOrderStatus error:', error);
    res.status(500).json({ success: false, message: 'Failed to update order status' });
  }
};