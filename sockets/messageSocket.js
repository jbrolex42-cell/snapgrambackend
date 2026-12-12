const Conversation = require("../models/Conversation");
const Message = require("../models/Message");

function normalizeId(value) {
  if (!value) return null;

  if (typeof value === "object" && value._id) {
    return String(value._id);
  }

  return String(value);
}

function isValidObjectId(value) {
  return /^[a-f\d]{24}$/i.test(String(value || ""));
}

function registerMessageSocket(io, socket) {
  const userId = normalizeId(socket.userId);

  if (!userId) return;

  socket.on("message:send", async (payload = {}, ack) => {
    try {
      const conversationId = normalizeId(payload.conversationId);

      const ciphertext =
        typeof payload.ciphertext === "string"
          ? payload.ciphertext.trim()
          : "";

      const envelopeType = payload.envelopeType;
      const encryptionVersion =
        payload.encryptionVersion || "signal-v1";

      const senderDeviceId = Number(payload.senderDeviceId);

      if (
        !isValidObjectId(conversationId) ||
        !ciphertext ||
        !Number.isSafeInteger(senderDeviceId) ||
        senderDeviceId <= 0
      ) {
        if (typeof ack === "function") {
          ack({ success: false, message: "Invalid message payload." });
        }
        return;
      }

      if (!["preKeySignal", "signal", "group"].includes(envelopeType)) {
        if (typeof ack === "function") {
          ack({ success: false, message: "Invalid encryption envelope." });
        }
        return;
      }

      const conversation = await Conversation.findOne({
        _id: conversationId,
        participants: userId,
      });

      if (!conversation) {
        if (typeof ack === "function") {
          ack({ success: false, message: "Conversation not found." });
        }
        return;
      }

      // This socket event is notification-only.
      // The REST API remains responsible for saving messages.
      // Do not create a second MongoDB message here.

      if (typeof ack === "function") {
        ack({
          success: true,
          message: "Message notification received.",
        });
      }
    } catch (error) {
      console.error("MESSAGE SOCKET ERROR:", error);

      if (typeof ack === "function") {
        ack({ success: false, message: "Unable to process message event." });
      }
    }
  });
}

module.exports = registerMessageSocket;