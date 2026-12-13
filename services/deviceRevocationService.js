const Device = require("../models/Device");
const PreKey = require("../models/PreKey");

async function revokeOwnedDevice(userId, deviceId) {
  const device = await Device.findOneAndUpdate(
    { user: userId, deviceId: Number(deviceId), isActive: true },
    { $set: { isActive: false, revokedAt: new Date() } },
    { new: true }
  );
  if (!device) return null;
  await PreKey.updateMany({ device: device._id, consumed: false }, { $set: { consumed: true, consumedAt: new Date() } });
  return { deviceId: device.deviceId, revokedAt: device.revokedAt };
}
module.exports = { revokeOwnedDevice };
