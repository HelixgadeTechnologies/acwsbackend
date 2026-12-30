import mongoose from 'mongoose';
import Vendor, { generateRefCode } from '../models/vendor.model';
import PendingRegistration from '../models/pendingRegistration.model';
import ApiError from '../utils/ApiError';
import env from '../config/env';
import { generateQRCodeDataUrl } from './qrcode.service';
import {
  getVendorPaymentSplit,
  normalizeVendorPaymentOption,
} from '../config/pricing';
import * as stripeService from './stripe.service';
import {
  CreateVendorInput,
  IVendor,
  PublicVendorProfile,
  VendorPaymentPlan,
  VendorQueryFilters,
  VendorStatus,
} from '../interfaces/vendor.interface';

export interface VendorRegistrationResult {
  vendor: IVendor | null;
  refCode: string;
  paymentPlan?: VendorPaymentPlan;
  totalPackageAmount?: number;
  amountDueNow?: number;
  remainingBalance?: number;
  balanceDueDate?: string | null;
  qrCode?: string;
  publicProfileUrl?: string;
  checkoutUrl: string | null;
  sessionId: string | null;
}

export interface VendorBalanceSummary {
  refCode: string;
  businessName: string;
  paymentTier: string;
  tierLabel: string;
  paymentStatus: string;
  paymentPlan: string;
  totalPackageAmount: number;
  amountPaid: number;
  balanceAmount: number;
  balanceDueDate: string | null;
  canPayBalance: boolean;
}

/**
 * Builds the public profile destination URL for a given reference code.
 */
export const buildPublicProfileUrl = (refCode: string): string => {
  const base = env.publicProfileBaseUrl.replace(/\/$/, '');
  if (base.includes('/public')) {
    return `${base}/${refCode}/card`;
  }
  return `${base}/${refCode}`;
};

/**
 * Register a new vendor submission.
 * NOTE: The record is NOT stored in Vendor collection until Stripe payment completes.
 * Instead, it is staged in PendingRegistration with a 24-hour TTL.
 */
export const registerVendor = async (
  data: CreateVendorInput
): Promise<VendorRegistrationResult> => {
  const paymentOption = normalizeVendorPaymentOption(
    data.paymentOption || data.paymentPlan || data.paymentPercentage
  );

  if (paymentOption === 'balance_30') {
    const balanceResult = await initiateVendorBalancePayment({
      refCode: data.bookingRefCode || data.refCode,
      email: data.email,
      frontendUrl: data.frontendUrl,
    });
    return {
      vendor: null,
      refCode: balanceResult.refCode,
      paymentPlan: 'deposit_70',
      totalPackageAmount: balanceResult.totalPackageAmount,
      amountDueNow: balanceResult.balanceAmount,
      remainingBalance: 0,
      balanceDueDate: balanceResult.balanceDueDate,
      checkoutUrl: balanceResult.checkoutUrl,
      sessionId: balanceResult.sessionId,
    };
  }

  // Check if vendor already exists with the same email in the confirmed Vendor collection
  const existingVendor = await Vendor.findOne({ email: data.email.toLowerCase().trim() });
  if (existingVendor) {
    const balanceHint =
      existingVendor.paymentStatus === 'deposit_paid'
        ? ` Your booking has a 70% deposit recorded with £${existingVendor.balanceAmount || 0} remaining balance — please use the "30% Balance" payment option.`
        : '';
    throw new ApiError(
      409,
      `A vendor registration with email "${data.email}" already exists (Ref: ${existingVendor.refCode}).${balanceHint}`
    );
  }

  const refCode = data.refCode ? data.refCode.toUpperCase().trim() : generateRefCode();
  const split = getVendorPaymentSplit(data.paymentTier);
  const paymentPlan: VendorPaymentPlan =
    paymentOption === 'deposit_70' ? 'deposit_70' : 'full';
  const amountDueNow =
    paymentPlan === 'deposit_70' ? split.depositInPounds : split.totalInPounds;
  const remainingBalance =
    paymentPlan === 'deposit_70' ? split.balanceInPounds : 0;

  // Stage in PendingRegistration (NOT in Vendor collection)
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
  const pending = await PendingRegistration.create({
    refCode,
    type: 'vendor',
    data: {
      ...data,
      refCode,
      pricePaid: amountDueNow,
      paymentTier: split.tier,
      paymentPlan,
      totalPackageAmount: split.totalInPounds,
      depositAmount: split.depositInPounds,
      balanceAmount: remainingBalance,
    },
    deviceInfo: data.registrationDevice || null,
    expiresAt,
  });

  let sessionResult: stripeService.CheckoutSessionResult | null = null;
  try {
    sessionResult = await stripeService.createVendorCheckoutSession({
      email: data.email,
      businessName: data.businessName,
      refCode,
      paymentTier: split.tier,
      paymentOption: paymentPlan,
      clientPriceInPence: data.clientPriceInPence,
      pendingId: pending._id.toString(),
      frontendUrl: data.frontendUrl,
    });
  } catch (err) {
    await PendingRegistration.deleteOne({ _id: pending._id }).catch(() => {});
    throw err;
  }

  if (sessionResult) {
    pending.sessionId = sessionResult.sessionId;
    await pending.save();
  }

  return {
    vendor: null,
    refCode,
    paymentPlan,
    totalPackageAmount: split.totalInPounds,
    amountDueNow,
    remainingBalance,
    balanceDueDate: paymentPlan === 'deposit_70' ? split.balanceDueDate : null,
    checkoutUrl: sessionResult?.checkoutUrl || null,
    sessionId: sessionResult?.sessionId || null,
  };
};

