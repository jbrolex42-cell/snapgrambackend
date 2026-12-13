const mongoose = require("mongoose");

const CONSUMED_TTL_SECONDS = 7 * 24 * 60 * 60;

const preKeySchema = new mongoose.Schema(
  {
    device: { type: mongoose.Schema.Types.ObjectId, ref: "Device", required: true, index: true },
    keyId: { type: Number, required: true },
    publicKey: { type: String, required: true, trim: true },
    consumed: { type: Boolean, default: false, index: true },
    consumedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

preKeySchema.index({ device: 1, keyId: 1 }, { unique: true });
// Fast "oldest unconsumed key" lookup used by bundle fetch.
preKeySchema.index({ device: 1, consumed: 1, createdAt: 1 });
// Consumed public keys are useless after a while; Device.nextPreKeyId keeps IDs
// monotonic so deleting them can never cause an ID reuse.
preKeySchema.index({ consumedAt: 1 }, { expireAfterSeconds: CONSUMED_TTL_SECONDS });

module.exports = mongoose.models.PreKey || mongoose.model("PreKey", preKeySchema);
