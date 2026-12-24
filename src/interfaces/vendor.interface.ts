import { Document, Types } from 'mongoose';
import { IDeviceInfo } from './device.interface';

export type VendorStatus = 'pending' | 'approved' | 'rejected' | 'waitlisted';
export type PaymentTier = 'standard' | 'premium' | 'catwalk' | 'executive';
export type VendorPaymentStatus = 'pending' | 'deposit_paid' | 'paid' | 'failed' | 'exempt';
export type VendorPaymentPlan = 'full' | 'deposit_70';
export type VendorPaymentOption = 'full' | 'deposit_70' | 'balance_30';

export interface IVendor extends Document {
  _id: Types.ObjectId;
  refCode: string;
  status: VendorStatus;
  businessName: string;
  contactPerson: string;
  contactName?: string;
  email: string;
  phone: string;
  instagram: string;
  website: string;
  baseLocation: string;
  serviceAreas: string[];
  category: string;
  marketsServed: string[];
  weddingVolume: string;
  typicalSpend: string;
  objectives: string[];
  discoveryChannels: string[];
  paymentTier: PaymentTier;
  paymentStatus: VendorPaymentStatus;
  paymentPlan?: VendorPaymentPlan;
  totalPackageAmount?: number;
  depositAmount?: number;
  balanceAmount?: number;
  balanceDueDate?: Date | null;
  pricePaid: number;
  stripeSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  paidAt?: Date | null;
  depositPaidAt?: Date | null;
  depositStripeSessionId?: string | null;
  depositPaymentIntentId?: string | null;
  balancePaidAt?: Date | null;
  balanceStripeSessionId?: string | null;
  balancePaymentIntentId?: string | null;
  privacyAcknowledged: boolean;
  marketingConsent: boolean;
  notes?: string;
  curatorNotes?: string;
  qrCode?: string;
  publicProfileUrl?: string;
  registrationDevice?: IDeviceInfo | null;
  deviceInfo?: IDeviceInfo | any | null;
  locationData?: any;
  lastScannedDevice?: IDeviceInfo | null;
  scanCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicVendorProfile {
  refCode: string;
  businessName: string;
  website: string;
  instagram: string;
  phone: string;
  email: string;
  category: string;
  baseLocation: string;
  qrCode?: string;
  publicProfileUrl?: string;
}

export interface CreateVendorInput {
  clientPriceInPence?: number;
  fullPriceInPence?: number;
  paymentPercentage?: number;
  bookingRefCode?: string;
  refCode?: string;
  businessName: string;
  contactPerson?: string;
  contactName?: string;
  email: string;
  phone?: string;
  instagram?: string;
  website?: string;
  baseLocation?: string;
  serviceAreas?: string[];
  category: string;
  marketsServed?: string[];
  weddingVolume?: string;
  typicalSpend?: string;
  objectives?: string[];
  discoveryChannels?: string[];
  paymentTier?: PaymentTier;
  paymentOption?: VendorPaymentOption;
  paymentPlan?: VendorPaymentOption;
  paymentStatus?: VendorPaymentStatus;
  pricePaid?: number;
  stripeSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  paidAt?: Date | null;
  registrationDevice?: IDeviceInfo | null;
  deviceInfo?: IDeviceInfo | any | null;
  locationData?: any;
  privacyAcknowledged?: boolean;
  marketingConsent?: boolean;
  notes?: string;
  curatorNotes?: string;
  frontendUrl?: string;
  returnUrl?: string;
}

export interface VendorQueryFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: VendorStatus;
  category?: string;
  paymentTier?: PaymentTier;
  paymentStatus?: VendorPaymentStatus;
  sortBy?: string;
}

export interface VendorStatsResult {
  total: number;
  approved: number;
  pending: number;
  waitlisted: number;
  rejected: number;
  catwalk: number;
  premium: number;
  standard: number;
  executive?: number;
  depositPaidCount?: number;
  paidInFullCount?: number;
  totalOutstandingBalance?: number;
}