/**
 * Finalizes vendor registration AFTER Stripe payment is confirmed (70% deposit or 100% full).
 * Inserts the record into the permanent Vendor collection, sets status = 'approved', and generates QR code.
 */
export const finalizeVendorRegistration = async (
  sessionId: string,
  paymentIntentId?: string | null,
  amountPaid?: number,
  fallbackRefCode?: string,
  paymentStage?: string
): Promise<IVendor | null> => {
  const cleanRef = fallbackRefCode ? fallbackRefCode.toUpperCase().trim() : undefined;

  // 1. Idempotency check: see if Vendor record already exists
  let vendor = await Vendor.findOne({
    $or: [
      { stripeSessionId: sessionId },
      { depositStripeSessionId: sessionId },
      { balanceStripeSessionId: sessionId },
      ...(paymentIntentId ? [{ stripePaymentIntentId: paymentIntentId }] : []),
      ...(cleanRef ? [{ refCode: cleanRef }] : []),
    ],
  });

  if (vendor) {
    if (vendor.paymentStatus === 'pending' || vendor.paymentStatus === 'failed') {
      const split = getVendorPaymentSplit(vendor.paymentTier);
      const isDeposit =
        paymentStage === 'deposit_70' ||
        vendor.paymentPlan === 'deposit_70' ||
        (typeof amountPaid === 'number' && Math.round(amountPaid * 100) === split.depositInPence);

      const resolvedPaid =
        typeof amountPaid === 'number'
          ? amountPaid
          : isDeposit
          ? split.depositInPounds
          : split.totalInPounds;

      vendor.paymentStatus = isDeposit ? 'deposit_paid' : 'paid';
      vendor.status = 'approved';
      vendor.totalPackageAmount = split.totalInPounds;
      vendor.depositAmount = split.depositInPounds;
      vendor.balanceAmount = isDeposit
        ? Math.max(0, Number((split.totalInPounds - resolvedPaid).toFixed(2)))
        : 0;
      vendor.balanceDueDate = isDeposit ? new Date(`${split.balanceDueDate}T23:59:59.000Z`) : null;
      vendor.pricePaid = resolvedPaid;
      vendor.paidAt = new Date();
      if (isDeposit) {
        vendor.depositPaidAt = new Date();
        vendor.depositStripeSessionId = sessionId;
        if (paymentIntentId) vendor.depositPaymentIntentId = paymentIntentId;
      }
      if (paymentIntentId) vendor.stripePaymentIntentId = paymentIntentId;
      await vendor.save();
    }
    return vendor;
  }

  // 2. Find staged PendingRegistration
  const pending = await PendingRegistration.findOne({
    $or: [
      { sessionId },
      ...(cleanRef ? [{ refCode: cleanRef }] : []),
    ],
    type: 'vendor',
  });

  if (!pending) {
    return null;
  }

  const rawData = pending.data || {};
  const refCode = pending.refCode;
  const publicProfileUrl = buildPublicProfileUrl(refCode);
  const qrCode = await generateQRCodeDataUrl(publicProfileUrl);
  const split = getVendorPaymentSplit(rawData.paymentTier);

  const stage: VendorPaymentPlan =
    paymentStage === 'deposit_70' ||
    rawData.paymentPlan === 'deposit_70' ||
    (typeof amountPaid === 'number' && Math.round(amountPaid * 100) === split.depositInPence)
      ? 'deposit_70'
      : 'full';
  const isDepositOnly = stage === 'deposit_70';
  const resolvedPaid =
    typeof amountPaid === 'number'
      ? amountPaid
      : isDepositOnly
      ? split.depositInPounds
      : split.totalInPounds;
  const remainingBalance = isDepositOnly
    ? Math.max(0, Number((split.totalInPounds - resolvedPaid).toFixed(2)))
    : 0;
  const now = new Date();

  const clientDev = rawData.deviceInfo || {};
  const serverDev = pending.deviceInfo || rawData.registrationDevice || {};
  const mergedDev = {
    ...clientDev,
    ...serverDev,
    ip: serverDev.ip || clientDev.ip || '',
    userAgent: serverDev.userAgent || clientDev.userAgent || '',
    os: serverDev.os || clientDev.os || 'Unknown OS',
    browser: serverDev.browser || clientDev.browser || 'Unknown Browser',
    deviceType: serverDev.deviceType || clientDev.deviceType || 'unknown',
    capturedAt: serverDev.capturedAt || clientDev.capturedAt || now,
  };

  vendor = await Vendor.create({
    ...rawData,
    refCode,
    status: 'approved',
    paymentStatus: isDepositOnly ? 'deposit_paid' : 'paid',
    paymentPlan: stage,
    totalPackageAmount: split.totalInPounds,
    depositAmount: split.depositInPounds,
    balanceAmount: remainingBalance,
    balanceDueDate: isDepositOnly ? new Date(`${split.balanceDueDate}T23:59:59.000Z`) : null,
    pricePaid: resolvedPaid,
    publicProfileUrl,
    qrCode,
    stripeSessionId: sessionId,
    stripePaymentIntentId: paymentIntentId || null,
    paidAt: now,
    depositPaidAt: isDepositOnly ? now : null,
    depositStripeSessionId: isDepositOnly ? sessionId : null,
    depositPaymentIntentId: isDepositOnly ? paymentIntentId || null : null,
    balancePaidAt: isDepositOnly ? null : now,
    registrationDevice: mergedDev,
    deviceInfo: mergedDev,
  });

  // Clean up pending staging record
  await PendingRegistration.deleteOne({ _id: pending._id });

  return vendor;
};

