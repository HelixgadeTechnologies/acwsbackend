import { Router } from 'express';
import * as paymentController from '../controllers/payment.controller';
import validate from '../middlewares/validate.middleware';
import {
  attendeeBalanceCheckoutSchema,
  attendeeBalanceLookupSchema,
  unifiedBalanceCheckoutSchema,
  unifiedBalanceLookupSchema,
  vendorBalanceCheckoutSchema,
  vendorBalanceLookupSchema,
} from './schemas/payment.schema';

const router = Router();

/**
 * @route   POST /api/v1/payments/vendor-balance/lookup
 * @desc    Look up an existing exhibitor booking's remaining 30% balance
 * @access  Public
 */
router.post(
  '/vendor-balance/lookup',
  validate(vendorBalanceLookupSchema),
  paymentController.lookupVendorBalance
);

/**
 * @route   POST /api/v1/payments/vendor-balance/checkout
 * @desc    Create a Stripe Checkout session to settle a vendor's remaining 30% balance
 * @access  Public
 */
router.post(
  '/vendor-balance/checkout',
  validate(vendorBalanceCheckoutSchema),
  paymentController.createVendorBalanceCheckout
);

/**
 * @route   POST /api/v1/payments/attendee-balance/lookup
 * @desc    Look up an existing attendee ticket booking's remaining 30% balance
 * @access  Public
 */
router.post(
  '/attendee-balance/lookup',
  validate(attendeeBalanceLookupSchema),
  paymentController.lookupAttendeeBalance
);

/**
 * @route   POST /api/v1/payments/attendee-balance/checkout
 * @desc    Create a Stripe Checkout session to settle an attendee's remaining 30% balance
 * @access  Public
 */
router.post(
  '/attendee-balance/checkout',
  validate(attendeeBalanceCheckoutSchema),
  paymentController.createAttendeeBalanceCheckout
);

/**
 * @route   POST /api/v1/payments/balance/lookup
 * @desc    Unified lookup for remaining 30% balance (vendor or attendee)
 * @access  Public
 */
router.post(
  '/balance/lookup',
  validate(unifiedBalanceLookupSchema),
  paymentController.lookupBalance
);

/**
 * @route   POST /api/v1/payments/balance/checkout
 * @desc    Unified Stripe Checkout initiation for remaining 30% balance (vendor or attendee)
 * @access  Public
 */
router.post(
  '/balance/checkout',
  validate(unifiedBalanceCheckoutSchema),
  paymentController.createBalanceCheckout
);

/**
 * @route   GET /api/v1/payments/verify-session/:sessionId
 * @desc    Verify checkout session outcome and retrieve registration pass details
 * @access  Public
 */
router.get('/verify-session/:sessionId', paymentController.verifySession);

/**
 * @route   GET /api/v1/payments/success
 * @desc    Return destination after Stripe checkout payment completion
 * @access  Public
 */
router.get('/success', paymentController.handlePaymentSuccess);

/**
 * @route   GET /api/v1/payments/cancelled
 * @desc    Return destination if user cancels Stripe checkout
 * @access  Public
 */
router.get('/cancelled', paymentController.handlePaymentCancelled);

export default router;

