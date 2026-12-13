const Device = require("../models/Device");
const preKeyService = require("./preKeyService");
const revocation = require("./deviceRevocationService");

const MAX_ACTIVE_DEVICES = 5;
const { httpError, positiveInt, normalizePreKeys } = preKeyService;

const isB64 = (v) => typeof v === "string" && v.trim().length > 0 && /^[A-Za-z0-9+/=_-]+$/.test(v.trim());

function normalizeSigned(value, label) {
  if (!value || value.keyId === undefined || !isB64(value.publicKey) || !isB64(value.signature)) {
    throw httpError(400, `Invalid ${label}`, "BAD_REQUEST");
  }
  return {
    keyId: positiveInt(value.keyId, `${label}.keyId`),
    publicKey: value.publicKey.trim(),
    signature: value.signature.trim(),
    createdAt: value.createdAt ? new Date(value.createdAt) : new Date(),
    expiresAt: value.expiresAt ? new Date(value.expiresAt) : null,
  };
}

// NOTE: the server cannot verify signed/kyber pre-key signatures without libsignal.
// If you want that, verify them with @signalapp/libsignal-client (Node) here.

async function registerDevice(userId, body = {}) {
  const deviceId = positiveInt(body.deviceId, "deviceId");
  const registrationId = positiveInt(body.registrationId, "registrationId");
  if (!isB64(body.identityKey)) throw httpError(400, "Invalid identityKey", "BAD_REQUEST");
  const identityKey = body.identityKey.trim();
  const signedPreKey = normalizeSigned(body.signedPreKey, "signedPreKey");
  const kyberPreKey = normalizeSigned(body.kyberPreKey, "kyberPreKey");
  const preKeys = normalizePreKeys(body.preKeys || []);

  let device = await Device.findOne({ user: userId, deviceId });
  let created = false;

  if (device) {
    if (device.registrationId !== registrationId || device.identityKey !== identityKey) {
      throw httpError(409, "Device identity mismatch. Existing encryption identity was preserved.", "IDENTITY_MISMATCH");
    }
    if (!device.isActive) throw httpError(403, "This device was revoked. Register a new device id.", "DEVICE_REVOKED");
    // Same identity: allow key rotation through register as well.
    device.signedPreKey = signedPreKey;
    device.kyberPreKey = kyberPreKey;
    device.lastSeenAt = new Date();
    await device.save();
  } else {
    const active = await Device.countDocuments({ user: userId, isActive: true });
    if (active >= MAX_ACTIVE_DEVICES) throw httpError(409, "Device limit reached", "DEVICE_LIMIT");
    device = await Device.create({
      user: userId,
      deviceId,
      registrationId,
      identityKey,
      signedPreKey,
      kyberPreKey,
      nextPreKeyId: 1,
      name: String(body.name || "").slice(0, 80),
      platform: ["ios", "android", "web"].includes(body.platform) ? body.platform : "unknown",
      isActive: true,
      lastSeenAt: new Date(),
    });
    created = true;
  }

  const { added } = await preKeyService.addPreKeys(device, preKeys);
  return { device, created, addedPreKeys: added };
}

async function rotateSignedKeys(userId, deviceId, body = {}) {
  const device = await Device.findOne({ user: userId, deviceId, isActive: true });
  if (!device) throw httpError(404, "Device not found", "DEVICE_NOT_FOUND");
  if (body.signedPreKey) device.signedPreKey = normalizeSigned(body.signedPreKey, "signedPreKey");
  if (body.kyberPreKey) device.kyberPreKey = normalizeSigned(body.kyberPreKey, "kyberPreKey");
  device.keysRotatedAt = new Date();
  await device.save();
  return device;
}

const listUserDevices = (targetUserId) => Device.find({ user: targetUserId, isActive: true }).sort({ deviceId: 1 });

const listOwnDevices = (userId) =>
  Device.find({ user: userId }).sort({ deviceId: 1 }).select("deviceId registrationId identityKey name platform isActive lastSeenAt createdAt revokedAt").lean();

module.exports = {
  MAX_ACTIVE_DEVICES,
  registerDevice,
  rotateSignedKeys,
  listUserDevices,
  listOwnDevices,
  revokeDevice: revocation.revokeDevice,
};
