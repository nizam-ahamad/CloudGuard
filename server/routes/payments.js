const express = require('express');
const mongoose = require('mongoose');
const axios = require('axios');
const crypto = require('crypto');
const auth = require('../middleware/auth');
const User = require('../models/User');
const Payment = require('../models/Payment');
const DeletedAccountLog = require('../models/DeletedAccountLog');
const { hashDeletedEmail } = require('../models/DeletedAccountLog');
const {
  sendSubscriptionEmail,
  buildCloudGuardEmail,
  generatePurchaseEmail,
  generateUpgradeEmail,
  generateScheduledDowngradeEmail,
  generateDowngradeRevocationEmail,
  sendScheduledDowngradeEmail,
  sendDowngradeRevocationEmail,
  sendRefundAcknowledgmentEmail,
  getClientUrl,
  getBackendUrl
} = require('../utils/emailService');

const router = express.Router();

// Safely drop legacy non-sparse invoiceNumber_1 index and re-sync sparse index
Payment.collection.dropIndex('invoiceNumber_1')
  .catch(() => {})
  .then(() => Payment.syncIndexes().catch(() => {}));

const isProductionCashfree =
  String(process.env.CASHFREE_ENV || '').trim().toUpperCase() === 'PRODUCTION';

const CASHFREE_BASE_URL = isProductionCashfree
  ? 'https://api.cashfree.com/pg'
  : 'https://sandbox.cashfree.com/pg';

const REFUND_MAX_PEAK_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB (2,147,483,648 bytes)

const PLAN_CATALOG = {
  tier_50gb: {
    id: 'tier_50gb',
    name: 'Essential Vault',
    storageGB: 50,
    storageBytes: 50 * 1024 * 1024 * 1024,
    monthlyPrice: 49,
    annualPrice: 499
  },
  tier_100gb: {
    id: 'tier_100gb',
    name: 'Pro Vault',
    storageGB: 100,
    storageBytes: 100 * 1024 * 1024 * 1024,
    monthlyPrice: 99,
    annualPrice: 999
  },
  tier_200gb: {
    id: 'tier_200gb',
    name: 'Ultra Vault',
    storageGB: 200,
    storageBytes: 200 * 1024 * 1024 * 1024,
    monthlyPrice: 189,
    annualPrice: 1899
  }
};

const PLAN_QUOTAS = {
  tier_50gb: 50 * 1024 * 1024 * 1024,
  tier_100gb: 100 * 1024 * 1024 * 1024,
  tier_200gb: 200 * 1024 * 1024 * 1024,
};

/**
 * Calculates transition type, payable amount, and target expiration
 */
function calculateTierTransition(user, targetPlanId, targetBillingCycle) {
  const currentPlanId = user.subscription?.planId || user.plan || 'free';
  const currentCycle = user.subscription?.billingCycle || 'none';
  const currentExpiresAt = user.subscription?.expiresAt ? new Date(user.subscription.expiresAt) : null;
  const isCurrentlyActive = user.subscription?.status === 'active' && currentExpiresAt && currentExpiresAt > new Date();

  const targetPlan = PLAN_CATALOG[targetPlanId];
  if (!targetPlan) throw new Error('Invalid target plan identifier');

  // Case 1: Fresh Purchase or Expired/Free User
  if (!isCurrentlyActive || currentPlanId === 'free' || !PLAN_CATALOG[currentPlanId]) {
    const amount = targetBillingCycle === 'annual' ? targetPlan.annualPrice : targetPlan.monthlyPrice;
    const durationDays = targetBillingCycle === 'annual' ? 365 : 30;
    return {
      transitionType: 'NEW_SUBSCRIPTION',
      payableAmount: amount,
      targetExpiresAt: new Date(Date.now() + durationDays * 86400000),
      isImmediateQuota: true
    };
  }

  const currentPlan = PLAN_CATALOG[currentPlanId];
  const daysRemaining = Math.max(0, Math.ceil((currentExpiresAt.getTime() - Date.now()) / 86400000));
  const renewalWindowDays = currentCycle === 'annual' ? 15 : 7;

  // Case 2: Same Plan & Same Cycle (Renewal)
  if (currentPlanId === targetPlanId && currentCycle === targetBillingCycle) {
    const amount = targetBillingCycle === 'annual' ? targetPlan.annualPrice : targetPlan.monthlyPrice;
    const durationDays = targetBillingCycle === 'annual' ? 365 : 30;
    return {
      transitionType: 'STACKED_RENEWAL',
      payableAmount: amount,
      targetExpiresAt: new Date(currentExpiresAt.getTime() + durationDays * 86400000),
      isImmediateQuota: true
    };
  }

  // Rule 1: Block Mid-Cycle Annual -> Monthly Conversion (Option A — Zero Loophole)
  if (currentCycle === 'annual' && targetBillingCycle === 'monthly') {
    if (daysRemaining > 15) {
      return {
        transitionType: 'BLOCKED_ANNUAL_TO_MONTHLY',
        allowed: false,
        effectiveDate: currentExpiresAt,
        message: 'Annual plans cannot switch to monthly mid-cycle. Upgrade to an Annual tier today or switch to Monthly within 15 days of renewal.'
      };
    }

    // Renewal window (daysRemaining <= 15)
    if (targetPlan.storageGB < currentPlan.storageGB) {
      return {
        transitionType: 'SCHEDULED_DOWNGRADE',
        payableAmount: 0,
        targetExpiresAt: currentExpiresAt,
        effectiveDate: currentExpiresAt,
        isImmediateQuota: false
      };
    }

    return {
      transitionType: 'CYCLE_SWITCH_PREPAID',
      payableAmount: targetPlan.monthlyPrice,
      targetExpiresAt: new Date(currentExpiresAt.getTime() + 30 * 86400000),
      isImmediateQuota: true,
      daysRemaining
    };
  }

  // Rule 3: All Capacity Downgrades (targetPlan.storageGB < currentPlan.storageGB)
  if (targetPlan.storageGB < currentPlan.storageGB) {
    return {
      transitionType: 'SCHEDULED_DOWNGRADE',
      payableAmount: 0, // No payment today; deferred to cycle end
      targetExpiresAt: currentExpiresAt,
      effectiveDate: currentExpiresAt,
      isImmediateQuota: false
    };
  }

  // Rule 2: Monthly -> Annual Upgrades / Same-Tier Switches (targetPlan.storageGB >= currentPlan.storageGB)
  if (currentCycle === 'monthly' && targetBillingCycle === 'annual' && targetPlan.storageGB >= currentPlan.storageGB) {
    return {
      transitionType: 'CYCLE_UPGRADE',
      payableAmount: targetPlan.annualPrice,
      targetExpiresAt: new Date(currentExpiresAt.getTime() + 365 * 86400000),
      isImmediateQuota: true
    };
  }

  // Rule 4: Same-Cycle Upgrades (targetPlan.storageGB > currentPlan.storageGB && currentCycle === targetBillingCycle)
  if (targetPlan.storageGB > currentPlan.storageGB && currentCycle === targetBillingCycle) {
    if (daysRemaining <= renewalWindowDays) {
      const amount = targetBillingCycle === 'annual' ? targetPlan.annualPrice : targetPlan.monthlyPrice;
      const durationDays = targetBillingCycle === 'annual' ? 365 : 30;
      return {
        transitionType: 'RENEWAL_UPGRADE',
        payableAmount: amount,
        targetExpiresAt: new Date(currentExpiresAt.getTime() + durationDays * 86400000),
        daysRemaining,
        isImmediateQuota: true
      };
    }

    // Monthly to Monthly Mid-Cycle Upgrade (Delta Price, Preserves Expiry)
    if (currentCycle === 'monthly') {
      const deltaAmount = targetPlan.monthlyPrice - currentPlan.monthlyPrice;
      return {
        transitionType: 'MONTHLY_UPGRADE',
        payableAmount: Math.max(1, deltaAmount),
        targetExpiresAt: currentExpiresAt, // Retain existing cycle end
        daysRemaining,
        isImmediateQuota: true
      };
    }

    // Annual to Annual Mid-Cycle Upgrade (Co-Termed Delta Math)
    if (currentCycle === 'annual') {
      const annualPriceDiff = targetPlan.annualPrice - currentPlan.annualPrice;
      const coTermedDelta = Math.round((annualPriceDiff / 365) * daysRemaining);
      const payableAmount = Math.max(50, coTermedDelta); // Gateway floor ₹50
      return {
        transitionType: 'ANNUAL_UPGRADE',
        payableAmount,
        targetExpiresAt: currentExpiresAt, // Preserve annual anniversary
        daysRemaining,
        isImmediateQuota: true
      };
    }
  }

  // Fallback default
  const defaultAmount = targetBillingCycle === 'annual' ? targetPlan.annualPrice : targetPlan.monthlyPrice;
  return {
    transitionType: 'STANDARD_PURCHASE',
    payableAmount: defaultAmount,
    targetExpiresAt: new Date(Date.now() + (targetBillingCycle === 'annual' ? 365 : 30) * 86400000),
    isImmediateQuota: true
  };
}

