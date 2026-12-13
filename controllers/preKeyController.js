const mongoose = require("mongoose");
const Device = require("../models/Device");
const preKeyService = require("../services/preKeyService");

const uid = (req) => String(req.userId || req.user?._id || "");

function fail(res, error, fallback) {
  if (error?.status) return res.status(error.status).json({ code: error.code, message: error.message });
  if (error?.code === 11000) return res.status(409).json({ code: "DUPLICATE", message: "One or more PreKey IDs already exist" });
  console.error(fallback, error);
  return res.status(500).json({ message: fallback });
}

async function ownActiveDevice(req) {
  const deviceId = preKeyService.positiveInt(req.body?.deviceId ?? req.query?.deviceId, "deviceId");
  const device = await Device.findOne({ user: uid(req), deviceId, isActive: true });
  if (!device) throw Object.assign(new Error("Device not found"), { status: 404, code: "DEVICE_NOT_FOUND" });
  return device;
}

async function reservePreKeyIds(req, res) {
  try {
    const deviceId = preKeyService.positiveInt(req.body?.deviceId, "deviceId");
    const { startId, count } = await preKeyService.reserveIds(uid(req), deviceId, req.body?.count);
    return res.json({ success: true, startId, count });
  } catch (e) { return fail(res, e, "Unable to reserve PreKey IDs"); }
}

async function replenishPreKeys(req, res) {
  try {
    const device = await ownActiveDevice(req);
    const { added } = await preKeyService.addPreKeys(device, req.body?.preKeys);
    return res.json({ success: true, added });
  } catch (e) { return fail(res, e, "Unable to replenish PreKeys"); }
}

async function getPreKeyCount(req, res) {
  try {
    const device = await ownActiveDevice(req);
    return res.json({ success: true, count: await preKeyService.countAvailable(device._id) });
  } catch (e) { return fail(res, e, "Unable to count PreKeys"); }
}

// Response shape kept identical to the previous controller: { success, bundle }.
async function getDevicePreKeyBundle(req, res) {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) return res.status(400).json({ message: "Invalid user id" });
    const deviceId = req.query.deviceId !== undefined ? preKeyService.positiveInt(req.query.deviceId, "deviceId") : null;
    const bundle = await preKeyService.buildBundle({ requesterId: uid(req), targetUserId: userId, deviceId });
    return res.json({ success: true, bundle });
  } catch (e) { return fail(res, e, "Unable to load encryption keys"); }
}

module.exports = { reservePreKeyIds, replenishPreKeys, getPreKeyCount, getDevicePreKeyBundle };
