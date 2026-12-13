// Validates the ENCRYPTED envelope before the existing sendMessage controller stores it.
// The server never sees plaintext; this only checks shape, device ownership and staleness.
const Device = require("../models/Device");

const ALLOWED_TYPES = ["preKeySignal", "signal"];
const ALLOWED_VERSIONS = ["signal-v1", "signal-v2"];
const MAX_CIPHERTEXT_CHARS = 200 * 1024;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

const httpError = (status, message, code, details) => Object.assign(new Error(message), { status, code, details });

function validateEnvelopeShape(body = {}) {
  const { ciphertext, envelopeType, encryptionVersion, clientMessageId } = body;

  if (typeof ciphertext !== "string" || !ciphertext.trim()) throw httpError(400, "Encrypted ciphertext is required", "MISSING_CIPHERTEXT");
  const ct = ciphertext.trim();
  if (ct.length > MAX_CIPHERTEXT_CHARS) throw httpError(413, "Ciphertext too large", "CIPHERTEXT_TOO_LARGE");
  if (!B64.test(ct)) throw httpError(400, "Ciphertext must be base64", "BAD_CIPHERTEXT");
  if (!ALLOWED_TYPES.includes(envelopeType)) throw httpError(400, "Invalid envelope type", "BAD_ENVELOPE_TYPE");
  if (!ALLOWED_VERSIONS.includes(encryptionVersion)) throw httpError(400, "Unsupported encryption version", "BAD_VERSION");
  if (clientMessageId !== undefined && !/^[A-Za-z0-9_-]{8,64}$/.test(String(clientMessageId))) {
    throw httpError(400, "Invalid clientMessageId", "BAD_CLIENT_MESSAGE_ID");
  }
  return { ciphertext: ct, envelopeType, encryptionVersion, clientMessageId };
}

// The sender encrypted against a specific registrationId. If the recipient re-registered
// since, the ciphertext would be undecryptable: tell the sender to rebuild the session.
async function assertRecipientCurrent({ recipientUserId, recipientDeviceId, recipientRegistrationId }) {
  const device = await Device.findOne({ user: recipientUserId, deviceId: recipientDeviceId, isActive: true })
    .select("registrationId deviceId")
    .lean();
  if (!device) {
    const active = await Device.find({ user: recipientUserId, isActive: true }).select("deviceId").lean();
    throw httpError(409, "Recipient device is no longer available", "STALE_DEVICE", {
      activeDeviceIds: active.map((d) => d.deviceId),
    });
  }
  if (recipientRegistrationId != null && Number(recipientRegistrationId) !== device.registrationId) {
    throw httpError(409, "Recipient keys changed", "STALE_SESSION", { registrationId: device.registrationId });
  }
  return device;
}

// Express middleware: place after `protect` and `validateDevice()` on the send route.
function validateEnvelope(getRecipientUserId) {
  return async function validateEnvelopeMiddleware(req, res, next) {
    try {
      Object.assign(req.body, validateEnvelopeShape(req.body));
      const recipientDeviceId = Number(req.body.recipientDeviceId ?? 1);
      req.body.recipientDeviceId = recipientDeviceId;

      if (typeof getRecipientUserId === "function") {
        const recipientUserId = await getRecipientUserId(req);
        if (recipientUserId) {
          await assertRecipientCurrent({
            recipientUserId,
            recipientDeviceId,
            recipientRegistrationId: req.body.recipientRegistrationId,
          });
        }
      }
      return next();
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ code: error.code, message: error.message, ...(error.details || {}) });
      }
      console.error("VALIDATE ENVELOPE ERROR:", error);
      return res.status(500).json({ message: "Unable to validate message" });
    }
  };
}

module.exports = { validateEnvelopeShape, assertRecipientCurrent, validateEnvelope, ALLOWED_VERSIONS };