/**
 * POST /api/payments/preview-transition
 * Returns prorated payable amounts, quota actions, and target expiry dates
 */
router.post('/preview-transition', auth, async (req, res) => {
  try {
    const { targetPlanId, targetBillingCycle } = req.body;
    const userId = req.user?.id || req.user?._id;
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const transition = calculateTierTransition(user, targetPlanId, targetBillingCycle);
    const targetPlan = PLAN_CATALOG[targetPlanId];

    return res.json({
      success: true,
      currentPlanId: user.subscription?.planId || user.plan,
      currentBillingCycle: user.subscription?.billingCycle,
      targetPlanId,
      targetBillingCycle,
      targetStorageGB: targetPlan?.storageGB,
      ...transition
    });
  } catch (err) {
    console.error('[Preview Transition Error]:', err.message);
    return res.status(500).json({ error: err.message || 'Failed to calculate plan transition' });
  }
});

/**
 * POST /api/payments/create-order
 */
router.post('/create-order', auth, async (req, res) => {
  try {
    const { planId, billingCycle } = req.body;
    const userId = req.user?.id || req.user?._id;
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const targetCycle = billingCycle === 'annual' ? 'annual' : 'monthly';
    const transition = calculateTierTransition(user, planId, targetCycle);

    // Reject blocked mid-cycle Annual -> Monthly transitions
    if (transition.transitionType === 'BLOCKED_ANNUAL_TO_MONTHLY' || transition.allowed === false) {
      return res.status(400).json({
        error: transition.message || 'Annual plans cannot switch to monthly mid-cycle. Upgrade to an Annual tier today or switch to Monthly within 15 days of renewal.',
        transitionType: transition.transitionType,
        effectiveDate: transition.effectiveDate
      });
    }

    // If transition is a deferred downgrade (Payable = 0)
    if (transition.payableAmount === 0 || transition.transitionType === 'SCHEDULED_DOWNGRADE') {
      if (!user.subscription) user.subscription = {};
      user.subscription.scheduledDowngrade = {
        targetPlanId: planId,
        targetBillingCycle: targetCycle,
        scheduledAt: new Date()
      };
      await user.save();

      // Scenario 3: Dispatch Scheduled Downgrade Confirmation Email
      const targetPlanObj = PLAN_CATALOG[planId] || { name: planId, storageGB: 5 };
      const clientBaseUrl = getClientUrl(req.headers.origin);
      sendScheduledDowngradeEmail(user, targetPlanObj, user.subscription.expiresAt, clientBaseUrl).catch(err => {
        console.error('[Scheduled Downgrade Email Error]:', err.message);
      });

      return res.json({
        success: true,
        isDowngradeScheduled: true,
        message: `Your downgrade to ${PLAN_CATALOG[planId]?.name || planId} is scheduled for ${new Date(user.subscription.expiresAt).toLocaleDateString('en-IN')}. You will retain your current storage until then.`,
        effectiveDate: user.subscription.expiresAt
      });
    }

    // Otherwise, generate a Cashfree order for the exact payable delta
    const orderId = `order_${Date.now()}_${user._id.toString().slice(-6)}`;
    const storageGB = PLAN_CATALOG[planId]?.storageGB || 50;

    const rawPlatform = Array.isArray(req.headers['x-cloudguard-platform'])
      ? req.headers['x-cloudguard-platform'].join(',')
      : req.headers['x-cloudguard-platform'];
    const platformTokens = String(rawPlatform || '')
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean);
    const isNativeAndroidApp =
      req.body?.mobileReturn === true ||
      req.body?.isMobileApp === true ||
      /CloudGuardApp/i.test(req.get('user-agent') || '') ||
      platformTokens.includes('android');
    const apiBase = (
      process.env.BACKEND_URL ||
      process.env.API_PUBLIC_URL ||
      'https://api.cloudguard.site'
    ).replace(/\/+$/, '');
    const returnUrl = isNativeAndroidApp
      ? `${apiBase}/api/payments/mobile-return?order_id={order_id}`
      : `${getClientUrl(req.headers.origin)}/dashboard?order_id={order_id}`;

    const payload = {
      order_id: orderId,
      order_amount: Number(transition.payableAmount),
      order_currency: 'INR',
      customer_details: {
        customer_id: user._id.toString(),
        customer_email: user.email || 'support@cloudguard.site',
        customer_phone: user.phone || '9999999999',
        customer_name: user.name || 'CloudGuard User'
      },
      order_meta: {
        return_url: returnUrl,
        notify_url: `${getBackendUrl()}/api/payments/webhook`,
      },
      order_note: `CloudGuard|${planId}|${targetCycle}|${storageGB}GB|${transition.transitionType}`
    };

    const response = await axios.post(`${CASHFREE_BASE_URL}/orders`, payload, {
      headers: {
        'x-client-id': process.env.CASHFREE_APP_ID,
        'x-client-secret': process.env.CASHFREE_SECRET_KEY,
        'x-api-version': '2023-08-01',
        'Content-Type': 'application/json'
      }
    });

    // Pre-create pending payment record so it is tracked immediately (omitting invoiceNumber until confirmed PAID)
    try {
      await Payment.create({
        userId: user._id,
        orderId: response.data.order_id,
        planId,
        planName: `${PLAN_CATALOG[planId]?.name || planId} (${storageGB} GB)`,
        storageGB,
        billingCycle: targetCycle,
        amount: Number(transition.payableAmount),
        currency: 'INR',
        status: 'PENDING',
        customerDetails: {
          name: user.name || 'CloudGuard User',
          email: user.email
        },
        periodStart: new Date(),
        periodEnd: transition.targetExpiresAt || new Date(Date.now() + (targetCycle === 'annual' ? 365 : 30) * 86400000)
      });
    } catch (saveErr) {
      console.warn('[Create Order Payment Record Warning]:', saveErr.message);
    }

    return res.json({
      success: true,
      orderId: response.data.order_id,
      paymentSessionId: response.data.payment_session_id,
      transitionType: transition.transitionType,
      payableAmount: transition.payableAmount,
      cashfreeEnv: isProductionCashfree ? 'production' : 'sandbox',
    });
  } catch (err) {
    console.error('[Cashfree Order Error]:', err.response?.data || err.message);
    return res.status(500).json({
      error: err.response?.data?.message || err.message || 'Failed to initialize payment order'
    });
  }
});

