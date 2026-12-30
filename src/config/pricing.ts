import { PaymentTier, VendorPaymentOption } from '../interfaces/vendor.interface';

export const VENDOR_DEPOSIT_RATE = 0.7;
export const VENDOR_BALANCE_DUE_DATE = '2027-02-14';

export interface TicketPricingResult {
  key: string;
  priceInPounds: number;
  amountInPence: number;
  fastTrackPass: boolean;
  ticketLabel: string;
}

export interface VendorPricingResult {
  key: string;
  tier: PaymentTier;
  priceInPounds: number;
  amountInPence: number;
  tierLabel: string;
}

export interface VendorPaymentSplit {
  tier: PaymentTier;
  tierLabel: string;
  totalInPounds: number;
  totalInPence: number;
  depositPercentage: number;
  depositInPounds: number;
  depositInPence: number;
  balancePercentage: number;
  balanceInPounds: number;
  balanceInPence: number;
  balanceDueDate: string;
}

export interface AttendeePaymentSplit {
  key: string;
  ticketLabel: string;
  fastTrackPass: boolean;
  totalInPounds: number;
  totalInPence: number;
  depositPercentage: number;
  depositInPounds: number;
  depositInPence: number;
  balancePercentage: number;
  balanceInPounds: number;
  balanceInPence: number;
  balanceDueDate: string;
}

export const ATTENDEE_TICKETS = {
  general: {
    key: 'general',
    priceInPounds: 20,
    amountInPence: 2000,
    fastTrackPass: false,
    ticketLabel: 'General Admission',
  },
  couple: {
    key: 'couple',
    priceInPounds: 35,
    amountInPence: 3500,
    fastTrackPass: false,
    ticketLabel: 'Couple Pass',
  },
  vip: {
    key: 'vip',
    priceInPounds: 40,
    amountInPence: 4000,
    fastTrackPass: true,
    ticketLabel: 'VIP Royal Experience',
  },
  complimentary: {
    key: 'complimentary',
    priceInPounds: 0,
    amountInPence: 0,
    fastTrackPass: false,
    ticketLabel: 'Complimentary Pass',
  },
};

/**
 * Calculates attendee ticket price and benefits based on ticketType
 */
export const getAttendeeTicketPricing = (ticketType: string = ''): TicketPricingResult => {
  const normalized = ticketType.toLowerCase().trim();

  if (normalized.includes('vip')) {
    return {
      ...ATTENDEE_TICKETS.vip,
    };
  }

  if (normalized.includes('couple')) {
    return {
      ...ATTENDEE_TICKETS.couple,
    };
  }

  if (normalized.includes('comp') || normalized.includes('free') || normalized.includes('guest')) {
    return {
      ...ATTENDEE_TICKETS.complimentary,
    };
  }

  // Default to General Admission
  return {
    ...ATTENDEE_TICKETS.general,
  };
};

/**
 * Computes exact 70% deposit / 100% full / 30% remaining balance split for an attendee ticket.
 */
export const getAttendeePaymentSplit = (ticketType: string = ''): AttendeePaymentSplit => {
  const base = getAttendeeTicketPricing(ticketType);
  const depositInPence = Math.round(base.amountInPence * VENDOR_DEPOSIT_RATE);
  const balanceInPence = base.amountInPence - depositInPence;

  return {
    key: base.key,
    ticketLabel: base.ticketLabel,
    fastTrackPass: base.fastTrackPass,
    totalInPounds: base.priceInPounds,
    totalInPence: base.amountInPence,
    depositPercentage: 70,
    depositInPounds: Number((depositInPence / 100).toFixed(2)),
    depositInPence,
    balancePercentage: 30,
    balanceInPounds: Number((balanceInPence / 100).toFixed(2)),
    balanceInPence,
    balanceDueDate: VENDOR_BALANCE_DUE_DATE,
  };
};

/**
 * Calculates vendor exhibition package pricing based on tier
 */