const findVendorForBalance = async (
  refCode?: string,
  email?: string
): Promise<IVendor> => {
  const cleanRef = refCode ? refCode.toUpperCase().trim() : '';
  const cleanEmail = email ? email.toLowerCase().trim() : '';

  if (!cleanRef && !cleanEmail) {
    throw new ApiError(400, 'Please provide your vendor reference code or registered email address');
  }

  let vendor: IVendor | null = null;

  if (cleanRef && cleanEmail) {
    vendor = await Vendor.findOne({ refCode: cleanRef });
    if (!vendor || vendor.email.toLowerCase().trim() !== cleanEmail) {
      throw new ApiError(
        404,
        'No exhibitor booking found matching both that reference code and email address'
      );
    }
    return vendor;
  }

  vendor = cleanRef
    ? await Vendor.findOne({ refCode: cleanRef })
    : await Vendor.findOne({ email: cleanEmail });

  if (!vendor) {
    throw new ApiError(
      404,
      `No confirmed exhibitor booking found for ${cleanRef || cleanEmail}`
    );
  }

  return vendor;
};

const buildVendorBalanceSummary = (vendor: IVendor): VendorBalanceSummary => {
  const split = getVendorPaymentSplit(vendor.paymentTier);
  const totalPackageAmount =
    vendor.totalPackageAmount && vendor.totalPackageAmount > 0
      ? vendor.totalPackageAmount
      : split.totalInPounds;
  const amountPaid = vendor.pricePaid || 0;
  const balanceAmount =
    vendor.paymentStatus === 'paid' || vendor.paymentStatus === 'exempt'
      ? 0
      : typeof vendor.balanceAmount === 'number' && vendor.balanceAmount > 0
      ? vendor.balanceAmount
      : Math.max(0, Number((totalPackageAmount - amountPaid).toFixed(2)));
  const dueDate = vendor.balanceDueDate
    ? vendor.balanceDueDate.toISOString().split('T')[0]
    : split.balanceDueDate;

  return {
    refCode: vendor.refCode,
    businessName: vendor.businessName,
    paymentTier: vendor.paymentTier,
    tierLabel: split.tierLabel,
    paymentStatus: vendor.paymentStatus,
    paymentPlan: vendor.paymentPlan || 'full',
    totalPackageAmount,
    amountPaid,
    balanceAmount,
    balanceDueDate: balanceAmount > 0 ? dueDate : null,
    canPayBalance: vendor.paymentStatus === 'deposit_paid' && balanceAmount > 0,
  };
};