/**
 * Helper to generate a unique sequential invoice number: CG-INV-YYYY-XXXX
 */
async function generateUniqueInvoiceNumber() {
  const year = new Date().getFullYear();
  let count = await Payment.countDocuments({
    status: 'PAID',
    invoiceNumber: { $exists: true, $ne: null }
  });
  let candidate = `CG-INV-${year}-${String(count + 1).padStart(4, '0')}`;
  let exists = await Payment.exists({ invoiceNumber: candidate });
  while (exists) {
    count++;
    candidate = `CG-INV-${year}-${String(count + 1).padStart(4, '0')}`;
    exists = await Payment.exists({ invoiceNumber: candidate });
  }
  return candidate;
}

/**
 * Idempotent order activation helper
 * Used by both GET /api/payments/verify/:orderId and POST /api/payments/webhook.
 * Guarantees that even with concurrent verify and webhook calls,
 * subscription is extended exactly once and confirmation email is dispatched.
 */
async function activatePaidCashfreeOrder(orderData, clientOrigin = '') {
  let order = orderData;
  const orderId =
    typeof orderData === 'string'
      ? orderData
      : (orderData?.order_id || orderData?.orderId || orderData?.data?.order?.order_id);

  if (!orderId) {
    throw new Error('Order ID is required to activate Cashfree order');
  }

  // Fetch full authoritative order details from Cashfree if incomplete
  if (!order || typeof order === 'string' || !order.order_status) {
    const response = await axios.get(`${CASHFREE_BASE_URL}/orders/${orderId}`, {
      headers: {
        'x-client-id': process.env.CASHFREE_APP_ID,
        'x-client-secret': process.env.CASHFREE_SECRET_KEY,
        'x-api-version': '2023-08-01',
      },
    });
    order = response.data;
  }

  if (order.order_status !== 'PAID') {
    return { success: false, status: order.order_status };
  }

  // Determine plan and cycle from order_tags, order_note, or order_amount
  const note = order.order_note || '';
  const tags = order.order_tags || {};
  const parts = note.split('|');
  let planId = tags.plan_id || tags.planId || parts[1] || '';
  let cycle = tags.billing_cycle || tags.billingCycle || parts[2] || '';
  const transitionType = parts[4] || 'STANDARD';

  // Normalize aliases
  if (planId === 'essential') planId = 'tier_50gb';
  if (planId === 'pro') planId = 'tier_100gb';
  if (planId === 'ultra') planId = 'tier_200gb';

  const orderAmount = Number(order.order_amount || 0);

  // Fallback plan & cycle resolution based on authoritative order amount
  if (!PLAN_CATALOG[planId]) {
    if (orderAmount === 999 || (orderAmount >= 900 && orderAmount <= 1100)) {
      planId = 'tier_100gb';
      cycle = 'annual';
    } else if (orderAmount === 499 || (orderAmount >= 450 && orderAmount <= 550)) {
      planId = 'tier_50gb';
      cycle = 'annual';
    } else if (orderAmount === 1899 || (orderAmount >= 1700 && orderAmount <= 2000)) {
      planId = 'tier_200gb';
      cycle = 'annual';
    } else if (orderAmount === 189) {
      planId = 'tier_200gb';
      cycle = 'monthly';
    } else if (orderAmount === 99) {
      planId = 'tier_100gb';
      cycle = 'monthly';
    } else if (orderAmount === 49) {
      planId = 'tier_50gb';
      cycle = 'monthly';
    } else {
      planId = 'tier_50gb';
      cycle = orderAmount > 300 ? 'annual' : 'monthly';
    }
  }

  if (!cycle || (cycle !== 'annual' && cycle !== 'monthly')) {
    cycle = orderAmount > 300 ? 'annual' : 'monthly';
  }

  const targetPlan = PLAN_CATALOG[planId] || PLAN_CATALOG.tier_50gb;

  // Resolve target user
  let user = null;
  const customerId = order.customer_details?.customer_id;
  const customerEmail = order.customer_details?.customer_email;

  if (customerId && mongoose.Types.ObjectId.isValid(customerId)) {
    user = await User.findById(customerId);
  }
  if (!user && customerEmail) {
    user = await User.findOne({ email: customerEmail.toLowerCase().trim() });
  }
  if (!user) {
    const existingForUser = await Payment.findOne({ orderId }).select('userId');
    if (existingForUser?.userId) {
      user = await User.findById(existingForUser.userId);
    }
  }

  if (!user) {
    console.error(`[Order Activation Error]: User could not be resolved for order ${orderId} (customer_id: ${customerId}, customer_email: ${customerEmail})`);
    throw new Error('User not found for payment fulfillment');
  }

  // Atomic idempotency claim: prevent concurrent verify & webhook from double-stacking expiry or emails
  let paymentRecord = await Payment.findOneAndUpdate(
    { orderId, status: { $nin: ['PAID', 'PROCESSING'] } },
    { $set: { status: 'PROCESSING' } },
    { new: true }
  );

  if (!paymentRecord) {
    const existingPayment = await Payment.findOne({ orderId });
    if (existingPayment) {
      if (existingPayment.status === 'PAID') {
        return {
          success: true,
          status: 'PAID',
          storageLimit: user.storageLimit,
          subscription: user.subscription,
          invoiceNumber: existingPayment.invoiceNumber,
          alreadyFulfilled: true,
        };
      }
      if (existingPayment.status === 'PROCESSING') {
        return {
          success: true,
          status: 'PROCESSING',
          storageLimit: user.storageLimit,
          subscription: user.subscription,
          invoiceNumber: existingPayment.invoiceNumber,
          alreadyFulfilled: true,
          inProgress: true,
        };
      }
    }

    // Fallback: create PENDING record if order was placed without a pre-existing row, then claim PROCESSING
    try {
      await Payment.create({
        userId: user._id,
        orderId,
        paymentId: order.cf_order_id ? String(order.cf_order_id) : orderId,
        planId,
        planName: `${targetPlan.name} (${targetPlan.storageGB} GB)`,
        storageGB: targetPlan.storageGB,
        billingCycle: cycle,
        amount: orderAmount,
        currency: 'INR',
        status: 'PENDING',
        customerDetails: {
          name: order.customer_details?.customer_name || user.name || 'CloudGuard Subscriber',
          email: order.customer_details?.customer_email || user.email,
        },
        periodStart: new Date(),
        periodEnd: new Date(),
      });
    } catch (dupErr) {
      if (dupErr.code !== 11000) {
        throw dupErr;
      }
    }

    paymentRecord = await Payment.findOneAndUpdate(
      { orderId, status: { $nin: ['PAID', 'PROCESSING'] } },
      { $set: { status: 'PROCESSING' } },
      { new: true }
    );

    if (!paymentRecord) {
      const racedPayment = await Payment.findOne({ orderId });
      return {
        success: true,
        status: racedPayment?.status === 'PAID' ? 'PAID' : 'PROCESSING',
        storageLimit: user.storageLimit,
        subscription: user.subscription,
        invoiceNumber: racedPayment?.invoiceNumber,
        alreadyFulfilled: true,
      };
    }
  }

  let newExpiresAt;
  let invoiceNumber;
  let lineItemTitle;

  try {
    // Re-read user inside claimed lock so we never compute against stale subscription expiry
    const freshUser = await User.findById(user._id);
    if (freshUser) user = freshUser;

    // Calculate new target expiration date
    const currentExpiresAt = user.subscription?.expiresAt ? new Date(user.subscription.expiresAt) : null;
    const isCurrentlyActive = user.subscription?.status === 'active' && currentExpiresAt && currentExpiresAt > new Date();

    if ((transitionType === 'MONTHLY_UPGRADE' || transitionType === 'ANNUAL_UPGRADE') && isCurrentlyActive) {
      newExpiresAt = currentExpiresAt; // Preserve existing cycle anniversary
    } else if (transitionType === 'CYCLE_UPGRADE' && isCurrentlyActive) {
      newExpiresAt = new Date(currentExpiresAt.getTime() + 365 * 86400000); // Additive 365 days
    } else if (
      (transitionType === 'STACKED_RENEWAL' ||
        transitionType === 'RENEWAL_UPGRADE' ||
        transitionType === 'CYCLE_SWITCH_PREPAID') &&
      isCurrentlyActive
    ) {
      newExpiresAt = new Date(currentExpiresAt.getTime() + (cycle === 'annual' ? 365 : 30) * 86400000);
    } else {
      // New subscription, trial conversion, or expired user
      newExpiresAt = new Date(Date.now() + (cycle === 'annual' ? 365 : 30) * 86400000);
    }

    // Generate unique sequential invoice number
    invoiceNumber = paymentRecord?.invoiceNumber;
    if (!invoiceNumber && orderAmount > 0) {
      invoiceNumber = await generateUniqueInvoiceNumber();
    }

    lineItemTitle = `${targetPlan.name} (${targetPlan.storageGB} GB)`;
    if (transitionType === 'ANNUAL_UPGRADE') lineItemTitle += ' — Mid-Cycle Co-Termed Upgrade';
    else if (transitionType === 'MONTHLY_UPGRADE') lineItemTitle += ' — Mid-Cycle Monthly Upgrade Delta';
    else if (transitionType === 'RENEWAL_UPGRADE') lineItemTitle += ' — Tier Upgrade + Cycle Renewal';
    else if (transitionType === 'CYCLE_SWITCH_PREPAID') lineItemTitle += ' — Monthly Cycle Switch (+30 Days)';
    else if (transitionType === 'CYCLE_UPGRADE') lineItemTitle += ' — Annual Upgrade (+365 Days)';

    // Update user plan, storage quota, and subscription before sealing Payment as PAID
    const isNewSubscription =
      !user.subscription ||
      user.subscription.planId === 'free' ||
      user.subscription.planId === 'trial' ||
      user.subscription.status === 'expired';

    user.plan = planId;
    user.storageLimit = targetPlan.storageBytes;
    user.trialAlreadyUsed = true;
    user.trialExpiresAt = null; // Clear evaluation trial timer on plan purchase
    user.subscription = {
      planId,
      billingCycle: cycle,
      status: 'active',
      startDate: isNewSubscription ? new Date() : (user.subscription?.startDate || new Date()),
      expiresAt: newExpiresAt,
      autoRenew: false,
      cancelAtPeriodEnd: false,
      peakStorageBytes: isNewSubscription
        ? (user.storageUsed || 0)
        : Math.max(user.storageUsed || 0, user.subscription?.peakStorageBytes || 0),
      gracePeriodExpiresAt: null,
      dunningStep: 0,
      refundCount: user.subscription?.refundCount || 0,
      scheduledDowngrade: { targetPlanId: null, targetBillingCycle: null, scheduledAt: null },
    };
    await user.save();

    paymentRecord.status = 'PAID';
    paymentRecord.paymentId = order.cf_order_id ? String(order.cf_order_id) : (paymentRecord.paymentId || orderId);
    if (invoiceNumber && !paymentRecord.invoiceNumber) {
      paymentRecord.invoiceNumber = invoiceNumber;
    }
    paymentRecord.periodStart = paymentRecord.periodStart || new Date();
    paymentRecord.periodEnd = newExpiresAt;
    paymentRecord.planName = lineItemTitle;
    await paymentRecord.save();
  } catch (fulfillErr) {
    await Payment.updateOne(
      { orderId, status: 'PROCESSING' },
      { $set: { status: 'PENDING' } }
    ).catch(() => {});
    throw fulfillErr;
  }

  // Dispatch and await transactional confirmation + Bill of Supply email
  const invoiceBaseUrl = getBackendUrl();
  const invoiceUrl = `${invoiceBaseUrl}/api/payments/invoice/${orderId}`;
  const invNum = paymentRecord?.invoiceNumber || invoiceNumber || 'CG-INV-PENDING';

  try {
    let emailResult;
    if (transitionType === 'ANNUAL_UPGRADE' || transitionType === 'MONTHLY_UPGRADE') {
      const { subject, html } = generateUpgradeEmail({
        user,
        targetPlan,
        cycle,
        deltaAmount: orderAmount,
        invoiceNumber: invNum,
        expiresAt: newExpiresAt,
        invoiceUrl,
      });
      emailResult = await sendSubscriptionEmail({ to: user.email, subject, html });
    } else {
      const { subject, html } = generatePurchaseEmail({
        user,
        targetPlan,
        cycle,
        orderAmount,
        invoiceNumber: invNum,
        expiresAt: newExpiresAt,
        invoiceUrl,
      });
      emailResult = await sendSubscriptionEmail({ to: user.email, subject, html });
    }

    if (emailResult && emailResult.success) {
      console.log(`[Billing Email Success] Sent receipt to ${user.email} for order ${orderId} | Resend ID: ${emailResult.id || 'dry-run'}`);
    } else {
      console.error(`[Billing Email Failed] Failed to send receipt to ${user.email} for order ${orderId}:`, emailResult?.error);
    }
  } catch (emailErr) {
    console.error(`[Billing Email Exception] Failed to send receipt to ${user.email} for order ${orderId}:`, emailErr.message);
  }

  return {
    success: true,
    status: 'PAID',
    storageLimit: user.storageLimit,
    subscription: user.subscription,
    invoiceNumber: paymentRecord?.invoiceNumber || invoiceNumber,
    alreadyFulfilled: false,
  };
}

