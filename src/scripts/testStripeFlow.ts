import assert from 'assert';
import {
  getAttendeeTicketPricing,
  getPublicPricing,
  getVendorPaymentSplit,
  getVendorTierPricing,
  isSupportedVendorPaymentOption,
  normalizeVendorPaymentOption,
} from '../config/pricing';
import * as stripeService from '../services/stripe.service';
import app from '../app';

async function runTests() {
  console.log('--- Starting Stripe Integration Tests ---');

  // Test 1: Attendee Pricing
  console.log('Testing Attendee Pricing...');
  const vipPricing = getAttendeeTicketPricing('VIP Pass');
  assert.strictEqual(vipPricing.priceInPounds, 40);
  assert.strictEqual(vipPricing.amountInPence, 4000);
  assert.strictEqual(vipPricing.fastTrackPass, true);

  const couplePricing = getAttendeeTicketPricing('Couple Ticket');
  assert.strictEqual(couplePricing.priceInPounds, 35);
  assert.strictEqual(couplePricing.amountInPence, 3500);
  assert.strictEqual(couplePricing.fastTrackPass, false);

  const generalPricing = getAttendeeTicketPricing('General Admission');
  assert.strictEqual(generalPricing.priceInPounds, 20);
  assert.strictEqual(generalPricing.amountInPence, 2000);
  assert.strictEqual(generalPricing.fastTrackPass, false);

  const compPricing = getAttendeeTicketPricing('Complimentary Ticket');
  assert.strictEqual(compPricing.priceInPounds, 0);
  assert.strictEqual(compPricing.amountInPence, 0);
  console.log('✓ Attendee Pricing passed.');

  // Test 2: Vendor Tier Pricing
  console.log('Testing Vendor Tier Pricing...');
  const stdPricing = getVendorTierPricing('standard');
  assert.strictEqual(stdPricing.priceInPounds, 400);
  assert.strictEqual(stdPricing.amountInPence, 40000);
  assert.strictEqual(stdPricing.tierLabel, 'Exhibitor Stand');

  const premPricing = getVendorTierPricing('premium');
  assert.strictEqual(premPricing.priceInPounds, 700);
  assert.strictEqual(premPricing.amountInPence, 70000);
  assert.strictEqual(premPricing.tierLabel, 'Designer Catwalk & Stand');

  const designerAliasPricing = getVendorTierPricing('Designer catwalk and stand');
  assert.strictEqual(designerAliasPricing.tier, 'premium');
  assert.strictEqual(designerAliasPricing.amountInPence, 70000);

  const catwalkPricing = getVendorTierPricing('catwalk');
  assert.strictEqual(catwalkPricing.priceInPounds, 350);
  assert.strictEqual(catwalkPricing.amountInPence, 35000);
  assert.strictEqual(catwalkPricing.tierLabel, 'Fashion Runway');

  const publicPricing = getPublicPricing();
  assert.strictEqual(publicPricing.vendor.runway.priceInPounds, 350);
  assert.strictEqual(publicPricing.vendor.essential.priceInPounds, 400);
  assert.strictEqual(publicPricing.vendor.signature.priceInPounds, 700);

  const execPricing = getVendorTierPricing('executive');
  assert.strictEqual(execPricing.priceInPounds, 1500);
  assert.strictEqual(execPricing.amountInPence, 150000);

  // Split 70% Deposit / 100% Full / 30% Balance verification
  const runwaySplit = getVendorPaymentSplit('catwalk');
  assert.strictEqual(runwaySplit.totalInPounds, 350);
  assert.strictEqual(runwaySplit.depositInPounds, 245);
  assert.strictEqual(runwaySplit.balanceInPounds, 105);
  assert.strictEqual(runwaySplit.depositInPence + runwaySplit.balanceInPence, 35000);

  const standSplit = getVendorPaymentSplit('standard');
  assert.strictEqual(standSplit.totalInPounds, 400);
  assert.strictEqual(standSplit.depositInPounds, 280);
  assert.strictEqual(standSplit.balanceInPounds, 120);
  assert.strictEqual(standSplit.depositInPence + standSplit.balanceInPence, 40000);

  const designerSplit = getVendorPaymentSplit('premium');
  assert.strictEqual(designerSplit.totalInPounds, 700);
  assert.strictEqual(designerSplit.depositInPounds, 490);
  assert.strictEqual(designerSplit.balanceInPounds, 210);
  assert.strictEqual(designerSplit.depositInPence + designerSplit.balanceInPence, 70000);

  assert.strictEqual(publicPricing.vendor.essential.depositInPounds, 280);
  assert.strictEqual(publicPricing.vendor.essential.balanceInPounds, 120);
  assert.strictEqual(publicPricing.vendor.essential.paymentOptions.length, 3);

  // Attendee 70% / Full / 30% Split verification
  const { getAttendeePaymentSplit } = require('../config/pricing');
  const { createAttendeeSchema } = require('../routes/schemas/attendee.schema');
  const generalSplit = getAttendeePaymentSplit('General Admission');
  assert.strictEqual(generalSplit.totalInPounds, 20);
  assert.strictEqual(generalSplit.depositInPounds, 14);
  assert.strictEqual(generalSplit.balanceInPounds, 6);
  assert.strictEqual(generalSplit.depositInPence + generalSplit.balanceInPence, 2000);

  const coupleSplit = getAttendeePaymentSplit('Couple Ticket');
  assert.strictEqual(coupleSplit.totalInPounds, 35);
  assert.strictEqual(coupleSplit.depositInPounds, 24.5);
  assert.strictEqual(coupleSplit.balanceInPounds, 10.5);
  assert.strictEqual(coupleSplit.depositInPence + coupleSplit.balanceInPence, 3500);

  const vipSplit = getAttendeePaymentSplit('VIP');
  assert.strictEqual(vipSplit.totalInPounds, 40);
  assert.strictEqual(vipSplit.depositInPounds, 28);
  assert.strictEqual(vipSplit.balanceInPounds, 12);
  assert.strictEqual(vipSplit.depositInPence + vipSplit.balanceInPence, 4000);

  assert.strictEqual(publicPricing.attendee.couple.depositInPounds, 24.5);
  assert.strictEqual(publicPricing.attendee.couple.balanceInPounds, 10.5);
  assert.strictEqual(publicPricing.attendee.couple.paymentOptions.length, 3);

  const validAttDeposit = createAttendeeSchema.validate({
    fullName: 'Ama Mensah',
    email: 'ama@example.com',
    attendeeType: 'Bride',
    ticketType: 'Couple Ticket',
    paymentOption: 'deposit_70',
    clientPriceInPence: 2450,
    fullPriceInPence: 3500,
    paymentPercentage: 70,
    privacyAcknowledged: true,
  });
  assert.strictEqual(validAttDeposit.error, undefined);
  assert.strictEqual(validAttDeposit.value.paymentOption, 'deposit_70');

  assert.strictEqual(normalizeVendorPaymentOption('70%'), 'deposit_70');
  assert.strictEqual(normalizeVendorPaymentOption(70), 'deposit_70');
  assert.strictEqual(normalizeVendorPaymentOption('full'), 'full');
  assert.strictEqual(normalizeVendorPaymentOption('30%'), 'balance_30');
  assert.strictEqual(normalizeVendorPaymentOption(30), 'balance_30');
  assert.strictEqual(isSupportedVendorPaymentOption('deposit_70'), true);
  assert.strictEqual(isSupportedVendorPaymentOption('50%'), false);
  console.log('✓ Vendor Tier Pricing and 70%/30% split calculations passed.');

  // Test 3: Stripe Checkout Session Mock/Live Generator
  console.log('Testing Checkout Session Generator for Attendee...');
  const mockAttendee: any = {
    _id: '507f191e810c19729de860ea',
    fullName: 'Jane Doe',
    email: 'jane@example.com',
    refCode: 'ACWS-2027-ATT-TEST',
    ticketType: 'VIP Pass',
  };

  try {
    const sessionResult = await stripeService.createAttendeeCheckoutSession(mockAttendee);
    assert(sessionResult !== null);
    assert(sessionResult.checkoutUrl !== null);
    assert(typeof sessionResult.sessionId === 'string');
    console.log(`✓ Attendee Checkout Session URL created: ${sessionResult.checkoutUrl}`);
  } catch (err: any) {
    if (err.type === 'StripeConnectionError' || err.code === 'ENOTFOUND') {
      console.log('ℹ Stripe API live call skipped (sandbox/offline environment without external network).');
    } else {
      throw err;
    }
  }

  console.log('Testing Checkout Session Generator for Vendor...');
  const mockVendor: any = {
    _id: '507f191e810c19729de860eb',
    businessName: 'Luxe Floral Decor',
    email: 'contact@luxefloral.com',
    refCode: 'ACWS-2027-VND-TEST',
    paymentTier: 'premium',
  };

  try {
    const vendorSessionResult = await stripeService.createVendorCheckoutSession(mockVendor);
    assert(vendorSessionResult !== null);
    assert(vendorSessionResult.checkoutUrl !== null);
    assert(typeof vendorSessionResult.sessionId === 'string');
    console.log(`✓ Vendor Checkout Session URL created: ${vendorSessionResult.checkoutUrl}`);
  } catch (err: any) {
    if (err.type === 'StripeConnectionError' || err.code === 'ENOTFOUND') {
      console.log('ℹ Stripe API live call skipped (sandbox/offline environment without external network).');
    } else {
      throw err;
    }
  }

  // Test 4: Webhook Signature Verification Guard
  console.log('Testing Webhook Signature Guard...');
  try {
    stripeService.constructWebhookEvent(Buffer.from('{}'), 'invalid_signature');
    assert.fail('Should have thrown an error for invalid signature');
  } catch (err: any) {
    assert(err.message.includes('Stripe webhook') || err.message.includes('secret'));
    console.log('✓ Webhook signature guard correctly rejected unverified payload.');
  }

  // Test 5: Express App Route Registration
  console.log('Testing Express Routes Registration...');
  const routes = (app as any)._router.stack;
  const hasRawWebhook = routes.some(
    (layer: any) => layer.route && layer.route.path === '/api/v1/payments/webhook'
  );
  assert(hasRawWebhook, 'Raw webhook endpoint should be registered on Express app');
  console.log('✓ Webhook route registered with raw body parsing on Express app.');

  // Test 6: Attendee Public Pass HTML Generation
  console.log('Testing Attendee Pass HTML Generation...');
  const { renderAttendeePassHtml } = require('../services/attendee.service');
  const samplePass = renderAttendeePassHtml({
    refCode: 'ACWS-2027-ATT-TEST',
    fullName: 'Amara Diallo',
    ticketType: 'VIP Pass',
    ticketPrice: '£40',
    paymentStatus: 'paid',
    fastTrackPass: true,
    checkedIn: false,
    registeredAt: new Date(),
    qrCode: 'data:image/png;base64,mock',
  });
  assert(samplePass.includes('Amara Diallo'));
  assert(samplePass.includes('ACWS-2027-ATT-TEST'));
  assert(samplePass.includes('VIP Pass'));
  assert(samplePass.includes('Fast Track Access'));
  console.log('✓ Attendee Pass HTML renders with attendee name, VIP badge, and fast track pass.');

  // Test 7: Device Info Extraction
  console.log('Testing Device Info Extraction...');
  const { extractDeviceInfo } = require('../utils/device.util');
  const mockMobileReq: any = {
    headers: {
      'user-agent':
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      'x-forwarded-for': '198.51.100.42, 10.0.0.1',
    },
  };
  const mobileDevice = extractDeviceInfo(mockMobileReq);
  assert.strictEqual(mobileDevice.ip, '198.51.100.42');
  assert.strictEqual(mobileDevice.deviceType, 'mobile');
  assert.strictEqual(mobileDevice.os, 'iOS');
  assert.strictEqual(mobileDevice.browser, 'Safari');

  const mockDesktopReq: any = {
    headers: {
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    },
    ip: '203.0.113.19',
  };
  const desktopDevice = extractDeviceInfo(mockDesktopReq);
  assert.strictEqual(desktopDevice.ip, '203.0.113.19');
  assert.strictEqual(desktopDevice.deviceType, 'desktop');
  assert.strictEqual(desktopDevice.os, 'Windows 10/11');
  assert.strictEqual(desktopDevice.browser, 'Chrome');
  console.log('✓ Device info extraction correctly parses IP, mobile/desktop, OS, and browser.');

  // Test 8: Deferred Storage (Store Only After Payment Confirmation)
  console.log('Testing Deferred Storage Architecture...');
  const PendingRegistration = require('../models/pendingRegistration.model').default;
  assert(PendingRegistration !== undefined, 'PendingRegistration model must exist');
  const attendeeService = require('../services/attendee.service');
  assert(typeof attendeeService.finalizeAttendeeRegistration === 'function', 'finalizeAttendeeRegistration must exist');
  const vendorService = require('../services/vendor.service');
  assert(typeof vendorService.finalizeVendorRegistration === 'function', 'finalizeVendorRegistration must exist');
  console.log('✓ Deferred storage service functions and staging collection verified.');

  // Test 9: Frontend URL Resolution
  console.log('Testing Frontend URL Resolution...');
  const { buildPayBalanceUrl, resolveFrontendUrl } = require('../utils/url.util');
  const mockReqFromWebsite: any = {
    get: (header: string) => header.toLowerCase() === 'origin' ? 'http://acwsevents.com' : undefined,
    body: {},
  };
  assert.strictEqual(resolveFrontendUrl(mockReqFromWebsite), 'http://acwsevents.com');
  const mockReqWithCustomBody: any = {
    get: () => undefined,
    body: { frontendUrl: 'https://acwsevents.com' },
  };
  assert.strictEqual(resolveFrontendUrl(mockReqWithCustomBody), 'https://acwsevents.com');
  assert.strictEqual(
    buildPayBalanceUrl('https://acwsevents.com', 'vendor'),
    'https://acwsevents.com/exhibitor-registration?balance=1'
  );
  assert.strictEqual(
    buildPayBalanceUrl('https://acwsevents.com', 'attendee'),
    'https://acwsevents.com/attendee-registration?balance=1'
  );
  console.log('✓ Frontend URL resolution correctly detects website origin and body override.');

  // Test 10: Vendor 70% / Full / 30% Balance Schemas & Functions
  console.log('Testing Vendor Split Payment Schemas & Balance Handlers...');
  const { createVendorSchema } = require('../routes/schemas/vendor.schema');
  const { vendorBalanceLookupSchema } = require('../routes/schemas/payment.schema');

  const validDepositInput = createVendorSchema.validate({
    businessName: 'Zuri Couture',
    email: 'zuri@example.com',
    category: 'fashion',
    paymentTier: 'standard',
    paymentOption: '70%',
  });
  assert.strictEqual(validDepositInput.error, undefined);
  assert.strictEqual(validDepositInput.value.paymentOption, 'deposit_70');

  const invalidOptionInput = createVendorSchema.validate({
    businessName: 'Zuri Couture',
    email: 'zuri@example.com',
    category: 'fashion',
    paymentOption: '50%',
  });
  assert(invalidOptionInput.error !== undefined, 'Invalid paymentOption should be rejected');

  const emptyLookup = vendorBalanceLookupSchema.validate({ refCode: '', email: '' });
  assert(emptyLookup.error !== undefined, 'Empty refCode and email should be rejected');

  const validLookup = vendorBalanceLookupSchema.validate({ refCode: 'acws-2027-vnd-abcde' });
  assert.strictEqual(validLookup.error, undefined);
  assert.strictEqual(validLookup.value.refCode, 'ACWS-2027-VND-ABCDE');

  assert.strictEqual(typeof vendorService.lookupVendorBalance, 'function');
  assert.strictEqual(typeof vendorService.initiateVendorBalancePayment, 'function');
  assert.strictEqual(typeof vendorService.finalizeVendorBalancePayment, 'function');
  assert.strictEqual(typeof stripeService.createVendorBalanceCheckoutSession, 'function');

  try {
    const balanceSession = await stripeService.createVendorBalanceCheckoutSession({
      _id: '507f191e810c19729de860eb',
      businessName: 'Zuri Couture',
      email: 'zuri@example.com',
      refCode: 'ACWS-2027-VND-ZURI1',
      paymentTier: 'standard',
      balanceAmountInPounds: 120,
    });
    assert(balanceSession.checkoutUrl !== null);
    console.log(`✓ Vendor 30% Balance Checkout Session created: ${balanceSession.checkoutUrl}`);
  } catch (err: any) {
    if (err.type === 'StripeConnectionError' || err.code === 'ENOTFOUND') {
      console.log('ℹ Vendor 30% balance Stripe API live call skipped (sandbox/offline environment).');
    } else {
      throw err;
    }
  }
  console.log('✓ Vendor split payment schemas and balance handlers verified.');

  // Test 11: Env Sanitization Guard (prevents ERR_INVALID_CHAR on Render)
  console.log('Testing Env Sanitization Guard...');
  const envConfig = require('../config/env').default;
  const origStripeKey = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = ' "sk_test_dirty_key\r\n" ';
  assert.strictEqual(envConfig.stripeSecretKey, 'sk_test_dirty_key');
  process.env.STRIPE_SECRET_KEY = origStripeKey;
  console.log('✓ Env sanitization strips whitespace, newlines, and accidental quotes.');

  console.log('--- ALL STRIPE INTEGRATION TESTS PASSED ---');
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Test execution error:', err);
    process.exit(1);
  });

