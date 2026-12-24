import mongoose, { Schema, Model } from 'mongoose';
import { IVendor } from '../interfaces/vendor.interface';
import { deviceInfoSchema } from './deviceInfo.schema';

export const generateRefCode = (): string => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let randomCode = '';
  for (let i = 0; i < 5; i++) {
    randomCode += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `ACWS-2027-VND-${randomCode}`;
};

const vendorSchema = new Schema<IVendor>(
  {
    refCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
      index: true,
      default: generateRefCode,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'waitlisted'],
      default: 'pending',
      index: true,
    },
    businessName: {
      type: String,
      required: [true, 'Business name is required'],
      trim: true,
      index: true,
    },
    contactPerson: {
      type: String,
      trim: true,
      default: '',
    },
    contactName: {
      type: String,
      trim: true,
      default: '',
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address'],
      index: true,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    instagram: {
      type: String,
      trim: true,
      default: '',
    },
    website: {
      type: String,
      trim: true,
      default: 'N/A',
    },
    baseLocation: {
      type: String,
      trim: true,
      default: '',
    },
    serviceAreas: {
      type: [String],
      default: [],
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      trim: true,
      index: true,
    },
    marketsServed: {
      type: [String],
      default: [],
    },
    weddingVolume: {
      type: String,
      trim: true,
      default: 'Not specified',
    },
    typicalSpend: {
      type: String,
      trim: true,
      default: 'Not specified',
    },
    objectives: {
      type: [String],
      default: [],
    },
    discoveryChannels: {
      type: [String],
      default: [],
    },
    paymentTier: {
      type: String,
      enum: ['standard', 'premium', 'catwalk', 'executive'],
      default: 'standard',
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'deposit_paid', 'paid', 'failed', 'exempt'],
      default: 'pending',
      index: true,
    },
    paymentPlan: {
      type: String,
      enum: ['full', 'deposit_70'],
      default: 'full',
      index: true,
    },
    totalPackageAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    depositAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    balanceAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    balanceDueDate: {
      type: Date,
      default: null,
    },
    pricePaid: {
      type: Number,
      default: 0,
      min: 0,
    },
    stripeSessionId: {
      type: String,
      trim: true,
      index: true,
      default: null,
    },
    stripePaymentIntentId: {
      type: String,
      trim: true,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    depositPaidAt: {
      type: Date,
      default: null,
    },
    depositStripeSessionId: {
      type: String,
      trim: true,
      index: true,
      default: null,
    },
    depositPaymentIntentId: {
      type: String,
      trim: true,
      default: null,
    },
    balancePaidAt: {
      type: Date,
      default: null,
    },
    balanceStripeSessionId: {
      type: String,
      trim: true,
      index: true,
      default: null,
    },
    balancePaymentIntentId: {
      type: String,
      trim: true,
      default: null,
    },
    privacyAcknowledged: {
      type: Boolean,
      default: true,
    },
    marketingConsent: {
      type: Boolean,
      default: false,
    },
    notes: {
      type: String,
      default: '',
      trim: true,
    },
    curatorNotes: {
      type: String,
      default: '',
      trim: true,
    },
    qrCode: {
      type: String,
      default: '',
    },
    publicProfileUrl: {
      type: String,
      default: '',
    },
    registrationDevice: {
      type: deviceInfoSchema,
      default: null,
    },
    deviceInfo: {
      type: Schema.Types.Mixed,
      default: null,
    },
    locationData: {
      type: Schema.Types.Mixed,
      default: null,
    },
    lastScannedDevice: {
      type: deviceInfoSchema,
      default: null,
    },
    scanCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

// Pre-save hook: ensure refCode is set and harmonize contactPerson / contactName
vendorSchema.pre<IVendor>('save', function (next) {
  if (!this.refCode) {
    this.refCode = generateRefCode();
  }
  if (!this.contactPerson && this.contactName) {
    this.contactPerson = this.contactName;
  }
  if (!this.contactName && this.contactPerson) {
    this.contactName = this.contactPerson;
  }
  if (this.registrationDevice && !this.deviceInfo) {
    this.deviceInfo = this.registrationDevice;
  }
  if (this.deviceInfo && !this.registrationDevice) {
    this.registrationDevice = this.deviceInfo;
  }
  next();
});

const Vendor: Model<IVendor> = mongoose.model<IVendor>('Vendor', vendorSchema);

export default Vendor;