const fulfillCashfreeOrder = activatePaidCashfreeOrder;

/**
 * GET /api/payments/mobile-return
 * Public deep-link bounce page loaded inside Chrome Custom Tabs after Cashfree checkout.
 */
router.get('/mobile-return', (req, res) => {
  const orderId = String(req.query.order_id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const deepLinkUrl = orderId
    ? `cloudguard://payment-return?order_id=${orderId}`
    : 'cloudguard://payment-return';
  const intentUrl = orderId
    ? `intent://payment-return?order_id=${orderId}#Intent;scheme=cloudguard;package=site.cloudguard.cloudguard_mobile;end`
    : 'intent://payment-return#Intent;scheme=cloudguard;package=site.cloudguard.cloudguard_mobile;end';

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:"
  );

  return res.status(200).send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>Returning to CloudGuard</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      background: #09090b;
      color: #fafafa;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    body {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 380px;
      background: #141416;
      border: 1px solid #27272a;
      border-radius: 16px;
      padding: 28px 22px;
      text-align: center;
      box-shadow: 0 24px 48px rgba(0, 0, 0, 0.65);
    }
    .badge {
      display: inline-block;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #a1a1aa;
      border: 1px solid #27272a;
      border-radius: 9999px;
      padding: 4px 10px;
      margin-bottom: 14px;
    }
    h1 {
      margin: 0 0 8px 0;
      font-size: 18px;
      font-weight: 700;
      color: #ffffff;
    }
    p {
      margin: 0 0 20px 0;
      font-size: 13px;
      line-height: 1.5;
      color: #a1a1aa;
    }
    .order-id {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: #d4d4d8;
      background: #1c1c1f;
      border: 1px solid #27272a;
      border-radius: 8px;
      padding: 6px 10px;
      margin-bottom: 20px;
      word-break: break-all;
    }
    .cta {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      padding: 12px 16px;
      border-radius: 12px;
      background: #ffffff;
      color: #09090b;
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="badge">CloudGuard</div>
    <h1>Payment Completed &mdash; Returning to CloudGuard...</h1>
    <p>Tap below if Chrome does not return to the app automatically.</p>
    ${orderId ? `<div class="order-id">Order: ${orderId}</div>` : ''}
    <a class="cta" href="${deepLinkUrl}">Return to CloudGuard</a>
  </main>
  <script>
    (function () {
      var customUrl = 'cloudguard://payment-return?order_id=' + encodeURIComponent(${JSON.stringify(orderId)});
      var intentUrl = ${JSON.stringify(intentUrl)};
      try { window.location.replace(customUrl); } catch (_) {}
      setTimeout(function () {
        try { window.location.href = intentUrl; } catch (_) {}
      }, 180);
    })();
  </script>
</body>
</html>`);
});

/**
 * GET /api/payments/verify/:orderId
 */
router.get('/verify/:orderId', auth, async (req, res) => {
  try {
    const { orderId } = req.params;
    const clientOrigin = req.headers.origin || `${req.protocol}://${req.get('host')}`;
    const result = await activatePaidCashfreeOrder(orderId, clientOrigin);
    if (!result.success) {
      return res.json({ success: false, status: result.status });
    }
    return res.json({
      success: true,
      status: 'PAID',
      storageLimit: result.storageLimit,
      subscription: result.subscription,
      invoiceNumber: result.invoiceNumber,
      alreadyFulfilled: Boolean(result.alreadyFulfilled),
    });
  } catch (err) {
    console.error('[Cashfree Verify Error]:', err.response?.data || err.message);
    return res.status(500).json({ error: 'Failed to verify payment' });
  }
});

