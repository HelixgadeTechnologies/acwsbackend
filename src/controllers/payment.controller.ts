import { Request, Response } from 'express';
import Stripe from 'stripe';
import env from '../config/env';
import * as stripeService from '../services/stripe.service';
import * as attendeeService from '../services/attendee.service';
import * as vendorService from '../services/vendor.service';
import Attendee from '../models/attendee.model';
import Vendor from '../models/vendor.model';
import { IAttendee } from '../interfaces/attendee.interface';
import { IVendor } from '../interfaces/vendor.interface';
import PendingRegistration from '../models/pendingRegistration.model';
import asyncHandler from '../utils/asyncHandler';
import ApiResponse from '../utils/ApiResponse';
import ApiError from '../utils/ApiError';
import { resolveFrontendUrl } from '../utils/url.util';
import logger from '../utils/logger';

/**
 * POST /api/v1/payments/webhook
 * Stripe Webhook Handler for asynchronous payment fulfillment.
 * NOTE: Records are inserted into the permanent database ONLY upon successful payment.
 */
export const handleWebhook = async (req: Request, res: Response): Promise<void> => {
  const sig = req.headers['stripe-signature'];

  let event: Stripe.Event;
  try {
    event = stripeService.constructWebhookEvent(req.body, sig);
  } catch (err: any) {
    logger.warn(`Stripe Webhook Signature Error: ${err.message}`);
    res.status(400).send(`Webhook Error: ${err.message}`);
    return;
  }

  logger.info(`Received Stripe webhook event: ${event.type} [${event.id}]`);

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      const metadata = session.metadata || {};
      const regType = metadata.type;
      const refCode = metadata.refCode;
      const paymentIntentId =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : (session.payment_intent as any)?.id || null;
      const amountPaid = session.amount_total ? session.amount_total / 100 : undefined;

      if (regType === 'attendee_balance') {
        const attendee = await attendeeService.finalizeAttendeeBalancePayment(
          session.id,
          paymentIntentId,
          amountPaid,
          refCode
        );

        if (attendee) {
          logger.info(
            `30% balance completed. Attendee settled in full: ${attendee.fullName} (${attendee.refCode})`
          );
        } else {
          logger.warn(`No matching attendee found for balance session ${session.id}`);
        }
      } else if (regType === 'attendee') {
        const paymentStage = metadata.paymentStage;
        const attendee = await attendeeService.finalizeAttendeeRegistration(
          session.id,
          paymentIntentId,
          amountPaid,
          refCode,
          paymentStage
        );

        if (attendee) {
          logger.info(
            `Payment completed (${attendee.paymentStatus}). Stored Attendee in database: ${attendee.fullName} (${attendee.refCode})`
          );
        } else {
          logger.warn(`No pending attendee registration found for session ${session.id}`);
        }
      } else if (regType === 'vendor_balance') {
        const vendor = await vendorService.finalizeVendorBalancePayment(
          session.id,
          paymentIntentId,
          amountPaid,
          refCode
        );

        if (vendor) {
          logger.info(
            `30% balance completed. Vendor settled in full: ${vendor.businessName} (${vendor.refCode})`
          );
        } else {
          logger.warn(`No matching vendor found for balance session ${session.id}`);
        }
      } else if (regType === 'vendor') {
        const paymentStage = metadata.paymentStage;
        const vendor = await vendorService.finalizeVendorRegistration(
          session.id,
          paymentIntentId,
          amountPaid,
          refCode,
          paymentStage
        );

        if (vendor) {
          logger.info(
            `Payment completed (${vendor.paymentStatus}). Stored Vendor in database: ${vendor.businessName} (${vendor.refCode})`
          );
        } else {
          logger.warn(`No pending vendor registration found for session ${session.id}`);
        }
      }
      break;
    }

    case 'checkout.session.expired': {
      const session = event.data.object as Stripe.Checkout.Session;
      const metadata = session.metadata || {};
      const refCode = metadata.refCode;

      if (refCode) {
        await PendingRegistration.deleteOne({ refCode });
        logger.info(`Checkout session expired. Removed pending draft for refCode: ${refCode}`);
      }
      break;
    }

    default:
      logger.debug(`Unhandled Stripe event type: ${event.type}`);
  }

  res.status(200).json({ received: true });
};

