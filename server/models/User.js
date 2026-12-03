const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: [50, 'Name cannot exceed 50 characters'],
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: [120, 'Email cannot exceed 120 characters'],
    },
    password: {
      type: String,
      default: null,
    },
    googleId: {
      type: String,
      sparse: true,
      default: null,
    },
    avatar: {
      type: String,
      default: null,
    },
    authProvider: {
      type: String,
      enum: ['local', 'google', 'hybrid'],
      default: 'local',
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    unverifiedExpiresAt: {
      type: Date,
      default: undefined,
    },
    otp: {
      type: String,
      default: null,
    },
    otpExpires: {
      type: Date,
      default: null,
    },
    otpAttempts: {
      type: Number,
      default: 0,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
    storageUsed: {
      type: Number,
      default: 0,
    },
    peakStorageBytes: {
      type: Number,
      default: 0,
    },
    storageLimit: {
      type: Number,
      default: 5368709120, // 5 GB
    },
    plan: {
      type: String,
      default: 'trial',
    },
    trialExpiresAt: {
      type: Date,
      default: null,
    },
    trialAlreadyUsed: {
      type: Boolean,
      default: false,
    },
    subscription: {
      planId: { 
        type: String, 
        enum: ['free', 'trial', 'tier_50gb', 'tier_100gb', 'tier_200gb'], 
        default: 'trial' 
      },
      billingCycle: { 
        type: String, 
        enum: ['monthly', 'annual', 'none'], 
        default: 'none' 
      },
      status: { 
        type: String, 
        enum: ['active', 'cancelled', 'past_due', 'expired'], 
        default: 'active' 
      },
      startDate: { 
        type: Date, 
        default: null 
      },
      expiresAt: { 
        type: Date, 
        default: null 
      },
      autoRenew: { 
        type: Boolean, 
        default: false 
      },
      peakStorageBytes: {
        type: Number,
        default: 0
      },
      gracePeriodExpiresAt: {
        type: Date,
        default: null
      },
      dunningStep: {
        type: Number,
        default: 0
      },
      refundCount: {
        type: Number,
        default: 0
      },
      scheduledDowngrade: {
        targetPlanId: { 
          type: String, 
          enum: ['free', 'tier_50gb', 'tier_100gb', null], 
          default: null 
        },
        targetBillingCycle: { 
          type: String, 
          enum: ['monthly', 'annual', null], 
          default: null 
        },
        scheduledAt: { type: Date, default: null }
      }
    },
    isAdmin: {
      type: Boolean,
      default: false,
    },
    resetPasswordToken: {
      type: String,
      default: null,
    },
    resetPasswordExpire: {
      type: Date,
      default: null,
    },
    consentGiven: {
      type: Boolean,
      default: true,
    },
    consentTimestamp: {
      type: Date,
      default: Date.now,
    },
    consentVersion: {
      type: String,
      default: '1.0',
    },
    isAdultConfirmed: {
      type: Boolean,
      default: true,
    },
    twoFactorEnabled: {
      type: Boolean,
      default: false,
    },
    twoFactorSecret: {
      type: String,
      default: null,
      select: false,
    },
    twoFactorBackupCodes: {
      type: [String],
      default: [],
      select: false,
    },
    sessions: {
      type: [
        {
          sessionId: { type: String, required: true },
          deviceLabel: { type: String, default: 'Unknown Device' },
          deviceType: {
            type: String,
            enum: ['desktop', 'mobile', 'tablet', 'tv', 'unknown'],
            default: 'unknown',
          },
          browser: { type: String, default: 'Unknown Browser' },
          os: { type: String, default: 'Unknown OS' },
          ipAddress: { type: String, default: '' },
          createdAt: { type: Date, default: Date.now },
          lastActiveAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

userSchema.index({ unverifiedExpiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