/**
 * POST /api/payments/webhook
 * Idempotent Cashfree PG webhook handler
 */
router.post('/webhook', async (req, res) => {
  try {
    const signature = req.headers['x-webhook-signature'];
    const timestamp = req.headers['x-webhook-timestamp'];
    const rawBody = req.rawBody || JSON.stringify(req.body || {});

    if (process.env.CASHFREE_SECRET_KEY) {
      if (!signature || !timestamp || typeof signature !== 'string' || typeof timestamp !== 'string') {
        return res.status(401).json({ error: 'Missing webhook signature headers' });
      }
      const generatedSignature = crypto
        .createHmac('sha256', process.env.CASHFREE_SECRET_KEY)
        .update(`${timestamp}${rawBody}`)
        .digest('base64');

      const expectedBuf = Buffer.from(generatedSignature, 'utf8');
      const receivedBuf = Buffer.from(signature, 'utf8');
      if (
        expectedBuf.length !== receivedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, receivedBuf)
      ) {
        console.warn('[Cashfree Webhook] Invalid webhook signature rejected.');
        return res.status(401).json({ error: 'Invalid webhook signature' });
      }
    }

    const payload = req.body || {};
    const orderId =
      payload.data?.order?.order_id ||
      payload.order?.order_id ||
      payload.order_id ||
      payload.data?.order_id;

    if (!orderId) {
      console.warn('[Cashfree Webhook] Missing order_id in webhook payload:', payload);
      return res.status(400).json({ error: 'Missing order_id in webhook payload' });
    }

    // Authoritative check against Cashfree API
    const response = await axios.get(`${CASHFREE_BASE_URL}/orders/${orderId}`, {
      headers: {
        'x-client-id': process.env.CASHFREE_APP_ID,
        'x-client-secret': process.env.CASHFREE_SECRET_KEY,
        'x-api-version': '2023-08-01',
      },
    });

    const authoritativeOrder = response.data;
    if (authoritativeOrder && authoritativeOrder.order_status === 'PAID') {
      const clientOrigin = req.headers.origin || `${req.protocol}://${req.get('host')}`;
      const result = await activatePaidCashfreeOrder(authoritativeOrder, clientOrigin);
      console.log(`[Cashfree Webhook] Successfully activated order ${orderId} | Status: ${result.status}`);
      return res.status(200).json({ received: true, status: 'PAID', activated: true });
    }

    return res.status(200).json({ received: true, status: authoritativeOrder?.order_status || 'UNPAID' });
  } catch (err) {
    console.error('[Cashfree Webhook Error]:', err.response?.data || err.message);
    return res.status(500).json({ error: 'Webhook processing error' });
  }
});

/**
 * POST /api/payments/reconcile-latest
 * Self-healing endpoint: checks the user's most recent unfulfilled order or provided orderId
 * against Cashfree API, activating immediately if confirmed PAID.
 */
router.post('/reconcile-latest', auth, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const { orderId: requestedOrderId } = req.body || {};

    let targetOrderId = requestedOrderId;

    if (!targetOrderId) {
      const latestPayment = await Payment.findOne({
        userId,
        status: { $in: ['PENDING', 'PAID'] },
      }).sort({ createdAt: -1 });

      if (latestPayment) {
        targetOrderId = latestPayment.orderId;
      }
    }

    if (!targetOrderId) {
      return res.status(404).json({
        success: false,
        message: 'No recent payment order found to reconcile',
      });
    }

    // Authoritative fetch from Cashfree
    const response = await axios.get(`${CASHFREE_BASE_URL}/orders/${targetOrderId}`, {
      headers: {
        'x-client-id': process.env.CASHFREE_APP_ID,
        'x-client-secret': process.env.CASHFREE_SECRET_KEY,
        'x-api-version': '2023-08-01',
      },
    });

    const order = response.data;
    if (order.order_status === 'PAID') {
      const clientOrigin = req.headers.origin || `${req.protocol}://${req.get('host')}`;
      const result = await activatePaidCashfreeOrder(order, clientOrigin);
      return res.json({
        success: true,
        reconciled: true,
        status: 'PAID',
        storageLimit: result.storageLimit,
        subscription: result.subscription,
        invoiceNumber: result.invoiceNumber,
      });
    }

    return res.json({
      success: false,
      reconciled: false,
      status: order.order_status,
      message: `Order status on Cashfree is ${order.order_status}`,
    });
  } catch (err) {
    console.error('[Reconcile Latest Error]:', err.response?.data || err.message);
    return res.status(500).json({ error: 'Failed to reconcile payment order' });
  }
});

/**
 * GET /api/payments/subscription-status
 * Returns subscription state and auto-reconciles legacy accounts with upgraded storage
 */
