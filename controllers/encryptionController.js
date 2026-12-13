const mongoose = require("mongoose");
const Device = require("../models/Device");
const preKeyService = require("../services/preKeyService");

const uid = (req) => String(req.userId || req.user?._id || "");
const emit = (req, userId, event, payload) => {
  try { req.app.get("io")?.to(`user:${String(userId)}`).emit(event, payload); } catch { /* best effort */ }
};

// Server-side health of THIS device's keys. Clients use it to decide whether to republish.
async function getEncryptionStatus(req, res) {
  try {
    const deviceId = preKeyService.positiveInt(req.query.deviceId ?? req.get("x-device-id"), "deviceId");
    const device = await Device.findOne({ user: uid(req), deviceId }).lean();
    if (!device) return res.json({ success: true, registered: false });
    return res.json({
      success: true,
      registered: true,
      active: device.isActive,
      registrationId: device.registrationId,
      identityKey: device.identityKey,
      availablePreKeys: await preKeyService.countAvailable(device._id),
      signedPreKeyId: device.signedPreKey?.keyId,
      kyberPreKeyId: device.kyberPreKey?.keyId,
      keysRotatedAt: device.keysRotatedAt,
    });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ code: e.code, message: e.message });
    console.error("ENCRYPTION STATUS ERROR:", e);
    return res.status(500).json({ message: "Unable to load encryption status" });
  }
}

// A client that cannot decrypt a peer's message asks the peer to drop its session,
// so the next message from the peer starts a fresh PreKey session.
const resetHits = new Map();
async function requestSessionReset(req, res) {
  try {
    const { peerUserId, peerDeviceId = 1, messageId } = req.body || {};
    if (!mongoose.Types.ObjectId.isValid(peerUserId)) return res.status(400).json({ message: "Invalid peerUserId" });

    const key = `${uid(req)}:${peerUserId}`;
    const last = resetHits.get(key) || 0;
    if (Date.now() - last < 30_000) return res.status(429).json({ code: "RATE_LIMITED", message: "Session reset requested too recently" });
    resetHits.set(key, Date.now());

    emit(req, peerUserId, "e2ee:session-reset", {
      fromUserId: uid(req),
      fromDeviceId: Number(req.get("x-device-id") || req.body?.deviceId || 1),
      peerDeviceId: Number(peerDeviceId),
      messageId: messageId ? String(messageId) : null,
    });
    return res.json({ success: true });
  } catch (e) {
    console.error("SESSION RESET ERROR:", e);
    return res.status(500).json({ message: "Unable to request session reset" });
  }
}

// Lightweight telemetry (no ciphertext, no plaintext) for diagnosing decrypt failures.
async function reportDecryptFailure(req, res) {
  const { messageId, code, envelopeType, encryptionVersion } = req.body || {};
  console.warn("[E2EE DECRYPT FAILURE]", {
    user: uid(req),
    messageId: String(messageId || "").slice(0, 40),
    code: String(code || "").slice(0, 40),
    envelopeType, encryptionVersion,
  });
  return res.json({ success: true });
}

module.exports = { getEncryptionStatus, requestSessionReset, reportDecryptFailure };