/**
 * Looks up an existing vendor booking to display 30% remaining balance details.
 */
export const lookupVendorBalance = async (
  refCode?: string,
  email?: string
): Promise<VendorBalanceSummary> => {
  const vendor = await findVendorForBalance(refCode, email);
  return buildVendorBalanceSummary(vendor);
};

/**
 * Initiates Stripe Checkout for a vendor's remaining 30% balance.
 */
export const initiateVendorBalancePayment = async (input: {
  refCode?: string;
  email?: string;
  frontendUrl?: string;
}) => {
  const vendor = await findVendorForBalance(input.refCode, input.email);
  const summary = buildVendorBalanceSummary(vendor);

  if (vendor.paymentStatus === 'paid' || vendor.paymentStatus === 'exempt' || summary.balanceAmount <= 0) {
    throw new ApiError(
      409,
      `Exhibitor booking ${vendor.refCode} is already paid in full (£${summary.amountPaid}).`
    );
  }

  if (vendor.paymentStatus !== 'deposit_paid') {
    throw new ApiError(
      400,
      `Only bookings with a completed 70% deposit can pay a 30% remaining balance (current status: ${vendor.paymentStatus}).`
    );
  }

  const sessionResult = await stripeService.createVendorBalanceCheckoutSession({
    _id: vendor._id,
    email: vendor.email,
    businessName: vendor.businessName,
    refCode: vendor.refCode,
    paymentTier: vendor.paymentTier,
    balanceAmountInPounds: summary.balanceAmount,
    frontendUrl: input.frontendUrl,
  });

  vendor.balanceStripeSessionId = sessionResult.sessionId;
  await vendor.save();

  return {
    ...summary,
    checkoutUrl: sessionResult.checkoutUrl,
    sessionId: sessionResult.sessionId,
  };
};

/**
 * Finalizes a vendor's remaining 30% balance payment after Stripe confirmation.
 */
export const finalizeVendorBalancePayment = async (
  sessionId: string,
  paymentIntentId?: string | null,
  amountPaid?: number,
  fallbackRefCode?: string
): Promise<IVendor | null> => {
  const cleanRef = fallbackRefCode ? fallbackRefCode.toUpperCase().trim() : undefined;

  const vendor = await Vendor.findOne({
    $or: [
      { balanceStripeSessionId: sessionId },
      { stripeSessionId: sessionId },
      ...(cleanRef ? [{ refCode: cleanRef }] : []),
    ],
  });

  if (!vendor) {
    return null;
  }

  // Idempotency guard: if already marked paid with 0 balance, return as-is
  if (vendor.paymentStatus === 'paid' && (vendor.balanceAmount || 0) === 0) {
    if (!vendor.balanceStripeSessionId) {
      vendor.balanceStripeSessionId = sessionId;
      await vendor.save();
    }
    return vendor;
  }

  const split = getVendorPaymentSplit(vendor.paymentTier);
  const totalPackage =
    vendor.totalPackageAmount && vendor.totalPackageAmount > 0
      ? vendor.totalPackageAmount
      : split.totalInPounds;
  const previouslyPaid = vendor.pricePaid || split.depositInPounds;
  const settledAmount =
    typeof amountPaid === 'number'
      ? amountPaid
      : vendor.balanceAmount && vendor.balanceAmount > 0
      ? vendor.balanceAmount
      : split.balanceInPounds;

  const now = new Date();
  vendor.paymentStatus = 'paid';
  vendor.status = 'approved';
  vendor.totalPackageAmount = totalPackage;
  vendor.pricePaid = Math.min(totalPackage, Number((previouslyPaid + settledAmount).toFixed(2)));
  vendor.balanceAmount = 0;
  vendor.balancePaidAt = now;
  vendor.paidAt = now;
  vendor.balanceStripeSessionId = sessionId;
  if (paymentIntentId) {
    vendor.balancePaymentIntentId = paymentIntentId;
  }

  await vendor.save();
  return vendor;
};