router.get('/subscription-status', auth, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const GB_BYTES = 1024 * 1024 * 1024;
    const currentLimitGB = Math.round((user.storageLimit || 0) / GB_BYTES);

    // Self-heal: If user has >5 GB storage but subscription.planId is still 'free' or missing
    if (currentLimitGB > 5 && (!user.subscription || user.subscription.planId === 'free')) {
      let mappedPlan = 'tier_50gb';
      if (currentLimitGB >= 200) mappedPlan = 'tier_200gb';
      else if (currentLimitGB >= 100) mappedPlan = 'tier_100gb';

      user.plan = mappedPlan;
      user.trialExpiresAt = null;
      user.subscription = {
        planId: mappedPlan,
        billingCycle: user.subscription?.billingCycle && user.subscription.billingCycle !== 'none' 
          ? user.subscription.billingCycle 
          : 'monthly',
        status: 'active',
        startDate: user.subscription?.startDate || new Date(),
        expiresAt: user.subscription?.expiresAt || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        autoRenew: false,
        gracePeriodExpiresAt: null,
        dunningStep: 0,
      };

      await user.save();
    }

    const sub = user.subscription;
    const isAnnual = sub?.billingCycle === 'annual';
    const isPaid = sub?.planId && sub.planId !== 'free';
    const startDate = sub?.startDate ? new Date(sub.startDate) : null;
    const daysSinceStart = startDate ? (Date.now() - startDate.getTime()) / (1000 * 60 * 60 * 24) : Infinity;
    const peakBytes = sub?.peakStorageBytes !== undefined ? sub.peakStorageBytes : (user.storageUsed || 0);

    // Check if user has claimed a prior refund (including prior accounts via DeletedAccountLog)
    let hasPriorRefund = (sub?.refundCount || 0) >= 1;
    if (!hasPriorRefund && user.email) {
      const emailHash = hashDeletedEmail(user.email);
      const priorLog = await DeletedAccountLog.findOne({ emailHash }).select('claimedRefund refundCount').lean();
      if (priorLog?.claimedRefund || (priorLog?.refundCount || 0) >= 1) {
        hasPriorRefund = true;
      }
    }
    if (!hasPriorRefund) {
      const userEmailRegex = user.email ? new RegExp(`^${user.email.trim()}$`, 'i') : null;
      const priorRefundPayment = await Payment.findOne({
        status: 'REFUNDED',
        $or: [
          { userId: user._id },
          ...(userEmailRegex ? [{ 'customerDetails.email': userEmailRegex }] : [])
        ]
      }).select('_id').lean();
      if (priorRefundPayment) {
        hasPriorRefund = true;
      }
    }

    let refundEligible = Boolean(isPaid && isAnnual && daysSinceStart <= 7 && peakBytes <= REFUND_MAX_PEAK_BYTES && !hasPriorRefund);
    let refundIneligibleReason = null;
    if (hasPriorRefund) {
      refundEligible = false;
      refundIneligibleReason = 'Prior Refund Already Claimed';
    } else if (!refundEligible) {
      if (!isPaid) refundIneligibleReason = 'Free / Non-paying Plan';
      else if (!isAnnual) refundIneligibleReason = 'Monthly Plan';
      else if (peakBytes > REFUND_MAX_PEAK_BYTES) refundIneligibleReason = 'Peak Storage Exceeded 2 GB';
      else if (daysSinceStart > 7) refundIneligibleReason = '7-Day Window Expired';
      else refundIneligibleReason = 'Ineligible';
    }

    return res.json({
      success: true,
      subscription: user.subscription,
      plan: user.plan,
      trialExpiresAt: user.trialExpiresAt,
      trialAlreadyUsed: Boolean(user.trialAlreadyUsed),
      storageLimit: user.storageLimit,
      storageUsed: user.storageUsed,
      peakStorageBytes: peakBytes,
      refundEligible,
      refundIneligibleReason,
      hasPriorRefund,
      refundCount: sub?.refundCount || 0,
      refundMaxPeakBytes: REFUND_MAX_PEAK_BYTES,
      userId: user._id
    });
  } catch (err) {
    console.error('[Subscription Status Error]:', err.message);
    return res.status(500).json({ error: 'Failed to retrieve subscription status' });
  }
});

/**
 * POST /api/payments/cancel-subscription
 * Safe cancellation: retains paid storage until expiresAt
 */
router.post('/cancel-subscription', auth, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (!user.subscription || user.subscription.status !== 'active') {
      return res.status(400).json({ error: 'No active subscription found to cancel' });
    }

    user.subscription.status = 'cancelled';
    user.subscription.autoRenew = false;
    await user.save();

    const expiryDateStr = new Date(user.subscription.expiresAt).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });

    const cancelHtml = buildCloudGuardEmail({
      title: 'Subscription Cancelled',
      badge: 'SUBSCRIPTION CANCELLED',
      isUrgent: false,
      contentHtml: `
        <p>Your CloudGuard subscription has been successfully cancelled as requested. You will not be charged again.</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 20px 0;">
          <p style="margin: 0 0 8px 0; font-size: 13px;"><strong>Vault Access:</strong> Full access until <strong>${expiryDateStr}</strong></p>
          <p style="margin: 0; font-size: 13px; color: #64748b;">Your stored files will remain safe. You can resume your subscription anytime before this date to prevent interruption.</p>
        </div>
      `,
      ctaText: 'Resume Subscription',
      ctaUrl: `${getClientUrl()}/pricing`
    });

    sendSubscriptionEmail({
      to: user.email,
      subject: 'Subscription Cancelled — CloudGuard Vault',
      html: cancelHtml
    });

    return res.json({
      success: true,
      message: 'Subscription cancelled. You will continue to have full access to your vault storage until your paid period ends.',
      expiresAt: user.subscription.expiresAt
    });
  } catch (err) {
    console.error('[Cancel Subscription Error]:', err);
    return res.status(500).json({ error: 'Failed to cancel subscription' });
  }
});

/**
 * POST /api/payments/reactivate-subscription
 * Re-activates a cancelled subscription before expiresAt without new payment
 */
router.post('/reactivate-subscription', auth, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (!user.subscription || user.subscription.status !== 'cancelled') {
      return res.status(400).json({ error: 'No cancelled subscription eligible for reactivation' });
    }

    if (user.subscription.expiresAt && new Date(user.subscription.expiresAt) <= new Date()) {
      return res.status(400).json({ error: 'Subscription has already expired. Please select a new plan.' });
    }

    user.subscription.status = 'active';
    user.subscription.gracePeriodExpiresAt = null;
    user.subscription.dunningStep = 0;
    user.trialExpiresAt = null;
    await user.save();

    const renewalDateStr = new Date(user.subscription.expiresAt).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });

    const resumeHtml = buildCloudGuardEmail({
      title: 'Subscription Resumed',
      badge: 'SUBSCRIPTION ACTIVE',
      isUrgent: false,
      contentHtml: `
        <p>Welcome back! Your CloudGuard subscription is active, and your vault storage will continue uninterrupted.</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 20px 0;">
          <p style="margin: 0; font-size: 13px;"><strong>Next Renewal / Cycle End:</strong> ${renewalDateStr}</p>
        </div>
      `,
      ctaText: 'Open Vault',
      ctaUrl: `${getClientUrl()}/dashboard`
    });

    sendSubscriptionEmail({
      to: user.email,
      subject: 'Subscription Resumed — CloudGuard Vault',
      html: resumeHtml
    });

    return res.json({
      success: true,
      message: 'Subscription reactivated successfully. Your vault will continue uninterrupted.',
      subscription: user.subscription
    });
  } catch (err) {
    console.error('[Reactivate Subscription Error]:', err);
    return res.status(500).json({ error: 'Failed to reactivate subscription' });
  }
});