export const VENDOR_TIER_PRICING: Record<PaymentTier, { priceInPounds: number; label: string }> = {
  catwalk: {
    priceInPounds: 350,
    label: 'Fashion Runway',
  },
  standard: {
    priceInPounds: 400,
    label: 'Exhibitor Stand',
  },
  premium: {
    priceInPounds: 700,
    label: 'Designer Catwalk & Stand',
  },
  executive: {
    priceInPounds: 1500,
    label: 'Executive Feature Stand & Sponsorship',
  },
};

const VENDOR_ALIAS_MAP: Record<string, PaymentTier> = {
  runway: 'catwalk',
  catwalk: 'catwalk',
  'fashion runway': 'catwalk',
  essential: 'standard',
  standard: 'standard',
  'exhibitor stand': 'standard',
  signature: 'premium',
  premium: 'premium',
  'designer catwalk & stand': 'premium',
  'designer catwalk and stand': 'premium',
  executive: 'executive',
};

/**
 * Resolves raw tier keys, labels, or legacy names to canonical PaymentTier.
 * Checks combined/designer tiers before standalone catwalk/runway to prevent under-matching.
 */
export const resolveVendorPaymentTier = (tierInput: string = 'standard'): PaymentTier => {
  const normalized = (tierInput || '').toLowerCase().trim();
  if (VENDOR_ALIAS_MAP[normalized]) {
    return VENDOR_ALIAS_MAP[normalized];
  }
  if (
    normalized.includes('designer') ||
    normalized.includes('signature') ||
    normalized.includes('premium') ||
    (normalized.includes('catwalk') && normalized.includes('stand'))
  ) {
    return 'premium';
  }
  if (normalized.includes('executive')) {
    return 'executive';
  }
  if (normalized.includes('runway') || normalized.includes('catwalk')) {
    return 'catwalk';
  }
  return 'standard';
};

export const getVendorTierPricing = (tierInput: string = 'standard'): VendorPricingResult => {
  const normalized = (tierInput || '').toLowerCase().trim();
  const matchedTier = resolveVendorPaymentTier(normalized);
  const config = VENDOR_TIER_PRICING[matchedTier] || VENDOR_TIER_PRICING.standard;

  return {
    key: normalized,
    tier: matchedTier,
    priceInPounds: config.priceInPounds,
    amountInPence: config.priceInPounds * 100,
    tierLabel: config.label,
  };
};

const PAYMENT_OPTION_ALIAS_MAP: Record<string, VendorPaymentOption> = {
  full: 'full',
  full_100: 'full',
  full100: 'full',
  '100': 'full',
  '100%': 'full',
  deposit: 'deposit_70',
  deposit_70: 'deposit_70',
  deposit70: 'deposit_70',
  '70': 'deposit_70',
  '70%': 'deposit_70',
  partial: 'deposit_70',
  balance: 'balance_30',
  balance_30: 'balance_30',
  balance30: 'balance_30',
  '30': 'balance_30',
  '30%': 'balance_30',
  remaining: 'balance_30',
};

/**
 * Checks if a raw string matches a supported vendor payment option alias.
 */
export const isSupportedVendorPaymentOption = (input: unknown): boolean => {
  if (input === undefined || input === null || input === '') return true;
  if (typeof input !== 'string') return false;
  return Boolean(PAYMENT_OPTION_ALIAS_MAP[input.toLowerCase().trim()]);
};

/**
 * Normalizes flexible payment option aliases ('70%', 'deposit_70', 'full', '30%', 'balance_30').
 */
export const normalizeVendorPaymentOption = (
  input?: string | number | null
): VendorPaymentOption => {
  if (input === undefined || input === null || input === '') return 'full';
  const normalized = String(input).toLowerCase().trim();
  return PAYMENT_OPTION_ALIAS_MAP[normalized] || 'full';
};

/**
 * Computes exact 70% deposit / 100% full / 30% remaining balance split for a vendor tier.
 */
