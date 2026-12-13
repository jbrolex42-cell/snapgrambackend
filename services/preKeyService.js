const Device = require("../models/Device");
const PreKey = require("../models/PreKey");

async function claimOneTimePreKey(deviceObjectId) {
  return PreKey.findOneAndUpdate(
    { device: deviceObjectId, consumed: false },
    { $set: { consumed: true, consumedAt: new Date() } },
    { sort: { createdAt: 1, _id: 1 }, new: true }
  ).lean();
}
async function addPreKeys(deviceObjectId, keys) {
  if (!Array.isArray(keys) || keys.length > 1000) throw new Error("preKeys must contain at most 1000 entries");
  const seen = new Set();
  const docs = keys.map((key, i) => {
    const id = Number(key?.keyId);
    if (!Number.isSafeInteger(id) || id < 1 || typeof key.publicKey !== "string" || !key.publicKey.trim()) {
      throw new Error(`Invalid pre-key at index ${i}`);
    }
    if (seen.has(id)) throw new Error(`Duplicate pre-key ID ${id}`);
    seen.add(id);
    return { device: deviceObjectId, keyId: id, publicKey: key.publicKey.trim(), consumed: false };
  });
  if (docs.length) await PreKey.insertMany(docs, { ordered: true });
  const max = docs.reduce((n, item) => Math.max(n, item.keyId), 0);
  if (max) await Device.updateOne({ _id: deviceObjectId }, { $max: { nextPreKeyId: max + 1 } });
  return docs.length;
}
async function reserveIds(userId, deviceId, count) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 1000) throw new Error("count must be between 1 and 1000");
  const device = await Device.findOne({ user: userId, deviceId: Number(deviceId), isActive: true }).select("_id nextPreKeyId");
  if (!device) return null;
  const highest = await PreKey.findOne({ device: device._id }).sort({ keyId: -1 }).select("keyId").lean();
  await Device.updateOne({ _id: device._id }, { $max: { nextPreKeyId: (highest?.keyId || 0) + 1 } });
  const reserved = await Device.findOneAndUpdate(
    { _id: device._id, isActive: true, nextPreKeyId: { $lte: Number.MAX_SAFE_INTEGER - count } },
    { $inc: { nextPreKeyId: count } },
    { new: false }
  ).select("nextPreKeyId");
  return reserved ? { startId: reserved.nextPreKeyId, count } : null;
}
module.exports = { claimOneTimePreKey, addPreKeys, reserveIds };