/**
 * Fetch public vendor profile by refCode.
 * Strips all internal survey/billing data for public visitor view.
 */
export const getPublicVendorProfile = async (
  refCode: string
): Promise<PublicVendorProfile> => {
  const cleanCode = refCode.toUpperCase().trim();
  const vendor = await Vendor.findOne({ refCode: cleanCode });

  if (!vendor) {
    throw new ApiError(404, `Exhibitor with reference code "${cleanCode}" was not found.`);
  }

  // Ensure QR code exists (if older record created before QR implementation)
  let qrCode = vendor.qrCode;
  let publicProfileUrl = vendor.publicProfileUrl;
  if (!qrCode || !publicProfileUrl) {
    publicProfileUrl = buildPublicProfileUrl(vendor.refCode);
    qrCode = await generateQRCodeDataUrl(publicProfileUrl);
    vendor.publicProfileUrl = publicProfileUrl;
    vendor.qrCode = qrCode;
    await vendor.save();
  }

  return {
    refCode: vendor.refCode,
    businessName: vendor.businessName,
    website: vendor.website,
    instagram: vendor.instagram,
    phone: vendor.phone,
    email: vendor.email,
    category: vendor.category,
    baseLocation: vendor.baseLocation,
    qrCode,
    publicProfileUrl,
  };
};

/**
 * Generates an unauthenticated, mobile-first responsive HTML Digital Business Card.
 */
