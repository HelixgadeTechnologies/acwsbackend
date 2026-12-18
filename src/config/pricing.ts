import { PaymentTier } from '../interfaces/vendor.interface';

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

const buildVendorPublicEntry = (key: string, tier: PaymentTier) => {
  const config = VENDOR_TIER_PRICING[tier];
  return {
    key,
    tier,
    label: config.label,
    priceInPounds: config.priceInPounds,
    amountInPence: config.priceInPounds * 100,
  };
};

export const getPublicPricing = () => {
  return {
    attendee: {
      general: {
        key: 'general',
        label: ATTENDEE_TICKETS.general.ticketLabel,
        priceInPounds: ATTENDEE_TICKETS.general.priceInPounds,
        amountInPence: ATTENDEE_TICKETS.general.amountInPence,
        fastTrackPass: ATTENDEE_TICKETS.general.fastTrackPass,
      },
      couple: {
        key: 'couple',
        label: ATTENDEE_TICKETS.couple.ticketLabel,
        priceInPounds: ATTENDEE_TICKETS.couple.priceInPounds,
        amountInPence: ATTENDEE_TICKETS.couple.amountInPence,
        fastTrackPass: ATTENDEE_TICKETS.couple.fastTrackPass,
      },
      vip: {
        key: 'vip',
        label: ATTENDEE_TICKETS.vip.ticketLabel,
        priceInPounds: ATTENDEE_TICKETS.vip.priceInPounds,
        amountInPence: ATTENDEE_TICKETS.vip.amountInPence,
        fastTrackPass: ATTENDEE_TICKETS.vip.fastTrackPass,
      },
    },
    vendor: {
      runway: buildVendorPublicEntry('runway', 'catwalk'),
      essential: buildVendorPublicEntry('essential', 'standard'),
      signature: buildVendorPublicEntry('signature', 'premium'),
    },
  };
};
