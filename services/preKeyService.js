const Device = require("../models/Device");
const PreKey = require("../models/PreKey");

const MAX_RESERVE = 1000;
const MAX_UPLOAD_BATCH = 200;
const MAX_UNCONSUMED = 500;

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

const isB64 = (v) => typeof v === "string" && v.trim().length > 0 && /^[A-Za-z0-9+/=_-]+$/.test(v.trim());

function positiveInt(value, name) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw httpError(400, `Invalid ${name}`, "BAD_REQUEST");
  return n;
}

function normalizePreKeys(preKeys) {
  if (!Array.isArray(preKeys)) throw httpError(400, "preKeys must be an array", "BAD_REQUEST");
  if (preKeys.length > MAX_UPLOAD_BATCH) throw httpError(400, `At most ${MAX_UPLOAD_BATCH} preKeys per request`, "BAD_REQUEST");
  const seen = new Set();
  return preKeys.map((k, i) => {
    if (!k || k.keyId === undefined || !isB64(k.publicKey)) throw httpError(400, `Invalid pre-key at index ${i}`, "BAD_REQUEST");
    const keyId = positiveInt(k.keyId, `preKeys[${i}].keyId`);
    if (seen.has(keyId)) throw httpError(400, `Duplicate pre-key ID: ${keyId}`, "BAD_REQUEST");
    seen.add(keyId);
    return { keyId, publicKey: k.publicKey.trim() };
  });
}

// Atomically hands out a contiguous ID range. Concurrent calls can never overlap.
async function reserveIds(userId, deviceId, count) {
  const n = positiveInt(count, "count");
  if (n > MAX_RESERVE) throw httpError(400, `Cannot reserve more than ${MAX_RESERVE} IDs`, "BAD_REQUEST");
  const before = await Device.findOneAndUpdate(
    { user: userId, deviceId, isActive: true },
    { $inc: { nextPreKeyId: n } },
    { new: false, select: "nextPreKeyId" }
  ).lean();
  if (!before) throw httpError(404, "Device not found", "DEVICE_NOT_FOUND");
  return { startId: before.nextPreKeyId, count: n };
}

// Idempotent upload: same id + same key = no-op, same id + different key = 409.
async function addPreKeys(device, preKeys) {
  const keys = normalizePreKeys(preKeys);
  if (keys.length === 0) return { added: 0 };

  const unconsumed = await PreKey.countDocuments({ device: device._id, consumed: false });
  if (unconsumed + keys.length > MAX_UNCONSUMED) {
    throw httpError(409, "Too many unconsumed pre-keys stored for this device", "PREKEY_LIMIT");
  }

  const existing = await PreKey.find({ device: device._id, keyId: { $in: keys.map((k) => k.keyId) } })
    .select("keyId publicKey")
    .lean();
  const byId = new Map(existing.map((k) => [k.keyId, k.publicKey]));
  for (const k of keys) {
    if (byId.has(k.keyId) && byId.get(k.keyId) !== k.publicKey) {
      throw httpError(409, `PreKey ID collision: ${k.keyId}`, "PREKEY_COLLISION");
    }
  }

  const fresh = keys.filter((k) => !byId.has(k.keyId));
  if (fresh.length) {
    await PreKey.insertMany(
      fresh.map((k) => ({ device: device._id, keyId: k.keyId, publicKey: k.publicKey, consumed: false, consumedAt: null })),
      { ordered: true }
    );
  }

  const highest = keys.reduce((m, k) => Math.max(m, k.keyId), 0);
  await Device.updateOne({ _id: device._id }, { $max: { nextPreKeyId: highest + 1 } });
  return { added: fresh.length };
}

const countAvailable = (deviceDocId) => PreKey.countDocuments({ device: deviceDocId, consumed: false });

// Atomic claim: two concurrent senders can never receive the same one-time key.
function claimPreKey(deviceDocId) {
  return PreKey.findOneAndUpdate(
    { device: deviceDocId, consumed: false },
    { $set: { consumed: true, consumedAt: new Date() } },
    { sort: { createdAt: 1, _id: 1 }, new: true }
  ).lean();
}

// Basic anti-drain protection: bundles consume keys, so cap how fast one user can pull
// bundles for one target. In-memory => per instance; use Redis if you scale out.
const bundleHits = new Map();
const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 15;

function assertBundleRateLimit(requesterId, targetKey) {
  const key = `${requesterId}:${targetKey}`;
  const now = Date.now();
  const hits = (bundleHits.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= MAX_PER_WINDOW) throw httpError(429, "Too many key requests", "RATE_LIMITED");
  hits.push(now);
  bundleHits.set(key, hits);
  if (bundleHits.size > 5000) {
    for (const [k, v] of bundleHits) if (!v.some((t) => now - t < WINDOW_MS)) bundleHits.delete(k);
  }
}

async function buildBundle({ requesterId, targetUserId, deviceId }) {
  assertBundleRateLimit(String(requesterId), `${targetUserId}:${deviceId ?? "any"}`);
  const query = { user: targetUserId, isActive: true };
  if (deviceId != null) query.deviceId = deviceId;

  const device = await Device.findOne(query).sort({ deviceId: 1 }).lean();
  if (!device) throw httpError(404, "Device not found", "DEVICE_NOT_FOUND");
  if (!device.identityKey || !device.signedPreKey || !device.kyberPreKey) {
    throw httpError(409, "Device encryption keys are incomplete", "KEYS_INCOMPLETE");
  }

  const preKey = await claimPreKey(device._id);
  return {
    registrationId: device.registrationId,
    deviceId: device.deviceId,
    identityKey: device.identityKey,
    signedPreKey: {
      keyId: device.signedPreKey.keyId,
      publicKey: device.signedPreKey.publicKey,
      signature: device.signedPreKey.signature,
    },
    kyberPreKey: {
      keyId: device.kyberPreKey.keyId,
      publicKey: device.kyberPreKey.publicKey,
      signature: device.kyberPreKey.signature,
    },
    preKey: preKey ? { keyId: preKey.keyId, publicKey: preKey.publicKey } : null,
  };
}

const deleteAllForDevice = (deviceDocId) => PreKey.deleteMany({ device: deviceDocId });

module.exports = {
  httpError,
  positiveInt,
  normalizePreKeys,
  reserveIds,
  addPreKeys,
  countAvailable,
  buildBundle,
  deleteAllForDevice,
};