const findAttendeeBySessionId = async (sessionId: string): Promise<IAttendee | null> => {
  return Attendee.findOne({
    $or: [
      { stripeSessionId: sessionId },
      { depositStripeSessionId: sessionId },
      { balanceStripeSessionId: sessionId },
    ],
  });
};

const formatAttendeeVerificationData = (
  attendee: IAttendee,
  websiteUrl?: string,
  sessionId?: string
) => {
  const isBalanceSession = Boolean(sessionId && attendee.balanceStripeSessionId === sessionId);
  const paymentOption = isBalanceSession
    ? 'balance_30'
    : attendee.paymentStatus === 'deposit_paid'
    ? 'deposit_70'
    : 'full_100';
  const totalAmount = attendee.totalTicketAmount || attendee.pricePaid || 0;
  const settledNow = isBalanceSession
    ? Math.max(0, Number((totalAmount - (attendee.depositAmount || 0)).toFixed(2)))
    : attendee.pricePaid;

  return {
    type: 'attendee',
    refCode: attendee.refCode,
    fullName: attendee.fullName,
    email: attendee.email,
    ticketType: attendee.ticketType,
    paymentStatus: attendee.paymentStatus,
    paymentPlan: attendee.paymentPlan || 'full',
    paymentOption,
    totalTicketAmount: totalAmount,
    fullPriceInPence: Math.round(totalAmount * 100),
    amountPaidInPence: Math.round((settledNow || 0) * 100),
    fastTrackPass: attendee.fastTrackPass,
    pricePaid: attendee.pricePaid,
    balanceAmount: attendee.balanceAmount || 0,
    balanceDueDate: attendee.balanceDueDate
      ? attendee.balanceDueDate.toISOString().split('T')[0]
      : null,
    qrCode: attendee.qrCode,
    publicPassUrl: attendee.publicPassUrl,
    ...(websiteUrl ? { websiteUrl } : {}),
  };
};

const resolveAttendeeFromSession = async (sessionId: string): Promise<IAttendee | null> => {
  const existing = await findAttendeeBySessionId(sessionId);

  if (existing) {
    if (existing.balanceStripeSessionId === sessionId && existing.paymentStatus !== 'paid') {
      if (sessionId.startsWith('mock_session_att_bal_')) {
        return attendeeService.finalizeAttendeeBalancePayment(sessionId);
      }
      const stripeSession = await stripeService.retrieveCheckoutSession(sessionId);
      if (stripeSession && stripeSession.payment_status === 'paid') {
        const paymentIntentId =
          typeof stripeSession.payment_intent === 'string'
            ? stripeSession.payment_intent
            : null;
        const amountPaid = stripeSession.amount_total
          ? stripeSession.amount_total / 100
          : undefined;
        return attendeeService.finalizeAttendeeBalancePayment(
          sessionId,
          paymentIntentId,
          amountPaid,
          stripeSession.metadata?.refCode || existing.refCode
        );
      }
      return null;
    }

    return existing;
  }

  if (sessionId.startsWith('mock_session_att_bal_')) {
    return attendeeService.finalizeAttendeeBalancePayment(sessionId);
  }

  if (sessionId.startsWith('mock_session_att_')) {
    const mockStage = sessionId.includes('_dep_') ? 'deposit_70' : 'full';
    return attendeeService.finalizeAttendeeRegistration(
      sessionId,
      null,
      undefined,
      undefined,
      mockStage
    );
  }

  return null;
};

const findVendorBySessionId = async (sessionId: string): Promise<IVendor | null> => {
  return Vendor.findOne({
    $or: [
      { stripeSessionId: sessionId },
      { depositStripeSessionId: sessionId },
      { balanceStripeSessionId: sessionId },
    ],
  });
};

