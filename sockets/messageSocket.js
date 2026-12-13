const mongoose = require("mongoose");

const Conversation = require("../models/Conversation");
const Message = require("../models/Message");

const ALLOWED_ENVELOPE_TYPES = [
  "preKeySignal",
  "signal",
  "group",
];

function normalizeId(value) {
  if (!value) return null;

  if (typeof value === "object" && value._id) {
    return String(value._id);
  }

  return String(value);
}

function isValidObjectId(value) {
  return mongoose.Types.ObjectId.isValid(String(value || ""));
}

function getDeviceId(value) {
  const deviceId = Number(value);

  if (
    !Number.isSafeInteger(deviceId) ||
    deviceId <= 0
  ) {
    return null;
  }

  return deviceId;
}

function acknowledge(ack, data) {
  if (typeof ack === "function") {
    ack(data);
  }
}

function registerMessageSocket(io, socket) {
  const senderId = normalizeId(socket.userId);

  if (!senderId) return;

  socket.on("message:send", async (payload = {}, ack) => {
    let session;

    try {
      const conversationId = normalizeId(
        payload.conversationId
      );

      const clientMessageId =
        typeof payload.clientMessageId === "string"
          ? payload.clientMessageId.trim()
          : "";

      const ciphertext =
        typeof payload.ciphertext === "string"
          ? payload.ciphertext.trim()
          : "";

      const envelopeType = payload.envelopeType;

      const encryptionVersion =
        typeof payload.encryptionVersion === "string"
          ? payload.encryptionVersion.trim()
          : "signal-v1";

      const senderDeviceId = getDeviceId(
        payload.senderDeviceId
      );

      const replyTo = payload.replyTo
        ? normalizeId(payload.replyTo)
        : null;

      if (
        !isValidObjectId(conversationId) ||
        !ciphertext ||
        ciphertext.length > 2_000_000 ||
        !clientMessageId ||
        clientMessageId.length > 100 ||
        !senderDeviceId
      ) {
        return acknowledge(ack, {
          success: false,
          message: "Invalid message payload.",
        });
      }

      if (
        !ALLOWED_ENVELOPE_TYPES.includes(envelopeType)
      ) {
        return acknowledge(ack, {
          success: false,
          message: "Invalid encryption envelope.",
        });
      }

      if (
        !encryptionVersion ||
        encryptionVersion.length > 100
      ) {
        return acknowledge(ack, {
          success: false,
          message: "Invalid encryption version.",
        });
      }

      if (
        replyTo &&
        !isValidObjectId(replyTo)
      ) {
        return acknowledge(ack, {
          success: false,
          message: "Invalid reply message ID.",
        });
      }

      const conversation = await Conversation.findOne({
        _id: conversationId,
        participants: senderId,
      }).select("_id participants");

      if (!conversation) {
        return acknowledge(ack, {
          success: false,
          message: "Conversation not found.",
        });
      }

      const recipientIds = conversation.participants
        .map(normalizeId)
        .filter((id) => id && id !== senderId);

      if (recipientIds.length === 0) {
        return acknowledge(ack, {
          success: false,
          message: "No valid message recipients.",
        });
      }

      const existingMessage = await Message.findOne({
        sender: senderId,
        clientMessageId,
      }).populate(
        "sender",
        "username fullName avatar isVerified"
      );

      if (existingMessage) {
        if (
          normalizeId(existingMessage.conversation) !==
          conversationId
        ) {
          return acknowledge(ack, {
            success: false,
            message: "Message ID already used.",
          });
        }

        return acknowledge(ack, {
          success: true,
          duplicate: true,
          message: existingMessage,
        });
      }

      if (replyTo) {
        const replyMessage = await Message.exists({
          _id: replyTo,
          conversation: conversationId,
        });

        if (!replyMessage) {
          return acknowledge(ack, {
            success: false,
            message: "Reply message not found.",
          });
        }
      }

      session = await mongoose.startSession();

      let savedMessage;

      await session.withTransaction(async () => {
        const currentConversation =
          await Conversation.findOne({
            _id: conversationId,
            participants: senderId,
          }).session(session);

        if (!currentConversation) {
          throw new Error("Conversation membership changed.");
        }

        const message = new Message({
          conversation: conversationId,
          sender: senderId,
          senderDeviceId,
          clientMessageId,
          type: "text",
          ciphertext,
          encryptionVersion,
          envelopeType,
          replyTo,
          readBy: [senderId],
        });

        await message.save({ session });

        currentConversation.lastMessage = message._id;
        currentConversation.lastMessageAt = message.createdAt;
        currentConversation.encryptionEnabled = true;
        currentConversation.encryptionVersion = encryptionVersion;

        await currentConversation.save({ session });

        savedMessage = message;
      });

      await savedMessage.populate(
        "sender",
        "username fullName avatar isVerified"
      );

      const messagePayload = {
        id: String(savedMessage._id),
        _id: String(savedMessage._id),
        conversation: conversationId,
        sender: savedMessage.sender,
        senderDeviceId: savedMessage.senderDeviceId,
        clientMessageId: savedMessage.clientMessageId,
        type: savedMessage.type,
        ciphertext: savedMessage.ciphertext,
        encryptionVersion: savedMessage.encryptionVersion,
        envelopeType: savedMessage.envelopeType,
        replyTo: savedMessage.replyTo,
        readBy: savedMessage.readBy,
        reactions: savedMessage.reactions,
        createdAt: savedMessage.createdAt,
        updatedAt: savedMessage.updatedAt,
        deleted: savedMessage.deleted,
      };

      for (const recipientId of recipientIds) {
        io.to(`user:${recipientId}`).emit(
          "message:new",
          messagePayload
        );
      }

      acknowledge(ack, {
        success: true,
        duplicate: false,
        message: messagePayload,
      });

      console.log(
        `Message saved and delivered: ${savedMessage._id}`
      );

    } catch (error) {
      // Handle duplicate requests safely.
      if (error.code === 11000) {
        try {
          const duplicate = await Message.findOne({
            sender: senderId,
            clientMessageId: payload.clientMessageId,
          }).populate(
            "sender",
            "username fullName avatar isVerified"
          );

          if (
            duplicate &&
            normalizeId(duplicate.conversation) ===
              normalizeId(payload.conversationId)
          ) {
            return acknowledge(ack, {
              success: true,
              duplicate: true,
              message: duplicate,
            });
          }
        } catch (duplicateError) {
          console.error(
            "DUPLICATE MESSAGE LOOKUP ERROR:",
            duplicateError
          );
        }
      }

      console.error(
        "MESSAGE SOCKET ERROR:",
        error.message || error
      );

      acknowledge(ack, {
        success: false,
        message: "Unable to save encrypted message.",
      });

    } finally {
      if (session) {
        await session.endSession();
      }
    }
  });

  console.log(
    `Message socket registered for user: ${senderId}`
  );
}

module.exports = registerMessageSocket;