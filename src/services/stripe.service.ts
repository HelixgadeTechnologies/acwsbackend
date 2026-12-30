import Stripe from 'stripe';
import env from '../config/env';
import ApiError from '../utils/ApiError';
import logger from '../utils/logger';
import {
  AttendeePaymentOption,
  AttendeePaymentPlan,
  IAttendee,
} from '../interfaces/attendee.interface';
import {
  IVendor,
  PaymentTier,
  VendorPaymentOption,
  VendorPaymentPlan,
} from '../interfaces/vendor.interface';
import {
  getAttendeePaymentSplit,
  getAttendeeTicketPricing,
  getVendorPaymentSplit,
} from '../config/pricing';

let stripeInstance: Stripe | null = null;
let lastApiKey = '';

export const getStripe = (): Stripe => {
  const key = env.stripeSecretKey || 'sk_test_placeholder';
  if (!stripeInstance || lastApiKey !== key) {
    if (/[\s\r\n"']/.test(key)) {
      logger.warn('[Stripe Config] Detected unexpected whitespace or quote characters in STRIPE_SECRET_KEY.');
    }
    stripeInstance = new Stripe(key, {
      httpClient:
        typeof globalThis.fetch === 'function' ? Stripe.createFetchHttpClient() : undefined,
      timeout: 20000,
      maxNetworkRetries: process.env.NODE_ENV === 'test' ? 0 : 2,
    });
    lastApiKey = key;
  }
  return stripeInstance;
};

/**
 * Executes a Stripe SDK call and logs exact underlying transport/auth details on failure.
 */
const executeStripeCall = async <T>(
  operation: string,
  fn: () => Promise<T>
): Promise<T> => {
  try {
    return await fn();
  } catch (err: any) {
    const detailCode = err?.detail?.code || err?.detail?.cause?.code;
    const detailMsg = err?.detail?.message || err?.detail?.cause?.message;

    logger.error(
      `[Stripe] ${operation} failed: ${err?.message || 'Unknown error'} | type=${err?.type || 'unknown'} code=${err?.code || 'none'} detailCode=${detailCode || 'none'} detail=${detailMsg || 'none'}`
    );

    if (detailCode === 'ERR_INVALID_CHAR') {
      const apiErr = new ApiError(
        500,
        'Stripe API key contains invalid characters (check STRIPE_SECRET_KEY in environment variables).'
      );
      (apiErr as any).type = err?.type;
      (apiErr as any).detail = err?.detail;
      throw apiErr;
    }

    if (err?.type === 'StripeConnectionError') {
      const apiErr = new ApiError(
        502,
        'Unable to reach Stripe payment gateway right now. Please try again in a moment.'
      );
      (apiErr as any).type = err.type;
      (apiErr as any).detail = err.detail;
      throw apiErr;
    }

    if (err?.type === 'StripeAuthenticationError') {
      const apiErr = new ApiError(
        500,
        'Stripe authentication failed — please verify STRIPE_SECRET_KEY is valid.'
      );
      (apiErr as any).type = err.type;
      throw apiErr;
    }

    throw err;
  }
};

export const stripe = new Proxy({} as Stripe, {
  get: (_target, prop: keyof Stripe) => {
    return (getStripe() as any)[prop];
  },
});

export interface CheckoutSessionResult {
  sessionId: string;
  checkoutUrl: string | null;
}

export interface AttendeeCheckoutInput {
  email: string;
  fullName: string;
  refCode: string;
  ticketType: string;
  paymentOption?: AttendeePaymentOption;
  clientPriceInPence?: number;
  pendingId?: string;
  _id?: any;
  frontendUrl?: string;
}

export interface AttendeeBalanceCheckoutInput {
  _id?: any;
  email: string;
  fullName: string;
  refCode: string;
  ticketType: string;
  balanceAmountInPounds?: number;
  frontendUrl?: string;
}

export interface VendorCheckoutInput {
  email: string;
  businessName: string;
  refCode: string;
  paymentTier: PaymentTier;
  paymentOption?: VendorPaymentOption;
  clientPriceInPence?: number;
  pendingId?: string;
  _id?: any;
  frontendUrl?: string;
}

export interface VendorBalanceCheckoutInput {
  _id?: any;
  email: string;
  businessName: string;
  refCode: string;
  paymentTier: PaymentTier;
  balanceAmountInPounds?: number;
  frontendUrl?: string;
}

const resolveTargetFrontend = (frontendUrl?: string): string =>
  frontendUrl || env.frontendUrl || 'http://acwsevents.com';

const buildRedirectUrls = (
  targetFrontend: string,
  refCode: string,
  type: 'attendee' | 'vendor',
  stage?: string
) => {
  const stageParam = stage ? `&stage=${encodeURIComponent(stage)}` : '';
  return {
    successUrl: `${targetFrontend}/payment/success?session_id={CHECKOUT_SESSION_ID}&refCode=${refCode}&type=${type}${stageParam}`,
    cancelUrl: `${targetFrontend}/payment/cancelled?refCode=${refCode}&type=${type}${stageParam}`,
  };
};

const isPlaceholderKey = () =>
  !env.stripeSecretKey || env.stripeSecretKey.includes('placeholder');

/**
 * Creates a Stripe Checkout Session for Attendee ticket purchase (70% deposit or 100% full)
 */
export const createAttendeeCheckoutSession = async (
  attendee: AttendeeCheckoutInput | IAttendee
): Promise<CheckoutSessionResult | null> => {
  const pricing = getAttendeeTicketPricing(attendee.ticketType);
  const split = getAttendeePaymentSplit(attendee.ticketType);
  const rawOption = (attendee as AttendeeCheckoutInput).paymentOption;
  const paymentPlan: AttendeePaymentPlan = rawOption === 'deposit_70' ? 'deposit_70' : 'full';
  const unitAmountInPence =
    paymentPlan === 'deposit_70' ? split.depositInPence : split.totalInPence;

  const clientPriceAtt = (attendee as any).clientPriceInPence;
  if (typeof clientPriceAtt === 'number' && clientPriceAtt > 0 && clientPriceAtt !== unitAmountInPence) {
    console.warn(
      `[Stripe Price Guard] Price mismatch for attendee ${attendee.refCode} (${attendee.ticketType}, ${paymentPlan}): frontend sent ${clientPriceAtt}p, authoritative backend price is ${unitAmountInPence}p.`
    );
  }

  // If ticket is free / complimentary, no Stripe session needed
  if (pricing.amountInPence <= 0 || unitAmountInPence <= 0) {
    return null;
  }

  const targetFrontend = resolveTargetFrontend((attendee as any).frontendUrl);
  const { successUrl, cancelUrl } = buildRedirectUrls(
    targetFrontend,
    attendee.refCode,
    'attendee',
    paymentPlan
  );

  if (isPlaceholderKey()) {
    if (process.env.NODE_ENV === 'test' || process.env.ALLOW_MOCK_PAYMENTS === 'true') {
      const mockSessionId =
        paymentPlan === 'deposit_70'
          ? `mock_session_att_dep_${attendee.refCode}`
          : `mock_session_att_${attendee.refCode}`;
      return {
        sessionId: mockSessionId,
        checkoutUrl: `${targetFrontend}/payment/success?session_id=${mockSessionId}&refCode=${attendee.refCode}&type=attendee&stage=${paymentPlan}`,
      };
    }
    throw new ApiError(
      500,
      'Stripe Secret Key is missing or set to placeholder in server memory. Please restart your backend server to load the updated .env file.'
    );
  }

  const clientId = (attendee as any).pendingId || (attendee as any)._id?.toString() || attendee.refCode;
  const productName =
    paymentPlan === 'deposit_70'
      ? `ACWS 2027 - ${split.ticketLabel} (70% Deposit)`
      : `ACWS 2027 - ${split.ticketLabel}`;
  const productDescription =
    paymentPlan === 'deposit_70'
      ? `70% ticket deposit for ${attendee.fullName} (Ref: ${attendee.refCode}). Remaining 30% balance (£${split.balanceInPounds}) due by ${split.balanceDueDate}.`
      : `Admission ticket for ${attendee.fullName} (Ref: ${attendee.refCode})`;

  const session = await executeStripeCall('createAttendeeCheckoutSession', () =>
    stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: attendee.email,
      client_reference_id: clientId,
      line_items: [
        {
          price_data: {
            currency: env.stripeCurrency,
            unit_amount: unitAmountInPence,
            product_data: {
              name: productName,
              description: productDescription,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        type: 'attendee',
        paymentStage: paymentPlan,
        attendeeId: clientId,
        refCode: attendee.refCode,
        ticketType: attendee.ticketType,
        totalTicketInPence: String(split.totalInPence),
      },
      success_url: successUrl,
      cancel_url: cancelUrl,
    })
  );

  return {
    sessionId: session.id,
    checkoutUrl: session.url,
  };
};

/**
 * Creates a Stripe Checkout Session for an Attendee's remaining 30% balance settlement
 */
export const createAttendeeBalanceCheckoutSession = async (
  attendee: AttendeeBalanceCheckoutInput
): Promise<CheckoutSessionResult> => {
  const split = getAttendeePaymentSplit(attendee.ticketType);
  const unitAmountInPence =
    typeof attendee.balanceAmountInPounds === 'number' && attendee.balanceAmountInPounds > 0
      ? Math.round(attendee.balanceAmountInPounds * 100)
      : split.balanceInPence;

  if (unitAmountInPence <= 0) {
    throw new ApiError(400, 'No remaining balance due for this ticket booking');
  }

  const targetFrontend = resolveTargetFrontend(attendee.frontendUrl);
  const { successUrl, cancelUrl } = buildRedirectUrls(
    targetFrontend,
    attendee.refCode,
    'attendee',
    'balance_30'
  );

  if (isPlaceholderKey()) {
    if (process.env.NODE_ENV === 'test' || process.env.ALLOW_MOCK_PAYMENTS === 'true') {
      const mockSessionId = `mock_session_att_bal_${attendee.refCode}`;
      return {
        sessionId: mockSessionId,
        checkoutUrl: `${targetFrontend}/payment/success?session_id=${mockSessionId}&refCode=${attendee.refCode}&type=attendee&stage=balance_30`,
      };
    }
    throw new ApiError(
      500,
      'Stripe Secret Key is missing or set to placeholder in server memory. Please restart your backend server to load the updated .env file.'
    );
  }

  const attendeeId = attendee._id?.toString() || attendee.refCode;
  const session = await executeStripeCall('createAttendeeBalanceCheckoutSession', () =>
    stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: attendee.email,
      client_reference_id: attendeeId,
      line_items: [
        {
          price_data: {
            currency: env.stripeCurrency,
            unit_amount: unitAmountInPence,
            product_data: {
              name: `ACWS 2027 - ${split.ticketLabel} (30% Remaining Balance)`,
              description: `Final 30% balance settlement for ${attendee.fullName} (Ref: ${attendee.refCode})`,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        type: 'attendee_balance',
        paymentStage: 'balance_30',
        attendeeId,
        refCode: attendee.refCode,
        ticketType: attendee.ticketType,
      },
      success_url: successUrl,
      cancel_url: cancelUrl,
    })
  );

  return {
    sessionId: session.id,
    checkoutUrl: session.url,
  };
};

/**
 * Creates a Stripe Checkout Session for Vendor exhibition tier (70% deposit or 100% full)
 */
export const createVendorCheckoutSession = async (
  vendor: VendorCheckoutInput | IVendor
): Promise<CheckoutSessionResult | null> => {
  const split = getVendorPaymentSplit(vendor.paymentTier);
  const rawOption = (vendor as VendorCheckoutInput).paymentOption;
  const paymentPlan: VendorPaymentPlan = rawOption === 'deposit_70' ? 'deposit_70' : 'full';
  const unitAmountInPence =
    paymentPlan === 'deposit_70' ? split.depositInPence : split.totalInPence;

  const clientPriceVnd = (vendor as any).clientPriceInPence;
  if (typeof clientPriceVnd === 'number' && clientPriceVnd > 0 && clientPriceVnd !== unitAmountInPence) {
    console.warn(
      `[Stripe Price Guard] Price mismatch for vendor ${vendor.refCode} (${vendor.paymentTier}, ${paymentPlan}): frontend sent ${clientPriceVnd}p, authoritative backend price is ${unitAmountInPence}p.`
    );
  }

  if (unitAmountInPence <= 0) {
    return null;
  }

  const targetFrontend = resolveTargetFrontend((vendor as any).frontendUrl);
  const { successUrl, cancelUrl } = buildRedirectUrls(
    targetFrontend,
    vendor.refCode,
    'vendor',
    paymentPlan
  );

  if (isPlaceholderKey()) {
    if (process.env.NODE_ENV === 'test' || process.env.ALLOW_MOCK_PAYMENTS === 'true') {
      const mockSessionId =
        paymentPlan === 'deposit_70'
          ? `mock_session_vnd_dep_${vendor.refCode}`
          : `mock_session_vnd_${vendor.refCode}`;
      return {
        sessionId: mockSessionId,
        checkoutUrl: `${targetFrontend}/payment/success?session_id=${mockSessionId}&refCode=${vendor.refCode}&type=vendor&stage=${paymentPlan}`,
      };
    }
    throw new ApiError(
      500,
      'Stripe Secret Key is missing or set to placeholder in server memory. Please restart your backend server to load the updated .env file.'
    );
  }

  const clientId = (vendor as any).pendingId || (vendor as any)._id?.toString() || vendor.refCode;
  const productName =
    paymentPlan === 'deposit_70'
      ? `ACWS 2027 - ${split.tierLabel} (70% Deposit)`
      : `ACWS 2027 - ${split.tierLabel} (Full Payment)`;
  const productDescription =
    paymentPlan === 'deposit_70'
      ? `70% booking deposit for ${vendor.businessName} (Ref: ${vendor.refCode}). Remaining 30% balance (£${split.balanceInPounds}) due by ${split.balanceDueDate}.`
      : `Exhibition Stand Registration for ${vendor.businessName} (Ref: ${vendor.refCode})`;

  const session = await executeStripeCall('createVendorCheckoutSession', () =>
    stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: vendor.email,
      client_reference_id: clientId,
      line_items: [
        {
          price_data: {
            currency: env.stripeCurrency,
            unit_amount: unitAmountInPence,
            product_data: {
              name: productName,
              description: productDescription,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        type: 'vendor',
        paymentStage: paymentPlan,
        vendorId: clientId,
        refCode: vendor.refCode,
        paymentTier: split.tier,
        totalPackageInPence: String(split.totalInPence),
      },
      success_url: successUrl,
      cancel_url: cancelUrl,
    })
  );

  return {
    sessionId: session.id,
    checkoutUrl: session.url,
  };
};

/**
 * Creates a Stripe Checkout Session for a Vendor's remaining 30% balance settlement
 */
export const createVendorBalanceCheckoutSession = async (
  vendor: VendorBalanceCheckoutInput
): Promise<CheckoutSessionResult> => {
  const split = getVendorPaymentSplit(vendor.paymentTier);
  const unitAmountInPence =
    typeof vendor.balanceAmountInPounds === 'number' && vendor.balanceAmountInPounds > 0
      ? Math.round(vendor.balanceAmountInPounds * 100)
      : split.balanceInPence;

  if (unitAmountInPence <= 0) {
    throw new ApiError(400, 'No remaining balance due for this vendor booking');
  }

  const targetFrontend = resolveTargetFrontend(vendor.frontendUrl);
  const { successUrl, cancelUrl } = buildRedirectUrls(
    targetFrontend,
    vendor.refCode,
    'vendor',
    'balance_30'
  );

  if (isPlaceholderKey()) {
    if (process.env.NODE_ENV === 'test' || process.env.ALLOW_MOCK_PAYMENTS === 'true') {
      const mockSessionId = `mock_session_vnd_bal_${vendor.refCode}`;
      return {
        sessionId: mockSessionId,
        checkoutUrl: `${targetFrontend}/payment/success?session_id=${mockSessionId}&refCode=${vendor.refCode}&type=vendor&stage=balance_30`,
      };
    }
    throw new ApiError(
      500,
      'Stripe Secret Key is missing or set to placeholder in server memory. Please restart your backend server to load the updated .env file.'
    );
  }

  const vendorId = vendor._id?.toString() || vendor.refCode;
  const session = await executeStripeCall('createVendorBalanceCheckoutSession', () =>
    stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: vendor.email,
      client_reference_id: vendorId,
      line_items: [
        {
          price_data: {
            currency: env.stripeCurrency,
            unit_amount: unitAmountInPence,
            product_data: {
              name: `ACWS 2027 - ${split.tierLabel} (30% Remaining Balance)`,
              description: `Final 30% balance settlement for ${vendor.businessName} (Ref: ${vendor.refCode})`,
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        type: 'vendor_balance',
        paymentStage: 'balance_30',
        vendorId,
        refCode: vendor.refCode,
        paymentTier: split.tier,
      },
      success_url: successUrl,
      cancel_url: cancelUrl,
    })
  );

  return {
    sessionId: session.id,
    checkoutUrl: session.url,
  };
};

/**
 * Validates and constructs Stripe webhook events using signature and raw request buffer
 */
export const constructWebhookEvent = (
  rawBody: Buffer | string,
  signature: string | string[] | undefined
): Stripe.Event => {
  if (!signature || typeof signature !== 'string') {
    throw new ApiError(400, 'Missing Stripe-Signature header');
  }

  if (!env.stripeWebhookSecret) {
    throw new ApiError(500, 'Stripe webhook secret is not configured on the server');
  }

  try {
    return stripe.webhooks.constructEvent(rawBody, signature, env.stripeWebhookSecret);
  } catch (err: any) {
    throw new ApiError(400, `Stripe webhook signature verification failed: ${err.message}`);
  }
};

/**
 * Retrieves a checkout session from Stripe
 */
export const retrieveCheckoutSession = async (
  sessionId: string
): Promise<Stripe.Checkout.Session | null> => {
  if (sessionId.startsWith('mock_session_')) {
    return null;
  }
  return executeStripeCall('retrieveCheckoutSession', () =>
    stripe.checkout.sessions.retrieve(sessionId)
  );
};
