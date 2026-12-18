import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import Stripe from 'stripe';
import { env } from '../../config/env.ts';
import { Order } from '../order/order.model.ts';
import { Cart } from '../cart/cart.model.ts';

const getStripeClient = (): Stripe | null => {
  const key = (env.STRIPE_SECRET_KEY || '').trim();
  if (!key) return null;
  return new Stripe(key);
};

// POST /api/v1/payments/stripe/create-session
export const createStripeCheckoutSession = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const stripe = getStripeClient();
    if (!stripe) {
      res.status(500).json({
        success: false,
        message: 'STRIPE_SECRET_KEY is missing in server .env file',
      });
      return;
    }

    const orderId =
      typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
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

    if (order.paymentMethod !== 'stripe') {
      res.status(400).json({
        success: false,
        message: 'This order is not set to Stripe payment method',
      });
      return;
    }

    if (order.paymentStatus === 'paid') {
      res.status(400).json({ success: false, message: 'Order is already paid' });
      return;
    }

    if (order.orderStatus === 'cancelled') {
      res.status(400).json({
        success: false,
        message: 'Cannot pay for a cancelled order',
      });
      return;
    }

    if (!Number.isFinite(order.totalAmount) || order.totalAmount <= 0) {
      res.status(400).json({ success: false, message: 'Invalid order total amount' });
      return;
    }

    const rate = env.STRIPE_BDT_TO_USD_RATE > 0 ? env.STRIPE_BDT_TO_USD_RATE : 120;
    const amountInUsdCents = Math.max(
      50,
      Math.round((order.totalAmount / rate) * 100)
    );

    const productSummary = order.items
      .map((item) => item.title)
      .filter(Boolean)
      .join(', ')
      .slice(0, 180);

    const descriptionText = productSummary
      ? `Items: ${productSummary} | Total: BDT ${order.totalAmount.toFixed(2)}`
      : `Total: BDT ${order.totalAmount.toFixed(2)}`;

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      client_reference_id: String(order._id),
      ...(req.user.email ? { customer_email: req.user.email } : {}),
      line_items: [
        {
          price_data: {
            currency: 'usd',
            unit_amount: amountInUsdCents,
            product_data: {
              name: `GreenBasket Order (${order.orderNumber || String(order._id).slice(-6)})`,
              description: descriptionText,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        orderId: String(order._id),
        userId: req.user.id,
        amountBDT: order.totalAmount.toFixed(2),
      },
      success_url: `${env.CLIENT_URL}/success?method=stripe&session_id={CHECKOUT_SESSION_ID}&orderId=${String(order._id)}&amount=${order.totalAmount.toFixed(2)}`,
      cancel_url: `${env.CLIENT_URL}/cancel?method=stripe&orderId=${String(order._id)}`,
    });

    if (!session.url) {
      res.status(400).json({
        success: false,
        message: 'Failed to create Stripe Checkout URL',
      });
      return;
    }

    order.transactionId = session.id;
    await order.save();

    res.json({
      success: true,
      data: {
        gatewayUrl: session.url,
        sessionId: session.id,
        orderId: String(order._id),
        chargedUsd: (amountInUsdCents / 100).toFixed(2),
      },
    });
  } catch (error) {
    console.error('createStripeCheckoutSession error:', error);
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Stripe payment initialization failed';
    res.status(500).json({ success: false, message });
  }
};

