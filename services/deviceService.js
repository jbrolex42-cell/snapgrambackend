const Device = require("../models/Device");
const PreKey = require("../models/PreKey");

async function listActiveDevices(userId) {
  return Device.find({ user: userId, isActive: true })
    .select("deviceId registrationId identityKey signedPreKey kyberPreKey lastSeenAt createdAt")
    .lean();
}
async function revokeDevice(userId, deviceId) {
  const device = await Device.findOneAndUpdate(
    { user: userId, deviceId: Number(deviceId), isActive: true },
    { $set: { isActive: false, revokedAt: new Date() } },
    { new: true }
  );
  if (!device) return null;
  // Keep public key records for audit/history; inactive device keys are never served.
  return { deviceId: device.deviceId, revokedAt: device.revokedAt || new Date() };
}
async function getActiveDevice(userId, deviceId) {
  return Device.findOne({ user: userId, deviceId: Number(deviceId), isActive: true });
}
module.exports = { listActiveDevices, revokeDevice, getActiveDevice };
