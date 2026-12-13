const mongoose = require("mongoose");

const signedKeySchema = () =>
  new mongoose.Schema(
    {
      keyId: { type: Number, required: true },
      publicKey: { type: String, required: true, trim: true },
      signature: { type: String, required: true, trim: true },
      createdAt: { type: Date, default: Date.now },
      expiresAt: { type: Date, default: null },
    },
    { _id: false }
  );

const deviceSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    deviceId: { type: Number, required: true, min: 1, max: 2147483647 },
    nextPreKeyId: { type: Number, default: 1, min: 1 },
    registrationId: { type: Number, required: true },
    identityKey: { type: String, required: true, trim: true },
    signedPreKey: { type: signedKeySchema(), required: true },
    kyberPreKey: { type: signedKeySchema(), required: true },
    isActive: { type: Boolean, default: true, index: true },
    lastSeenAt: { type: Date, default: Date.now },

    // --- additive fields (safe for existing documents) ---
    name: { type: String, trim: true, maxlength: 80, default: "" },
    platform: { type: String, enum: ["ios", "android", "web", "unknown"], default: "unknown" },
    keysRotatedAt: { type: Date, default: Date.now },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null, maxlength: 120 },
  },
  { timestamps: true }
);

deviceSchema.index({ user: 1, deviceId: 1 }, { unique: true });
deviceSchema.index({ user: 1, isActive: 1 });

// What other users are allowed to see about a device.
deviceSchema.methods.toPublic = function toPublic() {
  return {
    deviceId: this.deviceId,
    registrationId: this.registrationId,
    identityKey: this.identityKey,
    signedPreKey: this.signedPreKey,
    kyberPreKey: this.kyberPreKey,
  };
};

module.exports = mongoose.models.Device || mongoose.model("Device", deviceSchema);
