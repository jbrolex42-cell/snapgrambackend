const ALLOWED_VERSIONS = new Set(["signal-v1"]);
const ALLOWED_TYPES = new Set(["preKeySignal", "signal", "group"]);
const ALLOWED_MESSAGE_TYPES = new Set(["text", "image", "video", "voice", "file"]);

function validateEncryptedEnvelope(input) {
  if (!input || typeof input !== "object") throw new Error("Envelope is required");
  if (!ALLOWED_VERSIONS.has(input.encryptionVersion)) throw new Error("Unsupported encryption version");
  if (!ALLOWED_TYPES.has(input.envelopeType)) throw new Error("Unsupported envelope type");
  if (typeof input.ciphertext !== "string" || !input.ciphertext.trim()) throw new Error("Ciphertext is required");
  if (input.ciphertext.length > 2_000_000) throw new Error("Ciphertext is too large");
  if (!Number.isSafeInteger(Number(input.senderDeviceId)) || Number(input.senderDeviceId) < 1) throw new Error("Invalid sender device ID");
  if (input.type && !ALLOWED_MESSAGE_TYPES.has(input.type)) throw new Error("Invalid message type");
  return {
    ciphertext: input.ciphertext,
    encryptionVersion: input.encryptionVersion,
    envelopeType: input.envelopeType,
    senderDeviceId: Number(input.senderDeviceId),
    type: input.type || "text",
  };
}
module.exports = { validateEncryptedEnvelope };