// POST /api/v1/payments/stripe/verify
export const verifyStripeSession = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    const stripe = getStripeClient();
    if (!stripe) {
      res.status(500).json({
        success: false,
        message: 'STRIPE_SECRET_KEY is missing in server .env file',
      });
      return;
    }

    const sessionId =
      typeof req.body?.sessionId === 'string'
        ? req.body.sessionId.trim()
        : typeof req.query?.session_id === 'string'
          ? req.query.session_id.trim()
          : '';

    if (!sessionId) {
      res.status(400).json({ success: false, message: 'sessionId is required' });
      return;
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const orderId = session.metadata?.orderId || session.client_reference_id || '';

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      res.status(400).json({
        success: false,
        message: 'Order ID not found in Stripe session metadata',
      });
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

    if (order.paymentMethod !== 'stripe') {
      res.status(400).json({
        success: false,
        message: 'This order is not set to Stripe payment method',
      });
      return;
    }

    if (order.transactionId && order.transactionId !== session.id) {
      res.status(400).json({
        success: false,
        message: 'Stripe session does not match this order',
      });
      return;
    }

    if (session.payment_status !== 'paid') {
      res.status(400).json({
        success: false,
        message: `Payment is not completed (status: ${session.payment_status})`,
      });
      return;
    }

    if (order.paymentStatus !== 'paid') {
      order.paymentStatus = 'paid';
      order.transactionId = session.id;
      order.valId =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent?.id || session.id;
      order.paidAt = new Date();

      if (order.orderStatus === 'pending') {
        order.orderStatus = 'confirmed';
        order.statusHistory.push({
          status: 'confirmed',
          note: `Payment verified via Stripe (session: ${session.id})`,
          updatedAt: new Date(),
          updatedBy: 'stripe',
        });
      }

      await order.save();
      await Cart.findOneAndUpdate({ userId: order.userId }, { $set: { items: [] } });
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
    console.error('verifyStripeSession error:', error);
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Stripe payment verification failed';
    res.status(500).json({ success: false, message });
  }
};

// ---------------- Existing SSLCommerz routes (with demo fallback) ----------------

const isDemoPaymentMode = (): boolean => {
  if (env.SSLCOMMERZ_IS_LIVE) return false;
  const id = (env.SSLCOMMERZ_STORE_ID || '').trim().toLowerCase();
  const pass = (env.SSLCOMMERZ_STORE_PASS || '').trim().toLowerCase();
  return (
    !id ||
    !pass ||
    id === 'demo_store' ||
    pass === 'demo_pass' ||
    id === 'your_store_id' ||
    pass === 'your_store_password'
  );
};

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

export const initSslCommerzPayment = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }

    if (env.SSLCOMMERZ_IS_LIVE && (!env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASS)) {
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

    if (isDemoPaymentMode()) {
      order.paymentStatus = 'paid';
      order.valId = `DEMO-VAL-${Date.now()}`;
      order.paidAt = new Date();
      if (order.orderStatus === 'pending') {
        order.orderStatus = 'confirmed';
        order.statusHistory.push({
          status: 'confirmed',
          note: `Demo payment completed (tranId: ${tranId})`,
          updatedAt: new Date(),
          updatedBy: 'sslcommerz-demo',
        });
      }
      await order.save();
      await Cart.findOneAndUpdate({ userId: order.userId }, { $set: { items: [] } });

      res.json({
        success: true,
        data: {
          gatewayUrl: `${env.CLIENT_URL}/success?tran_id=${encodeURIComponent(tranId)}&orderId=${String(order._id)}&amount=${order.totalAmount.toFixed(2)}&mode=demo`,
          transactionId: tranId,
          orderId: String(order._id),
          demo: true,
        },
      });
      return;
    }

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

export const handleSslSuccess = async (req: Request, res: Response): Promise<void> => {
  const tranId = extractCallbackParam(req, 'tran_id');
  const valId = extractCallbackParam(req, 'val_id');

  try {
    if (!tranId) {
      res.redirect(`${env.CLIENT_URL}/fail`);
      return;
    }

    const order = await Order.findOne({ transactionId: tranId });
    if (!order) {
      res.redirect(`${env.CLIENT_URL}/fail?tran_id=${encodeURIComponent(tranId)}`);
      return;
    }

    if (order.paymentStatus !== 'paid') {
      const isValid = await verifyWithSslCommerz(valId, tranId, order.totalAmount);
      if (!isValid) {
        order.paymentStatus = 'failed';
        await order.save();
        res.redirect(`${env.CLIENT_URL}/fail?tran_id=${encodeURIComponent(tranId)}&orderId=${String(order._id)}`);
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
      `${env.CLIENT_URL}/success?tran_id=${encodeURIComponent(tranId)}&orderId=${String(order._id)}&amount=${order.totalAmount.toFixed(2)}`
    );
  } catch (error) {
    console.error('handleSslSuccess error:', error);
    res.redirect(`${env.CLIENT_URL}/fail?tran_id=${encodeURIComponent(tranId)}`);
  }
};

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
  res.redirect(`${env.CLIENT_URL}/fail?tran_id=${encodeURIComponent(tranId)}`);
};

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
  res.redirect(`${env.CLIENT_URL}/cancel?tran_id=${encodeURIComponent(tranId)}`);
};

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