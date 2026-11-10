import { Document, Types } from 'mongoose';
import { IDeviceInfo } from './device.interface';

export type PaymentStatus = 'paid' | 'pending' | 'failed' | 'complimentary';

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
  stripeSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  paidAt?: Date | null;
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