/**
 * GET /api/payments/history
 * Returns list of user invoices and payment records
 */
router.get('/history', auth, async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const history = await Payment.find({
      userId,
      status: 'PAID',
      amount: { $gt: 0 }
    })
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ success: true, history });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to retrieve billing history' });
  }
});

/**
 * GET /api/payments/invoices
 * Invoices list alias for /history
 */
router.get('/invoices', auth, async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const history = await Payment.find({
      userId,
      status: 'PAID',
      amount: { $gt: 0 }
    })
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ success: true, invoices: history, history });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to retrieve invoices' });
  }
});

function normalizePdfPlainText(value) {
  return String(value ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Escape PDF literal strings cleanly once at stream emission time so byte offsets stay exact.
 */
function escapePdfText(value) {
  return String(value ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Word-wrap text on word boundaries to fit within maxChars per PDF column line.
 */
function wrapPdfLines(text, maxChars = 36) {
  const clean = normalizePdfPlainText(text);
  if (!clean) return [''];

  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= maxChars) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          const chunk = word.slice(i, i + maxChars);
          if (chunk.length === maxChars && i + maxChars < word.length) {
            lines.push(chunk);
          } else {
            current = chunk;
          }
        }
      }
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (word.length <= maxChars) {
        current = word;
      } else {
        current = '';
        for (let i = 0; i < word.length; i += maxChars) {
          const chunk = word.slice(i, i + maxChars);
          if (i + maxChars < word.length) {
            lines.push(chunk);
          } else {
            current = chunk;
          }
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

/**
 * Build a zero-dependency A4 PDF 1.4 binary receipt Buffer with exact byte xref offsets.
 */
function buildInvoicePdfBuffer(payment) {
  const invoiceDate = new Date(payment.createdAt || Date.now()).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const periodStart = payment.periodStart
    ? new Date(payment.periodStart).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : invoiceDate;
  const periodEnd = payment.periodEnd
    ? new Date(payment.periodEnd).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'N/A';

  const invoiceNo = String(payment.invoiceNumber || 'N/A');
  const orderId = String(payment.orderId || 'N/A');
  const customerName = String(payment.customerDetails?.name || payment.userId?.name || 'Subscriber');
  const customerEmail = String(payment.customerDetails?.email || payment.userId?.email || 'N/A');
  const periodText = `${periodStart} - ${periodEnd}`;

  let planTitle = String(payment.planName || 'CloudGuard Storage');
  if (payment.storageGB && !new RegExp(`\\b${payment.storageGB}\\s*GB\\b`, 'i').test(planTitle)) {
    planTitle = `${planTitle} (${payment.storageGB} GB)`;
  }
  planTitle = planTitle.replace(/(\(\s*\d+\s*GB\s*\))\s*\1+/gi, '$1').trim();
  const wrappedPlanLines = wrapPdfLines(planTitle, 36);
  const amountFormatted = Number(payment.amount || 0).toFixed(2);

  const ops = [];
  const addText = (font, size, x, y, text, rgb = '0.06 0.09 0.16') => {
    ops.push(`BT /${font} ${size} Tf ${rgb} rg 1 0 0 1 ${x} ${y} Tm (${escapePdfText(text)}) Tj ET`);
  };
  const addLine = (x1, y1, x2, y2, width = 1, rgb = '0.80 0.84 0.88') => {
    ops.push(`${width} w ${rgb} RG ${x1} ${y1} m ${x2} ${y2} l S`);
  };
  const addRectFill = (x, y, w, h, rgb) => {
    ops.push(`${rgb} rg ${x} ${y} ${w} ${h} re f`);
  };

  // Header
  addText('F2', 22, 45, 785, 'CloudGuard', '0.06 0.09 0.16');
  addRectFill(45, 756, 170, 18, '0.88 0.95 1.00');
  addText('F2', 8.5, 53, 762, 'OFFICIAL PAYMENT RECEIPT', '0.01 0.41 0.63');

  addText('F2', 9.5, 365, 792, `Invoice No: ${invoiceNo}`, '0.06 0.09 0.16');
  addText('F1', 9, 365, 777, `Date: ${invoiceDate}`, '0.20 0.25 0.33');
  addText('F1', 8.5, 365, 762, `Order ID: ${orderId}`, '0.39 0.45 0.55');
  addText('F2', 9, 365, 747, 'Status: PAID', '0.09 0.64 0.29');

  addLine(45, 735, 550, 735, 1.5, '0.06 0.09 0.16');

  // Supplier Column (Left)
  addText('F2', 9, 45, 712, 'SOLD BY (SUPPLIER)', '0.39 0.45 0.55');
  addText('F2', 9.5, 45, 696, 'CloudGuard (Proprietor: Nizam Ahamad)', '0.06 0.09 0.16');
  addText('F1', 8.5, 45, 682, 'House No. 120, Main Market, Ward No. 3,', '0.20 0.25 0.33');
  addText('F1', 8.5, 45, 669, 'Shaktifarm, Udham Singh Nagar, Uttarakhand - 263151, India', '0.20 0.25 0.33');
  addText('F1', 8.5, 45, 655, 'Udyam Reg: UDYAM-UK-12-0107479', '0.20 0.25 0.33');
  addText('F1', 8.5, 45, 641, 'Tax Status: GST Exempt (Under Threshold)', '0.20 0.25 0.33');

  // Customer Column (Right)
  addText('F2', 9, 330, 712, 'BILLED TO (CUSTOMER)', '0.39 0.45 0.55');
  addText('F2', 9.5, 330, 696, customerName, '0.06 0.09 0.16');
  addText('F1', 8.5, 330, 682, `Email: ${customerEmail}`, '0.20 0.25 0.33');
  addText('F1', 8.5, 330, 668, 'Country: India', '0.20 0.25 0.33');
  addText('F1', 8.5, 330, 654, 'Payment Gateway: Cashfree Payments', '0.20 0.25 0.33');

  // Line Item Table Header
  addRectFill(45, 588, 505, 22, '0.95 0.96 0.98');
  addLine(45, 588, 550, 588, 1, '0.80 0.84 0.88');
  addText('F2', 8.5, 52, 596, 'Description', '0.20 0.25 0.33');
  addText('F2', 8.5, 290, 596, 'SAC Code', '0.20 0.25 0.33');
  addText('F2', 8.5, 355, 596, 'Billing Period', '0.20 0.25 0.33');
  addText('F2', 8.5, 475, 596, 'Amount', '0.20 0.25 0.33');

  // Line Item Row (dynamically wraps long descriptions)
  const firstRowY = 568;
  const lineHeight = 14;
  wrappedPlanLines.forEach((lineText, idx) => {
    addText('F2', 9.5, 52, firstRowY - idx * lineHeight, lineText, '0.06 0.09 0.16');
  });
  const lastTitleY = firstRowY - (wrappedPlanLines.length - 1) * lineHeight;
  const subtitleY = lastTitleY - lineHeight;
  addText('F1', 8, 52, subtitleY, 'Cloud storage quota and AI malware threat inspection', '0.39 0.45 0.55');

  addText('F1', 9, 295, firstRowY, '998315', '0.20 0.25 0.33');
  addText('F1', 8.5, 355, firstRowY, periodText, '0.20 0.25 0.33');
  addText('F2', 9.5, 475, firstRowY, `INR ${amountFormatted}`, '0.06 0.09 0.16');

  const rowBottomY = subtitleY - 14;
  addLine(45, rowBottomY, 550, rowBottomY, 0.75, '0.89 0.91 0.94');

  // Totals (anchored dynamically below rowBottomY)
  const subtotalY = rowBottomY - 26;
  const taxY = subtotalY - 16;
  const totalsDividerY = taxY - 10;
  const totalPaidY = totalsDividerY - 18;

  addText('F1', 9, 345, subtotalY, 'Subtotal:', '0.39 0.45 0.55');
  addText('F1', 9, 475, subtotalY, `INR ${amountFormatted}`, '0.06 0.09 0.16');
  addText('F1', 9, 345, taxY, 'Tax (GST Exempt):', '0.39 0.45 0.55');
  addText('F1', 9, 475, taxY, 'INR 0.00', '0.06 0.09 0.16');
  addLine(345, totalsDividerY, 550, totalsDividerY, 1.5, '0.06 0.09 0.16');
  addText('F2', 10.5, 345, totalPaidY, 'Total Paid:', '0.06 0.09 0.16');
  addText('F2', 10.5, 475, totalPaidY, `INR ${amountFormatted}`, '0.06 0.09 0.16');

  // Footer
  const footerDividerY = totalPaidY - 38;
  const termsTitleY = footerDividerY - 16;
  addLine(45, footerDividerY, 550, footerDividerY, 0.75, '0.89 0.91 0.94');
  addText('F2', 8.5, 45, termsTitleY, 'Terms & Notes:', '0.28 0.33 0.41');
  addText('F1', 8, 45, termsTitleY - 15, '- Electronically generated official payment receipt. No physical signature required.', '0.39 0.45 0.55');
  addText('F1', 8, 45, termsTitleY - 28, '- Payment verified and settled via Cashfree Payments.', '0.39 0.45 0.55');
  addText('F1', 8, 45, termsTitleY - 41, '- For billing or support queries, contact support@cloudguard.site.', '0.39 0.45 0.55');

  const streamContent = ops.join('\n');
  const streamByteLen = Buffer.byteLength(streamContent, 'utf8');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n';
  const chunks = [Buffer.from(header, 'utf8')];
  let byteOffset = chunks[0].length;
  const offsets = [];

  for (const objStr of objects) {
    offsets.push(byteOffset);
    const objBuf = Buffer.from(objStr, 'utf8');
    chunks.push(objBuf);
    byteOffset += objBuf.length;
  }

  const xrefOffset = byteOffset;
  let xrefStr = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    xrefStr += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  xrefStr += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xrefStr, 'utf8'));

  return Buffer.concat(chunks);
}

/**
 * GET /api/payments/invoices/:id/download
 * Alias for downloading an invoice by orderId or document ID
 */
router.get('/invoices/:id/download', auth, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(String(id))) {
      return res.status(400).send('Invalid invoice ID');
    }

    const payment = await Payment.findById(id).select('orderId status amount userId');
    if (
      !payment ||
      String(payment.userId?._id || payment.userId) !== String(rawUserId) ||
      payment.status !== 'PAID' ||
      Number(payment.amount || 0) <= 0
    ) {
      return res.status(404).send('Invoice is only available for completed payments');
    }
    return res.redirect(`/api/payments/invoice/${encodeURIComponent(payment.orderId)}`);
  } catch (err) {
    return res.status(500).send('Failed to process invoice download');
  }
});

