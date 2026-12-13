const Device = require("../models/Device");
const preKeyService = require("./preKeyService");

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

// Soft-revoke: the row stays (unique index on user+deviceId must keep blocking
// identity reuse) but the device can no longer send, receive bundles or publish keys.
async function revokeDevice({ userId, deviceId, reason = "user_revoked", notify }) {
  const device = await Device.findOne({ user: userId, deviceId });
  if (!device) throw httpError(404, "Device not found", "DEVICE_NOT_FOUND");
  if (!device.isActive) return { revoked: false, alreadyRevoked: true };

  device.isActive = false;
  device.revokedAt = new Date();
  device.revokedReason = String(reason).slice(0, 120);
  await device.save();
  await preKeyService.deleteAllForDevice(device._id);

  notify?.(userId, "e2ee:device-revoked", { deviceId });
  return { revoked: true };
}

async function revokeAllExcept({ userId, keepDeviceId, reason = "revoke_all", notify }) {
  const others = await Device.find({ user: userId, isActive: true, deviceId: { $ne: keepDeviceId } }).select("deviceId").lean();
  for (const d of others) {
    await revokeDevice({ userId, deviceId: d.deviceId, reason, notify });
  }
  return { revoked: others.length };
}

// Optional housekeeping: drop devices that have not been seen for a long time.
async function revokeStaleDevices({ olderThanDays = 90, notify } = {}) {
  const cutoff = new Date(Date.now() - olderThanDays * 86400000);
  const stale = await Device.find({ isActive: true, lastSeenAt: { $lt: cutoff } }).select("user deviceId").lean();
  for (const d of stale) {
    await revokeDevice({ userId: d.user, deviceId: d.deviceId, reason: "inactive", notify }).catch(() => {});
  }
  return { revoked: stale.length };
}

module.exports = { revokeDevice, revokeAllExcept, revokeStaleDevices };