const formatVendorVerificationData = (
  vendor: IVendor,
  websiteUrl?: string,
  sessionId?: string
) => {
  const isBalanceSession = Boolean(sessionId && vendor.balanceStripeSessionId === sessionId);
  const paymentOption = isBalanceSession
    ? 'balance_30'
    : vendor.paymentStatus === 'deposit_paid'
    ? 'deposit_70'
    : 'full_100';
  const totalAmount = vendor.totalPackageAmount || vendor.pricePaid || 0;
  const settledNow = isBalanceSession
    ? Math.max(0, Number((totalAmount - (vendor.depositAmount || 0)).toFixed(2)))
    : vendor.pricePaid;

  return {
    type: 'vendor',
    refCode: vendor.refCode,
    businessName: vendor.businessName,
    email: vendor.email,
    paymentTier: vendor.paymentTier,
    paymentStatus: vendor.paymentStatus,
    paymentPlan: vendor.paymentPlan || 'full',
    paymentOption,
    totalPackageAmount: totalAmount,
    fullPriceInPence: Math.round(totalAmount * 100),
    amountPaidInPence: Math.round((settledNow || 0) * 100),
    status: vendor.status,
    pricePaid: vendor.pricePaid,
    balanceAmount: vendor.balanceAmount || 0,
    balanceDueDate: vendor.balanceDueDate
      ? vendor.balanceDueDate.toISOString().split('T')[0]
      : null,
    qrCode: vendor.qrCode,
    publicProfileUrl: vendor.publicProfileUrl,
    ...(websiteUrl ? { websiteUrl } : {}),
  };
};

const resolveVendorFromSession = async (sessionId: string): Promise<IVendor | null> => {
  const existing = await findVendorBySessionId(sessionId);

  if (existing) {
    // If this is a newly created 30% balance session that has not yet finalized, check Stripe/mock completion
    if (existing.balanceStripeSessionId === sessionId && existing.paymentStatus !== 'paid') {
      if (sessionId.startsWith('mock_session_vnd_bal_')) {
        return vendorService.finalizeVendorBalancePayment(sessionId);
      }
      const stripeSession = await stripeService.retrieveCheckoutSession(sessionId);
      if (stripeSession && stripeSession.payment_status === 'paid') {
        const paymentIntentId =
          typeof stripeSession.payment_intent === 'string'
            ? stripeSession.payment_intent
            : null;
        const amountPaid = stripeSession.amount_total
          ? stripeSession.amount_total / 100
          : undefined;
        return vendorService.finalizeVendorBalancePayment(
          sessionId,
          paymentIntentId,
          amountPaid,
          stripeSession.metadata?.refCode || existing.refCode
        );
      }
      return null;
    }

    return existing;
  }

  if (sessionId.startsWith('mock_session_vnd_bal_')) {
    return vendorService.finalizeVendorBalancePayment(sessionId);
  }

  if (sessionId.startsWith('mock_session_vnd_')) {
    const mockStage = sessionId.includes('_dep_') ? 'deposit_70' : 'full';
    return vendorService.finalizeVendorRegistration(
      sessionId,
      null,
      undefined,
      undefined,
      mockStage
    );
  }

  return null;
};

/**
 * POST /api/v1/payments/vendor-balance/lookup
 * Checks remaining 30% balance status for an existing exhibitor booking
 */
export const lookupVendorBalance = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { refCode, email } = req.body;
    const summary = await vendorService.lookupVendorBalance(refCode, email);
    res
      .status(200)
      .json(new ApiResponse(200, summary, 'Exhibitor balance details retrieved successfully'));
  }
);

/**
 * POST /api/v1/payments/vendor-balance/checkout
 * Creates a Stripe Checkout session to settle a vendor's remaining 30% balance
 */
export const createVendorBalanceCheckout = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { refCode, email } = req.body;
    const frontendUrl = resolveFrontendUrl(req);
    const result = await vendorService.initiateVendorBalancePayment({
      refCode,
      email,
      frontendUrl,
    });
    res
      .status(200)
      .json(
        new ApiResponse(
          200,
          result,
          `30% remaining balance checkout initiated (£${result.balanceAmount} due). Ref: ${result.refCode}`
        )
      );
  }
);

/**
 * POST /api/v1/payments/attendee-balance/lookup
 */
export const lookupAttendeeBalance = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { refCode, email } = req.body;
    const summary = await attendeeService.lookupAttendeeBalance(refCode, email);
    res
      .status(200)
      .json(new ApiResponse(200, summary, 'Attendee balance details retrieved successfully'));
  }
);

/**
 * POST /api/v1/payments/attendee-balance/checkout
 */
