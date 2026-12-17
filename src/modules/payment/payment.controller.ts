import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { env } from '../../config/env.ts';
import { Order } from '../order/order.model.ts';
import { Cart } from '../cart/cart.model.ts';

const getSslUrls = () => {
  const base = env.SSLCOMMERZ_IS_LIVE
    ? 'https://securepay.sslcommerz.com'
    : 'https://sandbox.sslcommerz.com';
  return {
    initUrl: `${base}/gwprocess/v4/api.php`,
    validationUrl: `${base}/validator/api/validationserverAPI.php`,
  };
};

const extractCallbackParam = (req: Request, key: string): string => {
  const bodyVal = (req.body as Record<string, unknown> | undefined)?.[key];
  const queryVal = req.query?.[key];
  const val = bodyVal ?? queryVal;
  return typeof val === 'string' ? val.trim() : '';
};

const verifyWithSslCommerz = async (
  valId: string,
  expectedTranId: string,
  expectedAmount: number
): Promise<boolean> => {
  if (!valId || !env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASS) {
    return false;
  }

  const { validationUrl } = getSslUrls();
  const params = new URLSearchParams({
    val_id: valId,
    store_id: env.SSLCOMMERZ_STORE_ID,
    store_passwd: env.SSLCOMMERZ_STORE_PASS,
    format: 'json',
  });

  const response = await fetch(`${validationUrl}?${params.toString()}`);
  if (!response.ok) return false;

  const data = (await response.json()) as {
    status?: string;
    tran_id?: string;
    amount?: string;
  };

  const validStatus = data.status === 'VALID' || data.status === 'VALIDATED';
  const paidAmount = Number(data.amount);
  const amountMatches = Number.isFinite(paidAmount) && paidAmount + 0.01 >= expectedAmount;
  const tranMatches = data.tran_id === expectedTranId;

  return validStatus && amountMatches && tranMatches;
};

