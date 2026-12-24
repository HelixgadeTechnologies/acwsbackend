import { Document, Types } from 'mongoose';
import { IDeviceInfo } from './device.interface';

export type PaymentStatus = 'paid' | 'deposit_paid' | 'pending' | 'failed' | 'complimentary';
export type AttendeePaymentPlan = 'full' | 'deposit_70';
export type AttendeePaymentOption = 'full' | 'deposit_70' | 'balance_30';

export interface IAttendee extends Document {
  _id: Types.ObjectId;
  refCode: string;
  fullName: string;
  email: string;
  phone?: string;
  instagram?: string;
  locationData?: any;
  deviceInfo?: IDeviceInfo | any | null;
  attendeeType: string;
  weddingTimeframe?: string;
  weddingLocation?: string;
  weddingBudget?: string;
  guestCount?: string;
  servicesNeeded: string[];
  culturalInfluences: string[];
  discoveryChannel: string;
  ticketType: string;
  ticketPrice: string;
  pricePaid: number;
  paymentStatus: PaymentStatus;
  paymentPlan?: AttendeePaymentPlan;
  totalTicketAmount?: number;
  depositAmount?: number;
  balanceAmount?: number;
  balanceDueDate?: Date | null;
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
  partnerConsent: boolean;
  partnerName?: string;
  weddingDate?: string;
  fastTrackPass: boolean;
  checkedIn: boolean;
  checkedInAt?: Date | null;
  qrCode?: string;
  publicPassUrl?: string;
  registrationDevice?: IDeviceInfo | null;
  checkInDevice?: IDeviceInfo | null;
  lastScannedDevice?: IDeviceInfo | null;
  scanCount: number;
  registeredAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicAttendeeProfile {
  refCode: string;
  fullName: string;
  ticketType: string;
  ticketPrice: string;
  paymentStatus: PaymentStatus;
  fastTrackPass: boolean;
  checkedIn: boolean;
  checkedInAt?: Date | null;
  qrCode?: string;
  publicPassUrl?: string;
  registeredAt: Date;
}

export interface CreateAttendeeInput {
  clientPriceInPence?: number;
  fullPriceInPence?: number;
  paymentPercentage?: number;
  bookingRefCode?: string;
  refCode?: string;
  fullName: string;
  email: string;
  phone?: string;
  instagram?: string;
  locationData?: any;
  deviceInfo?: any;
  attendeeType?: string;
  weddingTimeframe?: string;
  weddingLocation?: string;
  weddingBudget?: string;
  guestCount?: string;
  servicesNeeded?: string[];
  culturalInfluences?: string[];
  discoveryChannel?: string;
  ticketType?: string;
  ticketPrice?: string;
  pricePaid?: number;
  paymentOption?: AttendeePaymentOption;
  paymentPlan?: AttendeePaymentOption;
  paymentStatus?: PaymentStatus;
  stripeSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  paidAt?: Date | null;
  qrCode?: string;
  publicPassUrl?: string;
  registrationDevice?: IDeviceInfo | null;
  checkInDevice?: IDeviceInfo | null;
  privacyAcknowledged?: boolean;
  marketingConsent?: boolean;
  partnerConsent?: boolean;
  partnerName?: string;
  weddingDate?: string;
  fastTrackPass?: boolean;
  checkedIn?: boolean;
  frontendUrl?: string;
  returnUrl?: string;
}

export interface AttendeeQueryFilters {
  page?: number;
  limit?: number;
  search?: string;
  ticketType?: string;
  attendeeType?: string;
  checkedIn?: string | boolean;
  sortBy?: string;
}