export const createAttendeeBalanceCheckout = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { refCode, email } = req.body;
    const frontendUrl = resolveFrontendUrl(req);
    const result = await attendeeService.initiateAttendeeBalancePayment({
      refCode,
      email,
      frontendUrl,
    });
    res
      .status(200)
      .json(
        new ApiResponse(
          200,
          result,
          `30% remaining ticket balance checkout initiated (£${result.balanceAmount} due). Ref: ${result.refCode}`
        )
      );
  }
);

const inferBalanceContext = (context?: string, refCode?: string): 'vendor' | 'attendee' | null => {
  if (context === 'vendor' || context === 'attendee') return context;
  const upper = (refCode || '').toUpperCase().trim();
  if (upper.includes('-VND-')) return 'vendor';
  if (upper.includes('-ATT-')) return 'attendee';
  return null;
};

/**
 * POST /api/v1/payments/balance/lookup
 * Unified 30% balance lookup supporting both vendor and attendee bookings
 */
export const lookupBalance = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { context, refCode, email } = req.body;
    const inferred = inferBalanceContext(context, refCode);

    if (inferred === 'vendor') {
      const summary = await vendorService.lookupVendorBalance(refCode, email);
      res.status(200).json(new ApiResponse(200, { context: 'vendor', ...summary }, 'Balance details retrieved'));
      return;
    }
    if (inferred === 'attendee') {
      const summary = await attendeeService.lookupAttendeeBalance(refCode, email);
      res.status(200).json(new ApiResponse(200, { context: 'attendee', ...summary }, 'Balance details retrieved'));
      return;
    }

    try {
      const summary = await vendorService.lookupVendorBalance(refCode, email);
      res.status(200).json(new ApiResponse(200, { context: 'vendor', ...summary }, 'Balance details retrieved'));
    } catch {
      const summary = await attendeeService.lookupAttendeeBalance(refCode, email);
      res.status(200).json(new ApiResponse(200, { context: 'attendee', ...summary }, 'Balance details retrieved'));
    }
  }
);

/**
 * POST /api/v1/payments/balance/checkout
 * Unified 30% balance Stripe Checkout supporting both vendor and attendee bookings
 */
export const createBalanceCheckout = asyncHandler(
  async (req: Request, res: Response): Promise<void> => {
    const { context, refCode, email } = req.body;
    const frontendUrl = resolveFrontendUrl(req);
    const inferred = inferBalanceContext(context, refCode);

    if (inferred === 'vendor') {
      const result = await vendorService.initiateVendorBalancePayment({ refCode, email, frontendUrl });
      res.status(200).json(new ApiResponse(200, { context: 'vendor', ...result }, `30% balance checkout initiated (£${result.balanceAmount})`));
      return;
    }
    if (inferred === 'attendee') {
      const result = await attendeeService.initiateAttendeeBalancePayment({ refCode, email, frontendUrl });
      res.status(200).json(new ApiResponse(200, { context: 'attendee', ...result }, `30% balance checkout initiated (£${result.balanceAmount})`));
      return;
    }

    try {
      const result = await vendorService.initiateVendorBalancePayment({ refCode, email, frontendUrl });
      res.status(200).json(new ApiResponse(200, { context: 'vendor', ...result }, `30% balance checkout initiated (£${result.balanceAmount})`));
    } catch {
      const result = await attendeeService.initiateAttendeeBalancePayment({ refCode, email, frontendUrl });
      res.status(200).json(new ApiResponse(200, { context: 'attendee', ...result }, `30% balance checkout initiated (£${result.balanceAmount})`));
    }
  }
);

/**
 * GET /api/v1/payments/verify-session/:sessionId
 * Allows the frontend return page to verify checkout session status and display passes.
 * If webhook has not yet processed the session, this finalizes and inserts the record into DB immediately.
 */