/**
 * GET /api/payments/invoice/:orderId
 * Generates an official, print-ready Bill of Supply (Invoice) as a binary vector PDF
 */
router.get('/invoice/:orderId', auth, async (req, res) => {
  try {
    const rawUserId = req.user?.id || req.user?._id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const rawOrderId = typeof req.params.orderId === 'string' ? req.params.orderId.trim() : '';
    if (!rawOrderId || rawOrderId.length > 128 || /[\s/\\$<>]/.test(rawOrderId)) {
      return res.status(400).send('Invalid orderId');
    }

    const payment = await Payment.findOne({ orderId: rawOrderId }).populate('userId', 'name email');
    if (
      !payment ||
      String(payment.userId?._id || payment.userId) !== String(rawUserId) ||
      payment.status !== 'PAID' ||
      Number(payment.amount || 0) <= 0
    ) {
      return res.status(404).send('Invoice is only available for completed payments');
    }

    const orderId = payment.orderId || rawOrderId;

    if (!payment.invoiceNumber) {
      payment.invoiceNumber = await generateUniqueInvoiceNumber();
      await payment.save();
    }

    const safeName = String(payment.invoiceNumber || payment.orderId || orderId).replace(/[^a-zA-Z0-9._-]/g, '_');
    const pdfBuffer = buildInvoicePdfBuffer(payment);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.send(pdfBuffer);
  } catch (err) {
    console.error('Invoice PDF Generation Error:', err);
    if (!res.headersSent) {
      return res.status(500).send('Failed to generate invoice');
    }
  }
});

/**
 * POST /api/payments/cancel-scheduled-downgrade
 * Allows user to revoke a pending downgrade and retain their active tier
 */
router.post('/cancel-scheduled-downgrade', auth, async (req, res) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (!user.subscription?.scheduledDowngrade?.targetPlanId) {
      return res.status(400).json({ error: 'No scheduled downgrade found on this account.' });
    }

    user.subscription.scheduledDowngrade = {
      targetPlanId: null,
      targetBillingCycle: null,
      scheduledAt: null
    };

    await user.save();

    // Scenario 4: Dispatch Scheduled Downgrade Cancellation Notice
    const activePlanName = PLAN_CATALOG[user.subscription?.planId]?.name || user.plan || 'Active Vault Plan';
    const baseUrl = getClientUrl(req.headers.origin);
    sendDowngradeRevocationEmail(user, activePlanName, user.subscription?.expiresAt, baseUrl).catch(err => {
      console.error('[Downgrade Cancellation Email Error]:', err.message);
    });

    return res.json({
      success: true,
      message: 'Scheduled downgrade cancelled. You will continue on your current plan on renewal.'
    });
  } catch (err) {
    console.error('[Cancel Downgrade Error]:', err.message);
    return res.status(500).json({ error: 'Failed to cancel scheduled downgrade' });
  }
});

router.calculateTierTransition = calculateTierTransition;
router.PLAN_CATALOG = PLAN_CATALOG;
router.sendSubscriptionEmail = sendSubscriptionEmail;
router.buildCloudGuardEmail = buildCloudGuardEmail;
router.fulfillCashfreeOrder = fulfillCashfreeOrder;
router.activatePaidCashfreeOrder = activatePaidCashfreeOrder;

module.exports = router;
module.exports.router = router;
module.exports.PLAN_CATALOG = PLAN_CATALOG;
module.exports.calculateTierTransition = calculateTierTransition;
module.exports.sendSubscriptionEmail = sendSubscriptionEmail;
module.exports.buildCloudGuardEmail = buildCloudGuardEmail;
module.exports.fulfillCashfreeOrder = fulfillCashfreeOrder;
module.exports.activatePaidCashfreeOrder = activatePaidCashfreeOrder;
