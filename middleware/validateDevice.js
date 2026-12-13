// Ensures the caller is acting as one of ITS OWN active devices.
// Device id is read from (in order): x-device-id header, body.senderDeviceId, body.deviceId.
// Must run after the `protect` auth middleware.
const Device = require("../models/Device");

const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

function readDeviceId(req) {
  const raw =
    req.get("x-device-id") ?? req.body?.senderDeviceId ?? req.body?.deviceId ?? req.query?.deviceId;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id >= 1 ? id : null;
}

function validateDevice({ required = true } = {}) {
  return async function validateDeviceMiddleware(req, res, next) {
    try {
      const userId = req.userId || req.user?._id;
      if (!userId) return res.status(401).json({ message: "Authentication required" });

      const deviceId = readDeviceId(req);
      if (deviceId === null) {
        if (!required) return next();
        return res.status(400).json({ code: "DEVICE_ID_REQUIRED", message: "A valid device id is required" });
      }

      const device = await Device.findOne({ user: userId, deviceId });
      if (!device) {
        return res.status(403).json({ code: "DEVICE_NOT_REGISTERED", message: "Device is not registered" });
      }
      if (!device.isActive) {
        return res.status(403).json({ code: "DEVICE_REVOKED", message: "This device has been revoked" });
      }

      if (!device.lastSeenAt || Date.now() - device.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
        Device.updateOne({ _id: device._id }, { $set: { lastSeenAt: new Date() } }).catch(() => {});
      }

      req.device = device;
      return next();
    } catch (error) {
      console.error("VALIDATE DEVICE ERROR:", error);
      return res.status(500).json({ message: "Unable to validate device" });
    }
  };
}

module.exports = validateDevice;
module.exports.validateDevice = validateDevice;