export const verifySession = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const { sessionId } = req.params;

  if (!sessionId) {
    throw new ApiError(400, 'Session ID is required');
  }

  // 1. Check if Attendee (initial full/deposit or balance session) is stored or ready to finalize
  let attendee: IAttendee | null = await resolveAttendeeFromSession(sessionId);
  if (attendee) {
    const msg =
      attendee.paymentStatus === 'deposit_paid'
        ? 'Attendee 70% deposit verified and pass reserved'
        : 'Attendee payment verified and pass confirmed';
    res.status(200).json(new ApiResponse(200, formatAttendeeVerificationData(attendee, undefined, sessionId), msg));
    return;
  }

  // 2. Check if Vendor (initial full/deposit or balance session) is stored or ready to finalize
  let vendor: IVendor | null = await resolveVendorFromSession(sessionId);
  if (vendor) {
    const msg =
      vendor.paymentStatus === 'deposit_paid'
        ? 'Vendor 70% deposit verified and booking secured'
        : 'Vendor payment verified and profile confirmed';
    res.status(200).json(new ApiResponse(200, formatVendorVerificationData(vendor, undefined, sessionId), msg));
    return;
  }

  // 3. Retrieve live session from Stripe and finalize if paid
  const stripeSession = await stripeService.retrieveCheckoutSession(sessionId);
  if (stripeSession && stripeSession.payment_status === 'paid') {
    const regType = stripeSession.metadata?.type;
    const refCode = stripeSession.metadata?.refCode;
    const paymentStage = stripeSession.metadata?.paymentStage;
    const paymentIntentId =
      typeof stripeSession.payment_intent === 'string'
        ? stripeSession.payment_intent
        : null;
    const amountPaid = stripeSession.amount_total
      ? stripeSession.amount_total / 100
      : undefined;

    if (regType === 'attendee_balance') {
      attendee = await attendeeService.finalizeAttendeeBalancePayment(
        sessionId,
        paymentIntentId,
        amountPaid,
        refCode
      );
      if (attendee) {
        res.status(200).json(
          new ApiResponse(
            200,
            formatAttendeeVerificationData(attendee, undefined, sessionId),
            'Attendee 30% remaining balance verified and pass paid in full'
          )
        );
        return;
      }
    } else if (regType === 'attendee') {
      attendee = await attendeeService.finalizeAttendeeRegistration(
        sessionId,
        paymentIntentId,
        amountPaid,
        refCode,
        paymentStage
      );
      if (attendee) {
        const msg =
          attendee.paymentStatus === 'deposit_paid'
            ? 'Attendee 70% deposit verified and pass reserved'
            : 'Attendee payment verified and pass confirmed';
        res.status(200).json(
          new ApiResponse(200, formatAttendeeVerificationData(attendee, undefined, sessionId), msg)
        );
        return;
      }
    } else if (regType === 'vendor_balance') {
      vendor = await vendorService.finalizeVendorBalancePayment(
        sessionId,
        paymentIntentId,
        amountPaid,
        refCode
      );
      if (vendor) {
        res
          .status(200)
          .json(
            new ApiResponse(
              200,
              formatVendorVerificationData(vendor, undefined, sessionId),
              'Vendor 30% remaining balance verified and booking paid in full'
            )
          );
        return;
      }
    } else if (regType === 'vendor') {
      vendor = await vendorService.finalizeVendorRegistration(
        sessionId,
        paymentIntentId,
        amountPaid,
        refCode,
        paymentStage
      );
      if (vendor) {
        const msg =
          vendor.paymentStatus === 'deposit_paid'
            ? 'Vendor 70% deposit verified and booking secured'
            : 'Vendor payment verified and profile confirmed';
        res.status(200).json(new ApiResponse(200, formatVendorVerificationData(vendor, undefined, sessionId), msg));
        return;
      }
    }
  }

  throw new ApiError(404, `No completed registration found matching checkout session ${sessionId}`);
});

