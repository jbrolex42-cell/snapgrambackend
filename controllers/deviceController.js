const mongoose = require("mongoose");
const deviceService = require("../services/deviceService");
const { positiveInt } = require("../services/preKeyService");

const uid = (req) => String(req.userId || req.user?._id || "");

// Same notifier pattern as messageController: io is stored on the express app.
const notifier = (req) => (userId, event, payload) => {
  try { req.app.get("io")?.to(`user:${String(userId)}`).emit(event, payload); } catch { /* best effort */ }
};

function fail(res, error, fallback) {
  if (error?.status) return res.status(error.status).json({ code: error.code, message: error.message, ...(error.details || {}) });
  if (error?.code === 11000) return res.status(409).json({ code: "DUPLICATE", message: "Device or PreKey ID already exists" });
  console.error(fallback, error);
  return res.status(500).json({ message: fallback });
}

async function registerDevice(req, res) {
  try {
    const { device, created, addedPreKeys } = await deviceService.registerDevice(uid(req), req.body);
    return res.status(created ? 201 : 200).json({
      success: true,
      created,
      device: { id: device._id, deviceId: device.deviceId, registrationId: device.registrationId },
      addedPreKeys,
    });
  } catch (e) { return fail(res, e, "Unable to register device"); }
}

async function getUserDevices(req, res) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.userId)) return res.status(400).json({ message: "Invalid user id" });
    const devices = await deviceService.listUserDevices(req.params.userId);
    return res.json({ success: true, devices: devices.map((d) => d.toPublic()) });
  } catch (e) { return fail(res, e, "Unable to load devices"); }
}

async function getMyDevices(req, res) {
  try {
    return res.json({ success: true, devices: await deviceService.listOwnDevices(uid(req)) });
  } catch (e) { return fail(res, e, "Unable to load devices"); }
}

async function rotateSignedKeys(req, res) {
  try {
    const deviceId = positiveInt(req.body?.deviceId, "deviceId");
    const device = await deviceService.rotateSignedKeys(uid(req), deviceId, req.body);
    return res.json({ success: true, keysRotatedAt: device.keysRotatedAt });
  } catch (e) { return fail(res, e, "Unable to rotate keys"); }
}

async function revokeDevice(req, res) {
  try {
    const deviceId = positiveInt(req.params.deviceId, "deviceId");
    const result = await deviceService.revokeDevice({
      userId: uid(req),
      deviceId,
      reason: req.body?.reason || "user_revoked",
      notify: notifier(req),
    });
    return res.json({ success: true, ...result });
  } catch (e) { return fail(res, e, "Unable to revoke device"); }
}

module.exports = { registerDevice, getUserDevices, getMyDevices, rotateSignedKeys, revokeDevice };
