import Joi from 'joi';

const baseBalanceSchema = Joi.object({
  context: Joi.string().valid('vendor', 'attendee').optional(),
  refCode: Joi.string().trim().uppercase().empty(['', null]).optional(),
  email: Joi.string().email().lowercase().trim().empty(['', null]).optional(),
  frontendUrl: Joi.string().trim().allow('', null).optional(),
  returnUrl: Joi.string().trim().allow('', null).optional(),
})
  .or('refCode', 'email')
  .messages({
    'object.missing': 'Please provide your booking reference code or registered email address',
  });

export const vendorBalanceLookupSchema = baseBalanceSchema;
export const vendorBalanceCheckoutSchema = baseBalanceSchema;
export const attendeeBalanceLookupSchema = baseBalanceSchema;
export const attendeeBalanceCheckoutSchema = baseBalanceSchema;
export const unifiedBalanceLookupSchema = baseBalanceSchema;
export const unifiedBalanceCheckoutSchema = baseBalanceSchema;
