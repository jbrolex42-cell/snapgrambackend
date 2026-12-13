const mongoose = require("mongoose");
const Conversation = require("../models/Conversation");
const Message = require("../models/Message");
const Device = require("../models/Device");
const { validateEncryptedEnvelope } = require("../services/messageEnvelopeService");

const userIdOf = req => req.user?._id || req.userId || null;

async function sendEncryptedMessage(req, res) {
  try {
    const sender = userIdOf(req);
    const { conversationId, replyTo } = req.body || {};
    if (!sender) return res.status(401).json({ message: "Authentication required" });
    if (!mongoose.Types.ObjectId.isValid(conversationId)) return res.status(400).json({ message: "Invalid conversation id" });
    const conversation = await Conversation.findOne({ _id: conversationId, participants: sender });
    if (!conversation) return res.status(404).json({ message: "Conversation not found" });
    const envelope = validateEncryptedEnvelope(req.body);
    if (replyTo && !mongoose.Types.ObjectId.isValid(replyTo)) return res.status(400).json({ message: "Invalid replyTo id" });
    const message = await Message.create({
      conversation: conversation._id, sender, senderDeviceId: envelope.senderDeviceId,
      type: envelope.type, ciphertext: envelope.ciphertext,
      encryptionVersion: envelope.encryptionVersion, envelopeType: envelope.envelopeType,
      replyTo: replyTo || null,
    });
    conversation.encryptionEnabled = true;
    conversation.encryptionVersion = envelope.encryptionVersion;
    conversation.lastMessage = message._id;
    conversation.lastMessageAt = message.createdAt;
    await conversation.save();
    return res.status(201).json({ success: true, message: {
      id: message._id, conversation: message.conversation, sender: message.sender,
      senderDeviceId: message.senderDeviceId, type: message.type,
      ciphertext: message.ciphertext, encryptionVersion: message.encryptionVersion,
      envelopeType: message.envelopeType, replyTo: message.replyTo, createdAt: message.createdAt,
    }});
  } catch (error) {
    return res.status(400).json({ message: error.message || "Unable to send encrypted message" });
  }
}
async function validateEnvelope(req, res) {
  try { return res.json({ success: true, envelope: validateEncryptedEnvelope(req.body) }); }
  catch (error) { return res.status(400).json({ message: error.message }); }
}
module.exports = { sendEncryptedMessage, validateEnvelope };