// POST /api/v1/payments/sslcommerz/init - SSLCommerz পেমেন্ট সেশন তৈরি
export const initSslCommerzPayment = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (!env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASS) {
      res.status(500).json({
        success: false,
        message: 'SSLCommerz credentials are missing in server .env file',
      });
      return;
    }

    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      res.status(400).json({ success: false, message: 'Valid orderId is required' });
      return;
    }

    const order = await Order.findById(orderId);
    if (!order) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    if (order.userId !== req.user.id && req.user.role !== 'admin') {
      res.status(403).json({ success: false, message: 'Forbidden: Not your order' });
      return;
    }

    if (order.paymentMethod !== 'sslcommerz') {
      res.status(400).json({
        success: false,
        message: 'This order is not set to SSLCommerz payment method',
      });
      return;
    }

    if (order.paymentStatus === 'paid') {
      res.status(400).json({ success: false, message: 'Order is already paid' });
      return;
    }

    if (order.orderStatus === 'cancelled') {
      res.status(400).json({ success: false, message: 'Cannot pay for a cancelled order' });
      return;
    }

    const tranId = `GB-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    order.transactionId = tranId;
    await order.save();

    const productSummary = order.items
      .map((item) => item.title)
      .join(', ')
      .slice(0, 200);

    const payload = new URLSearchParams({
      store_id: env.SSLCOMMERZ_STORE_ID,
      store_passwd: env.SSLCOMMERZ_STORE_PASS,
      total_amount: String(order.totalAmount.toFixed(2)),
      currency: 'BDT',
      tran_id: tranId,
      success_url: `${env.SERVER_URL}/api/v1/payments/sslcommerz/success`,
      fail_url: `${env.SERVER_URL}/api/v1/payments/sslcommerz/fail`,
      cancel_url: `${env.SERVER_URL}/api/v1/payments/sslcommerz/cancel`,
      ipn_url: `${env.SERVER_URL}/api/v1/payments/sslcommerz/ipn`,
      shipping_method: 'YES',
      product_name: productSummary || 'GreenBasket Grocery Order',
      product_category: 'Groceries',
      product_profile: 'general',
      cus_name: order.shippingAddress.fullName,
      cus_email: req.user.email,
      cus_add1: order.shippingAddress.street,
      cus_city: order.shippingAddress.city,
      cus_postcode: order.shippingAddress.postalCode || '1200',
      cus_country: 'Bangladesh',
      cus_phone: order.shippingAddress.phone,
      ship_name: order.shippingAddress.fullName,
      ship_add1: order.shippingAddress.street,
      ship_city: order.shippingAddress.city,
      ship_postcode: order.shippingAddress.postalCode || '1200',
      ship_country: 'Bangladesh',
    });

    const { initUrl } = getSslUrls();
    const response = await fetch(initUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: payload.toString(),
    });

    const data = (await response.json()) as {
      status?: string;
      GatewayPageURL?: string;
      failedreason?: string;
    };

    if (data.status !== 'SUCCESS' || !data.GatewayPageURL) {
      res.status(400).json({
        success: false,
        message: data.failedreason || 'Failed to initiate SSLCommerz payment session',
      });
      return;
    }

    res.json({
      success: true,
      data: {
        gatewayUrl: data.GatewayPageURL,
        transactionId: tranId,
        orderId: String(order._id),
      },
    });
  } catch (error) {
    console.error('initSslCommerzPayment error:', error);
    res.status(500).json({ success: false, message: 'Payment initialization failed' });
  }
};

// POST /api/v1/payments/sslcommerz/success
export const handleSslSuccess = async (req: Request, res: Response): Promise<void> => {
  const tranId = extractCallbackParam(req, 'tran_id');
  const valId = extractCallbackParam(req, 'val_id');

  try {
    if (!tranId) {
      res.redirect(`${env.CLIENT_URL}/payment/fail`);
      return;
    }

    const order = await Order.findOne({ transactionId: tranId });
    if (!order) {
      res.redirect(`${env.CLIENT_URL}/payment/fail?tranId=${encodeURIComponent(tranId)}`);
      return;
    }

    if (order.paymentStatus !== 'paid') {
      const isValid = await verifyWithSslCommerz(valId, tranId, order.totalAmount);
      if (!isValid) {
        order.paymentStatus = 'failed';
        await order.save();
        res.redirect(`${env.CLIENT_URL}/payment/fail?tranId=${encodeURIComponent(tranId)}`);
        return;
      }

      order.paymentStatus = 'paid';
      order.valId = valId;
      order.paidAt = new Date();
      if (order.orderStatus === 'pending') {
        order.orderStatus = 'confirmed';
        order.statusHistory.push({
          status: 'confirmed',
          note: `Payment verified via SSLCommerz (tranId: ${tranId})`,
          updatedAt: new Date(),
          updatedBy: 'sslcommerz',
        });
      }
      await order.save();
      await Cart.findOneAndUpdate({ userId: order.userId }, { $set: { items: [] } });
    }

    res.redirect(
      `${env.CLIENT_URL}/payment/success?tranId=${encodeURIComponent(tranId)}&orderId=${String(order._id)}`
    );
  } catch (error) {
    console.error('handleSslSuccess error:', error);
    res.redirect(`${env.CLIENT_URL}/payment/fail?tranId=${encodeURIComponent(tranId)}`);
  }
};

// POST /api/v1/payments/sslcommerz/fail
export const handleSslFail = async (req: Request, res: Response): Promise<void> => {
  const tranId = extractCallbackParam(req, 'tran_id');
  try {
    if (tranId) {
      await Order.findOneAndUpdate(
        { transactionId: tranId, paymentStatus: { $ne: 'paid' } },
        { $set: { paymentStatus: 'failed' } }
      );
    }
  } catch (error) {
    console.error('handleSslFail error:', error);
  }
  res.redirect(`${env.CLIENT_URL}/payment/fail?tranId=${encodeURIComponent(tranId)}`);
};

// POST /api/v1/payments/sslcommerz/cancel
export const handleSslCancel = async (req: Request, res: Response): Promise<void> => {
  const tranId = extractCallbackParam(req, 'tran_id');
  try {
    if (tranId) {
      await Order.findOneAndUpdate(
        { transactionId: tranId, paymentStatus: { $ne: 'paid' } },
        { $set: { paymentStatus: 'cancelled' } }
      );
    }
  } catch (error) {
    console.error('handleSslCancel error:', error);
  }
  res.redirect(`${env.CLIENT_URL}/payment/cancel?tranId=${encodeURIComponent(tranId)}`);
};

// POST /api/v1/payments/sslcommerz/ipn
export const handleSslIpn = async (req: Request, res: Response): Promise<void> => {
  try {
    const tranId = extractCallbackParam(req, 'tran_id');
    const valId = extractCallbackParam(req, 'val_id');

    if (!tranId || !valId) {
      res.status(400).json({ success: false, message: 'Missing IPN parameters' });
      return;
    }

    const order = await Order.findOne({ transactionId: tranId });
    if (!order) {
      res.status(404).json({ success: false, message: 'Order not found' });
      return;
    }

    if (order.paymentStatus === 'paid') {
      res.json({ success: true, message: 'Already verified' });
      return;
    }

    const isValid = await verifyWithSslCommerz(valId, tranId, order.totalAmount);
    if (!isValid) {
      res.status(400).json({ success: false, message: 'IPN validation failed' });
      return;
    }

    order.paymentStatus = 'paid';
    order.valId = valId;
    order.paidAt = new Date();
    if (order.orderStatus === 'pending') {
      order.orderStatus = 'confirmed';
      order.statusHistory.push({
        status: 'confirmed',
        note: `Payment confirmed via SSLCommerz IPN (tranId: ${tranId})`,
        updatedAt: new Date(),
        updatedBy: 'sslcommerz-ipn',
      });
    }
    await order.save();

    res.json({ success: true, message: 'IPN processed successfully' });
  } catch (error) {
    console.error('handleSslIpn error:', error);
    res.status(500).json({ success: false, message: 'IPN processing error' });
  }
};

// GET /api/v1/payments/status/:tranId
export const getPaymentStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const tranId = String(req.params.tranId || '').trim();
    if (!tranId) {
      res.status(400).json({ success: false, message: 'Transaction ID is required' });
      return;
    }

    const order = await Order.findOne({ transactionId: tranId }).lean();
    if (!order) {
      res.status(404).json({ success: false, message: 'Transaction not found' });
      return;
    }

    if (order.userId !== req.user.id && req.user.role !== 'admin') {
      res.status(403).json({ success: false, message: 'Forbidden' });
      return;
    }

    res.json({
      success: true,
      data: {
        orderId: String(order._id),
        orderNumber: order.orderNumber,
        transactionId: order.transactionId,
        paymentStatus: order.paymentStatus,
        orderStatus: order.orderStatus,
        totalAmount: order.totalAmount,
        paidAt: order.paidAt,
      },
    });
  } catch (error) {
    console.error('getPaymentStatus error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch payment status' });
  }
};