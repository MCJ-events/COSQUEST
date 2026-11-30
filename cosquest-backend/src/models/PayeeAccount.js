const mongoose = require('mongoose');

/**
 * A member's prize payout account at Trolley. CosQuest keeps only the Trolley
 * recipient id and its status: bank details, address and tax forms stay at Trolley.
 */
const payeeAccountSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: String, enum: ['trolley'], default: 'trolley' },
    recipientId: { type: String, required: true },
    status: { type: String, default: 'incomplete' }, // Trolley: active | incomplete | suspended | blocked ...
    compliance: { type: String, default: null }, // sanctions screening: pending | review | verified | blocked
    checkedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

payeeAccountSchema.index({ user: 1 }, { unique: true });
payeeAccountSchema.index({ recipientId: 1 }, { unique: true });

module.exports = mongoose.model('PayeeAccount', payeeAccountSchema);