export const getVendorPaymentSplit = (tierInput: string = 'standard'): VendorPaymentSplit => {
  const base = getVendorTierPricing(tierInput);
  const depositInPence = Math.round(base.amountInPence * VENDOR_DEPOSIT_RATE);
  const balanceInPence = base.amountInPence - depositInPence;

  return {
    tier: base.tier,
    tierLabel: base.tierLabel,
    totalInPounds: base.priceInPounds,
    totalInPence: base.amountInPence,
    depositPercentage: 70,
    depositInPounds: Number((depositInPence / 100).toFixed(2)),
    depositInPence,
    balancePercentage: 30,
    balanceInPounds: Number((balanceInPence / 100).toFixed(2)),
    balanceInPence,
    balanceDueDate: VENDOR_BALANCE_DUE_DATE,
  };
};

const buildVendorPublicEntry = (key: string, tier: PaymentTier) => {
  const split = getVendorPaymentSplit(tier);
  return {
    key,
    tier,
    label: split.tierLabel,
    priceInPounds: split.totalInPounds,
    amountInPence: split.totalInPence,
    depositPercentage: split.depositPercentage,
    depositInPounds: split.depositInPounds,
    depositAmountInPence: split.depositInPence,
    balancePercentage: split.balancePercentage,
    balanceInPounds: split.balanceInPounds,
    balanceAmountInPence: split.balanceInPence,
    balanceDueDate: split.balanceDueDate,
    paymentOptions: [
      {
        key: 'deposit_70',
        label: '70% Deposit',
        amountInPounds: split.depositInPounds,
        amountInPence: split.depositInPence,
        remainingBalanceInPounds: split.balanceInPounds,
        balanceDueDate: split.balanceDueDate,
      },
      {
        key: 'full',
        label: '100% Full Payment',
        amountInPounds: split.totalInPounds,
        amountInPence: split.totalInPence,
        remainingBalanceInPounds: 0,
        balanceDueDate: null,
      },
      {
        key: 'balance_30',
        label: '30% Remaining Balance',
        amountInPounds: split.balanceInPounds,
        amountInPence: split.balanceInPence,
        remainingBalanceInPounds: 0,
        balanceDueDate: split.balanceDueDate,
      },
    ],
  };
};

const buildAttendeePublicEntry = (key: 'general' | 'couple' | 'vip') => {
  const split = getAttendeePaymentSplit(key);
  return {
    key,
    label: split.ticketLabel,
    priceInPounds: split.totalInPounds,
    amountInPence: split.totalInPence,
    fastTrackPass: split.fastTrackPass,
    depositPercentage: split.depositPercentage,
    depositInPounds: split.depositInPounds,
    depositAmountInPence: split.depositInPence,
    balancePercentage: split.balancePercentage,
    balanceInPounds: split.balanceInPounds,
    balanceAmountInPence: split.balanceInPence,
    balanceDueDate: split.balanceDueDate,
    paymentOptions: [
      {
        key: 'deposit_70',
        label: '70% Deposit',
        amountInPounds: split.depositInPounds,
        amountInPence: split.depositInPence,
        remainingBalanceInPounds: split.balanceInPounds,
        balanceDueDate: split.balanceDueDate,
      },
      {
        key: 'full',
        label: '100% Full Payment',
        amountInPounds: split.totalInPounds,
        amountInPence: split.totalInPence,
        remainingBalanceInPounds: 0,
        balanceDueDate: null,
      },
      {
        key: 'balance_30',
        label: '30% Remaining Balance',
        amountInPounds: split.balanceInPounds,
        amountInPence: split.balanceInPence,
        remainingBalanceInPounds: 0,
        balanceDueDate: split.balanceDueDate,
      },
    ],
  };
};

export const getPublicPricing = () => {
  return {
    attendee: {
      general: buildAttendeePublicEntry('general'),
      couple: buildAttendeePublicEntry('couple'),
      vip: buildAttendeePublicEntry('vip'),
    },
    vendor: {
      runway: buildVendorPublicEntry('runway', 'catwalk'),
      essential: buildVendorPublicEntry('essential', 'standard'),
      signature: buildVendorPublicEntry('signature', 'premium'),
    },
  };
};