const renderSuccessHtml = (data: {
  name: string;
  refCode: string;
  tierOrTicket: string;
  pricePaid?: number;
  totalPackageAmount?: number;
  balanceAmount?: number;
  balanceDueDate?: string | null;
  paymentStatus?: string;
  qrCode?: string;
  passUrl?: string;
  type: 'attendee' | 'vendor';
  websiteUrl: string;
}): string => {
  const isDepositOnly = data.paymentStatus === 'deposit_paid';
  const headingTitle = isDepositOnly ? '70% Deposit Confirmed!' : 'Payment Successful!';
  const headingSubtitle = isDepositOnly
    ? `Your exhibitor booking is secured. Remaining 30% balance due by ${data.balanceDueDate || '14 Feb 2027'}.`
    : 'Your official registration is confirmed and saved';
  const statusDisplay = isDepositOnly
    ? '70% Deposit Paid'
    : 'Confirmed & Paid';
  const statusColor = isDepositOnly ? '#f59e0b' : '#10b981';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <title>Payment Successful • ACWS 2027</title>
  <meta name="theme-color" content="#0d0f14" />
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700;800&family=Montserrat:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
    body {
      background-color: #0d0f14;
      background-image: 
        radial-gradient(circle at 50% 0%, rgba(212, 175, 55, 0.18) 0%, transparent 60%),
        radial-gradient(circle at 100% 100%, rgba(30, 34, 45, 0.45) 0%, transparent 50%);
      color: #f0f0f2;
      font-family: 'Montserrat', sans-serif;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
    }
    .card {
      width: 100%;
      max-width: 480px;
      background: #141720;
      border: 1px solid rgba(212, 175, 55, 0.35);
      border-radius: 24px;
      overflow: hidden;
      box-shadow: 0 25px 60px rgba(0, 0, 0, 0.7), 0 0 40px rgba(212, 175, 55, 0.1);
      position: relative;
      text-align: center;
    }
    .card::before {
      content: '';
      position: absolute;
      top: 0; left: 0; right: 0; height: 5px;
      background: linear-gradient(90deg, #bfa15f, #e6ca65, #d4af37, #9b7c2b);
    }
    .header {
      padding: 32px 24px 20px;
      border-bottom: 1px dashed rgba(212, 175, 55, 0.22);
    }
    .success-icon {
      width: 64px;
      height: 64px;
      margin: 0 auto 16px;
      border-radius: 50%;
      background: rgba(16, 185, 129, 0.15);
      border: 2px solid #10b981;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #10b981;
      font-size: 32px;
      box-shadow: 0 0 25px rgba(16, 185, 129, 0.35);
    }
    .event-badge {
      font-size: 11px;
      letter-spacing: 2px;
      text-transform: uppercase;
      color: #d4af37;
      font-weight: 700;
      margin-bottom: 6px;
    }
    .title {
      font-family: 'Cinzel', serif;
      font-size: 26px;
      color: #ffffff;
      font-weight: 700;
      letter-spacing: 0.5px;
    }
    .subtitle {
      font-size: 13px;
      color: #9ca3af;
      margin-top: 6px;
    }
    .body {
      padding: 24px;
    }
    .details-box {
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 16px;
      padding: 18px 20px;
      margin-bottom: 24px;
      text-align: left;
    }
    .detail-row {
      display: flex;
      justify-content: space-between;
      margin-bottom: 10px;
      font-size: 13px;
    }
    .detail-row:last-child {
      margin-bottom: 0;
    }
    .detail-label {
      color: #9ca3af;
    }
    .detail-value {
      font-weight: 600;
      color: #ffffff;
    }
    .qr-container {
      background: #ffffff;
      padding: 16px;
      border-radius: 18px;
      display: inline-block;
      margin-bottom: 20px;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4);
    }
    .qr-container img {
      width: 180px;
      height: 180px;
      display: block;
    }
    .btn-group {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .btn {
      display: inline-block;
      width: 100%;
      padding: 14px 20px;
      border-radius: 12px;
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      transition: all 0.2s ease;
      text-align: center;
      border: none;
    }
    .btn-primary {
      background: linear-gradient(135deg, #d4af37, #aa8214);
      color: #0b0c10;
      box-shadow: 0 6px 20px rgba(212, 175, 55, 0.35);
    }
    .btn-primary:hover {
      opacity: 0.92;
      transform: translateY(-1px);
    }
    .btn-secondary {
      background: rgba(255, 255, 255, 0.06);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.15);
    }
    .btn-secondary:hover {
      background: rgba(255, 255, 255, 0.1);
    }
    .footer-note {
      font-size: 11px;
      color: #6b7280;
      margin-top: 18px;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="success-icon">✓</div>
      <div class="event-badge">African & Caribbean Wedding Show 2027</div>
      <h1 class="title">${headingTitle}</h1>
      <p class="subtitle">${headingSubtitle}</p>
    </div>
    <div class="body">
      <div class="details-box">
        <div class="detail-row">
          <span class="detail-label">Name</span>
          <span class="detail-value">${data.name}</span>
        </div>
        <div class="detail-row">
          <span class="detail-label">Reference</span>
          <span class="detail-value" style="color: #d4af37; font-family: monospace; font-size: 14px;">${data.refCode}</span>
        </div>
        <div class="detail-row">
          <span class="detail-label">Registration</span>
          <span class="detail-value">${data.tierOrTicket}</span>
        </div>
        ${data.totalPackageAmount !== undefined && isDepositOnly ? `
        <div class="detail-row">
          <span class="detail-label">Total Package</span>
          <span class="detail-value">£${data.totalPackageAmount}</span>
        </div>` : ''}
        ${data.pricePaid !== undefined ? `
        <div class="detail-row">
          <span class="detail-label">Amount Paid</span>
          <span class="detail-value">£${data.pricePaid}</span>
        </div>` : ''}
        ${data.balanceAmount !== undefined && data.balanceAmount > 0 ? `
        <div class="detail-row">
          <span class="detail-label">Remaining 30% Balance</span>
          <span class="detail-value" style="color: #f59e0b;">£${data.balanceAmount}</span>
        </div>` : ''}
        <div class="detail-row">
          <span class="detail-label">Status</span>
          <span class="detail-value" style="color: ${statusColor};">${statusDisplay}</span>
        </div>
      </div>

      ${data.qrCode ? `
      <div class="qr-container">
        <img src="${data.qrCode}" alt="Admission QR Code" />
      </div>` : ''}

      <div class="btn-group">
        ${data.passUrl ? `<a href="${data.passUrl}" class="btn btn-primary" target="_blank">View Digital Pass</a>` : ''}
        <button onclick="window.print()" class="btn btn-secondary">Print / Save Pass</button>
        <a href="${data.websiteUrl}" class="btn btn-secondary">Return to ACWS Events Website</a>
      </div>

      <p class="footer-note">A confirmation copy has been securely linked to your reference code: <strong>${data.refCode}</strong></p>
    </div>
  </div>
</body>
</html>`;
};

const renderCancelledHtml = (refCode: string, websiteUrl: string): string => {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Payment Cancelled • ACWS 2027</title>
  <meta name="theme-color" content="#0d0f14" />
  <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@600;700&family=Montserrat:wght@400;500;600&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: #0d0f14;
      color: #f0f0f2;
      font-family: 'Montserrat', sans-serif;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #141720;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 20px;
      padding: 32px 24px;
      text-align: center;
    }
    .icon {
      font-size: 40px;
      color: #f59e0b;
      margin-bottom: 16px;
    }
    h1 {
      font-family: 'Cinzel', serif;
      font-size: 24px;
      margin-bottom: 8px;
    }
    p {
      color: #9ca3af;
      font-size: 14px;
      line-height: 1.5;
      margin-bottom: 24px;
    }
    .btn {
      display: inline-block;
      width: 100%;
      padding: 12px 20px;
      border-radius: 10px;
      background: #d4af37;
      color: #000;
      text-decoration: none;
      font-weight: 600;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">⚠️</div>
    <h1>Payment Cancelled</h1>
    <p>Your payment session was cancelled. No charges were made. ${refCode ? `Your draft reservation code is <strong>${refCode}</strong>.` : ''}</p>
    <a href="${websiteUrl}" class="btn">Return to Website</a>
  </div>
</body>
</html>`;
};

/**
 * GET /payment/success or GET /api/v1/payments/success
 * Handles user return after Stripe Checkout payment.
 * Displays a branded responsive HTML confirmation and pass, or JSON if requested.
 */
export const handlePaymentSuccess = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const sessionId = (req.query.session_id || req.query.sessionId || req.params.sessionId) as string;
  const refCode = (req.query.refCode || req.query.ref) as string;
  const type = ((req.query.type as string) || '').toLowerCase();
  const websiteUrl = env.frontendUrl || 'http://acwsevents.com';

  let attendee: IAttendee | null = null;
  let vendor: IVendor | null = null;

  // 1. Check database by sessionId (and auto-finalize mock/live balance session if needed)
  if (sessionId) {
    attendee = await resolveAttendeeFromSession(sessionId);
    if (!attendee) {
      vendor = await resolveVendorFromSession(sessionId);
    }
  }

  // 2. Check database by refCode
  if (!attendee && !vendor && refCode) {
    const cleanRef = refCode.toUpperCase().trim();
    attendee = await Attendee.findOne({ refCode: cleanRef });
    if (!attendee) {
      vendor = await Vendor.findOne({ refCode: cleanRef });
    }
  }

  // 3. If not yet finalized, finalize now using Stripe session
  if (!attendee && !vendor && sessionId) {
    try {
      const stripeSession = await stripeService.retrieveCheckoutSession(sessionId);
      if (stripeSession && stripeSession.payment_status === 'paid') {
        const regType = stripeSession.metadata?.type || type;
        const metaRefCode = stripeSession.metadata?.refCode || refCode;
        const paymentStage = stripeSession.metadata?.paymentStage;
        const paymentIntentId =
          typeof stripeSession.payment_intent === 'string'
            ? stripeSession.payment_intent
            : null;
        const amountPaid = stripeSession.amount_total
          ? stripeSession.amount_total / 100
          : undefined;

        if (regType === 'vendor_balance') {
          vendor = await vendorService.finalizeVendorBalancePayment(
            sessionId,
            paymentIntentId,
            amountPaid,
            metaRefCode
          );
        } else if (regType === 'vendor') {
          vendor = await vendorService.finalizeVendorRegistration(
            sessionId,
            paymentIntentId,
            amountPaid,
            metaRefCode,
            paymentStage
          );
        } else if (regType === 'attendee_balance') {
          attendee = await attendeeService.finalizeAttendeeBalancePayment(
            sessionId,
            paymentIntentId,
            amountPaid,
            metaRefCode
          );
        } else {
          attendee = await attendeeService.finalizeAttendeeRegistration(
            sessionId,
            paymentIntentId,
            amountPaid,
            metaRefCode,
            paymentStage
          );
        }
      }
    } catch (err: any) {
      logger.warn(`Could not finalize session on success page: ${err.message}`);
    }
  }

  // 4. Return JSON if requested by API client
  if (req.xhr || req.headers.accept?.includes('application/json')) {
    if (attendee) {
      const msg =
        attendee.paymentStatus === 'deposit_paid'
          ? 'Attendee 70% deposit verified and pass reserved'
          : 'Attendee payment verified and pass confirmed';
      res
        .status(200)
        .json(new ApiResponse(200, formatAttendeeVerificationData(attendee, websiteUrl, sessionId), msg));
      return;
    }

    if (vendor) {
      const msg =
        vendor.paymentStatus === 'deposit_paid'
          ? 'Vendor 70% deposit verified and booking secured'
          : 'Vendor payment verified and profile confirmed';
      res
        .status(200)
        .json(new ApiResponse(200, formatVendorVerificationData(vendor, websiteUrl, sessionId), msg));
      return;
    }
  }

  // 5. Render responsive HTML Success & Pass Screen
  const html = renderSuccessHtml({
    name: attendee ? attendee.fullName : vendor ? vendor.businessName : 'Valued Guest',
    refCode: attendee ? attendee.refCode : vendor ? vendor.refCode : refCode || 'ACWS-2027',
    tierOrTicket: attendee ? attendee.ticketType : vendor ? `${vendor.paymentTier} Booth` : 'ACWS 2027 Registration',
    pricePaid: attendee ? attendee.pricePaid : vendor ? vendor.pricePaid : undefined,
    totalPackageAmount: vendor ? vendor.totalPackageAmount : undefined,
    balanceAmount: vendor ? vendor.balanceAmount : undefined,
    balanceDueDate: vendor?.balanceDueDate
      ? vendor.balanceDueDate.toISOString().split('T')[0]
      : null,
    paymentStatus: attendee ? attendee.paymentStatus : vendor ? vendor.paymentStatus : undefined,
    qrCode: attendee?.qrCode || vendor?.qrCode,
    passUrl: attendee?.publicPassUrl || vendor?.publicProfileUrl,
    type: vendor ? 'vendor' : 'attendee',
    websiteUrl,
  });

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(html);
});

/**
 * GET /payment/cancelled or GET /api/v1/payments/cancelled
 * Handles user return if checkout was cancelled.
 */
export const handlePaymentCancelled = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const refCode = (req.query.refCode || req.query.ref || '') as string;
  const websiteUrl = env.frontendUrl || 'http://acwsevents.com';

  if (req.xhr || req.headers.accept?.includes('application/json')) {
    res.status(200).json(
      new ApiResponse(
        200,
        {
          status: 'cancelled',
          refCode,
          websiteUrl,
        },
        'Payment checkout was cancelled'
      )
    );
    return;
  }

  const html = renderCancelledHtml(refCode, websiteUrl);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(html);
});


