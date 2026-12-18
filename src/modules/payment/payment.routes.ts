import { Router } from 'express';
import {
  createStripeCheckoutSession,
  verifyStripeSession,
  initSslCommerzPayment,
  handleSslSuccess,
  handleSslFail,
  handleSslCancel,
  handleSslIpn,
  getPaymentStatus,
} from './payment.controller.ts';
import { protect } from '../../middlewares/auth.middleware.ts';

const router = Router();

router.post('/stripe/create-session', protect, createStripeCheckoutSession);
router.post('/stripe/verify', protect, verifyStripeSession);

router.post('/sslcommerz/init', protect, initSslCommerzPayment);
router.post('/sslcommerz/success', handleSslSuccess);
router.post('/sslcommerz/fail', handleSslFail);
router.post('/sslcommerz/cancel', handleSslCancel);
router.post('/sslcommerz/ipn', handleSslIpn);
router.get('/status/:tranId', protect, getPaymentStatus);

export default router;