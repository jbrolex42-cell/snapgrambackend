const mongoose = require("mongoose");
const Device = require("../models/Device");
const { claimOneTimePreKey, addPreKeys, reserveIds } = require("../services/preKeyService");

const currentUserId = req => req.user?._id || req.userId || null;

async function replenish(req, res) {
  try {
    const userId = currentUserId(req);
    const deviceId = Number(req.body?.deviceId);
    if (!userId || !Number.isSafeInteger(deviceId) || deviceId < 1) return res.status(400).json({ message: "Invalid device" });
    const device = await Device.findOne({ user: userId, deviceId, isActive: true });
    if (!device) return res.status(404).json({ message: "Device not found" });
    const added = await addPreKeys(device._id, req.body.preKeys);
    return res.json({ success: true, added });
  } catch (error) {
    return res.status(error.code === 11000 ? 409 : 400).json({ message: error.message || "Unable to add pre-keys" });
  }
}
async function reserve(req, res) {
  try {
    const result = await reserveIds(currentUserId(req), Number(req.body?.deviceId), Number(req.body?.count));
    return result ? res.json({ success: true, ...result }) : res.status(404).json({ message: "Active device not found" });
  } catch (error) {
    return res.status(400).json({ message: error.message });
  }
}
async function claim(req, res) {
  try {
    const targetUserId = req.params.userId;
    if (!mongoose.Types.ObjectId.isValid(targetUserId)) return res.status(400).json({ message: "Invalid user id" });
    const deviceId = Number(req.query.deviceId);
    const query = { user: targetUserId, isActive: true };
    if (req.query.deviceId !== undefined) {
      if (!Number.isSafeInteger(deviceId) || deviceId < 1) return res.status(400).json({ message: "Invalid device id" });
      query.deviceId = deviceId;
    }
    const device = await Device.findOne(query);
    if (!device) return res.status(404).json({ message: "Device not found" });
    const key = await claimOneTimePreKey(device._id);
    return res.json({ success: true, preKey: key ? { keyId: key.keyId, publicKey: key.publicKey } : null });
  } catch (error) {
    return res.status(500).json({ message: "Unable to claim pre-key" });
  }
}
module.exports = { replenish, reserve, claim };