export const renderVendorCardHtml = (vendor: PublicVendorProfile): string => {
  const cleanIg = vendor.instagram ? vendor.instagram.replace(/^@/, '') : '';
  const igUrl = cleanIg ? `https://instagram.com/${cleanIg}` : '#';
  const cleanWeb = vendor.website && vendor.website !== 'N/A'
    ? (vendor.website.startsWith('http') ? vendor.website : `https://${vendor.website}`)
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${vendor.businessName} | ACWS 2027 Exhibitor</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;700&family=Inter:wght@300;400;500;600&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: #0c0d0f;
      background-image: radial-gradient(circle at 50% 0%, #1e1b18 0%, #0c0d0f 75%);
      color: #f4f4f6;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #141519;
      border: 1px solid rgba(212, 175, 55, 0.25);
      border-radius: 20px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6), 0 0 30px rgba(212, 175, 55, 0.08);
      overflow: hidden;
      animation: fadeIn 0.5s ease-out;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(16px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .header {
      background: linear-gradient(135deg, #1b1c22 0%, #26241e 100%);
      border-bottom: 1px solid rgba(212, 175, 55, 0.2);
      padding: 22px 20px 18px;
      text-align: center;
      position: relative;
    }
    .event-badge {
      display: inline-block;
      font-size: 11px;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      color: #d4af37;
      background: rgba(212, 175, 55, 0.12);
      border: 1px solid rgba(212, 175, 55, 0.3);
      padding: 4px 12px;
      border-radius: 999px;
      margin-bottom: 10px;
      font-weight: 600;
    }
    .biz-title {
      font-family: 'Cinzel', serif;
      font-size: 24px;
      font-weight: 700;
      color: #ffffff;
      line-height: 1.25;
      margin-bottom: 6px;
    }
    .category-tag {
      font-size: 13px;
      color: #bfa15f;
      font-weight: 500;
    }
    .body {
      padding: 24px 20px;
    }
    .location-box {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      font-size: 13px;
      color: #9ba0a6;
      margin-bottom: 22px;
    }
    .links-grid {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin-bottom: 24px;
    }
    .btn-link {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: #1b1d24;
      border: 1px solid #2a2d38;
      color: #f0f0f2;
      text-decoration: none;
      padding: 14px 18px;
      border-radius: 12px;
      font-size: 14px;
      font-weight: 500;
      transition: all 0.2s ease;
    }
    .btn-link:hover, .btn-link:active {
      background: #232630;
      border-color: #d4af37;
      transform: translateY(-1px);
      box-shadow: 0 4px 15px rgba(212, 175, 55, 0.15);
    }
    .btn-link .label-group {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .btn-link .icon {
      font-size: 18px;
    }
    .btn-link .subtext {
      display: block;
      font-size: 11px;
      color: #8c909a;
      font-weight: 400;
      margin-top: 2px;
    }
    .btn-link .chevron {
      color: #d4af37;
      font-size: 16px;
    }
    .qr-section {
      background: #101115;
      border: 1px solid #22242c;
      border-radius: 14px;
      padding: 18px;
      text-align: center;
      margin-top: 6px;
    }
    .qr-img {
      width: 170px;
      height: 170px;
      background: #ffffff;
      padding: 8px;
      border-radius: 10px;
      margin: 0 auto 12px;
      display: block;
      box-shadow: 0 6px 16px rgba(0, 0, 0, 0.4);
    }
    .qr-ref {
      font-family: monospace;
      font-size: 12px;
      color: #d4af37;
      letter-spacing: 1px;
      font-weight: 600;
    }
    .footer {
      text-align: center;
      padding: 16px 20px;
      border-top: 1px solid #1f2129;
      font-size: 11px;
      color: #656974;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <span class="event-badge">ACWS 2027 Exhibitor</span>
      <h1 class="biz-title">${vendor.businessName}</h1>
      <p class="category-tag">${vendor.category}</p>
    </div>

    <div class="body">
      <div class="location-box">
        <span>📍</span>
        <span>${vendor.baseLocation}</span>
      </div>

      <div class="links-grid">
        <a href="tel:${vendor.phone}" class="btn-link">
          <div class="label-group">
            <span class="icon">📞</span>
            <div>
              <div>Phone Number</div>
              <span class="subtext">${vendor.phone}</span>
            </div>
          </div>
          <span class="chevron">→</span>
        </a>

        <a href="mailto:${vendor.email}" class="btn-link">
          <div class="label-group">
            <span class="icon">✉️</span>
            <div>
              <div>Email Address</div>
              <span class="subtext">${vendor.email}</span>
            </div>
          </div>
          <span class="chevron">→</span>
        </a>

        ${
          cleanIg
            ? `<a href="${igUrl}" target="_blank" rel="noopener noreferrer" class="btn-link">
                 <div class="label-group">
                   <span class="icon">📸</span>
                   <div>
                     <div>Instagram</div>
                     <span class="subtext">@${cleanIg}</span>
                   </div>
                 </div>
                 <span class="chevron">↗</span>
               </a>`
            : ''
        }

        ${
          cleanWeb
            ? `<a href="${cleanWeb}" target="_blank" rel="noopener noreferrer" class="btn-link">
                 <div class="label-group">
                   <span class="icon">🌐</span>
                   <div>
                     <div>Official Website</div>
                     <span class="subtext">${vendor.website}</span>
                   </div>
                 </div>
                 <span class="chevron">↗</span>
               </a>`
            : ''
        }
      </div>

      ${
        vendor.qrCode
          ? `<div class="qr-section">
               <img src="${vendor.qrCode}" alt="Vendor QR Code" class="qr-img" />
               <div class="qr-ref">REF: ${vendor.refCode}</div>
             </div>`
          : ''
      }
    </div>

    <div class="footer">
      African & Caribbean Wedding Show 2027 • Official Digital Pass
    </div>
  </div>
</body>
</html>`;
};

/**
 * Fetch paginated list of vendors with filtering and search for Admin
 */
export const getAdminVendors = async (
  query: VendorQueryFilters
): Promise<{ vendors: IVendor[]; total: number; totalPages: number; currentPage: number; page: number }> => {
  const page = Number(query.page) || 1;
  const limit = Math.min(Number(query.limit) || 20, 100);
  const skip = (page - 1) * limit;
  const sortBy = query.sortBy || '-createdAt';

  const filter: Record<string, any> = {};

  if (query.status) {
    filter.status = query.status;
  }

  if (query.category) {
    filter.category = query.category;
  }

  if (query.paymentTier) {
    filter.paymentTier = query.paymentTier;
  }

  if (query.paymentStatus) {
    filter.paymentStatus = query.paymentStatus;
  }

  if (query.search && query.search.trim() !== '') {
    const searchRegex = new RegExp(query.search.trim(), 'i');
    filter.$or = [
      { businessName: searchRegex },
      { contactPerson: searchRegex },
      { contactName: searchRegex },
      { email: searchRegex },
      { refCode: searchRegex },
      { instagram: searchRegex },
      { category: searchRegex },
    ];
  }

  const [vendors, total] = await Promise.all([
    Vendor.find(filter).sort(sortBy).skip(skip).limit(limit),
    Vendor.countDocuments(filter),
  ]);

  const formattedVendors = vendors.map((v) => {
    const obj: any = v.toObject();
    if (!obj.deviceInfo && obj.registrationDevice) {
      obj.deviceInfo = obj.registrationDevice;
    }
    if (!obj.registrationDevice && obj.deviceInfo) {
      obj.registrationDevice = obj.deviceInfo;
    }
    return obj;
  });

  const totalPages = Math.ceil(total / limit) || 1;

  return {
    vendors: formattedVendors as any,
    total,
    totalPages,
    currentPage: page,
    page,
  };
};

/**
 * Get single vendor by MongoDB _id OR refCode
 */
export const getVendorById = async (idOrRef: string): Promise<IVendor> => {
  const clean = idOrRef.trim();
  let vendor: IVendor | null = null;

  if (mongoose.isValidObjectId(clean)) {
    vendor = await Vendor.findById(clean);
  }

  if (!vendor) {
    vendor = await Vendor.findOne({ refCode: clean.toUpperCase() });
  }

  if (!vendor) {
    throw new ApiError(404, `Vendor with identifier "${clean}" not found`);
  }

  const obj: any = vendor.toObject();
  if (!obj.deviceInfo && obj.registrationDevice) {
    obj.deviceInfo = obj.registrationDevice;
  }
  if (!obj.registrationDevice && obj.deviceInfo) {
    obj.registrationDevice = obj.deviceInfo;
  }
  return obj;
};

/**
 * Update vendor application review status and notes by MongoDB _id OR refCode
 */
export const updateVendorStatus = async (
  idOrRef: string,
  status: VendorStatus,
  notes?: string
): Promise<IVendor> => {
  const clean = idOrRef.trim();
  const updateData: Record<string, any> = { status };

  if (notes !== undefined) {
    updateData.notes = notes;
    updateData.curatorNotes = notes;
  }

  let vendor: IVendor | null = null;

  if (mongoose.isValidObjectId(clean)) {
    vendor = await Vendor.findByIdAndUpdate(clean, updateData, {
      new: true,
      runValidators: true,
    });
  }

  if (!vendor) {
    vendor = await Vendor.findOneAndUpdate(
      { refCode: clean.toUpperCase() },
      updateData,
      {
        new: true,
        runValidators: true,
      }
    );
  }

  if (!vendor) {
    throw new ApiError(404, `Vendor with identifier "${clean}" not found`);
  }

  return vendor;
};

/**
 * Get vendor aggregate stats matching exact admin dashboard metrics
 */
export const getVendorStats = async () => {
  const [
    total,
    approved,
    pending,
    waitlisted,
    rejected,
    catwalk,
    premium,
    standard,
    executive,
    depositPaidCount,
    paidInFullCount,
    balanceAggregate,
  ] = await Promise.all([
    Vendor.countDocuments(),
    Vendor.countDocuments({ status: 'approved' }),
    Vendor.countDocuments({ status: 'pending' }),
    Vendor.countDocuments({ status: 'waitlisted' }),
    Vendor.countDocuments({ status: 'rejected' }),
    Vendor.countDocuments({ paymentTier: 'catwalk' }),
    Vendor.countDocuments({ paymentTier: 'premium' }),
    Vendor.countDocuments({ paymentTier: 'standard' }),
    Vendor.countDocuments({ paymentTier: 'executive' }),
    Vendor.countDocuments({ paymentStatus: 'deposit_paid' }),
    Vendor.countDocuments({ paymentStatus: 'paid' }),
    Vendor.aggregate([
      { $match: { paymentStatus: 'deposit_paid' } },
      { $group: { _id: null, totalBalance: { $sum: '$balanceAmount' } } },
    ]),
  ]);

  const totalOutstandingBalance = balanceAggregate[0]?.totalBalance || 0;

  return {
    total,
    approved,
    pending,
    waitlisted,
    rejected,
    catwalk,
    premium,
    standard,
    executive,
    depositPaidCount,
    paidInFullCount,
    totalOutstandingBalance,
  };
};
