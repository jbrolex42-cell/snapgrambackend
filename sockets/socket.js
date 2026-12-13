const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

const registerCallSocket = require("./callSocket");
const registerLiveSocket = require("./liveSocket");
const registerMessageSocket = require("./messageSocket");

const Conversation = require("../models/Conversation");
const Message = require("../models/Message");

function normalizeId(value) {
  if (!value) return null;

  if (typeof value === "object" && value._id) {
    return String(value._id);
  }

  return String(value);
}

function getUserRoom(userId) {
  return `user:${String(userId)}`;
}

function getConversationRoom(conversationId) {
  return `conversation:${String(conversationId)}`;
}

function isValidConversationId(conversationId) {
  return (
    conversationId &&
    /^[a-f\d]{24}$/i.test(String(conversationId))
  );
}

async function isConversationMember(conversationId, userId) {
  if (
    !isValidConversationId(conversationId) ||
    !userId
  ) {
    return false;
  }

  const conversation = await Conversation.exists({
    _id: conversationId,
    participants: userId,
  });

  return Boolean(conversation);
}

async function getConversation(conversationId, userId) {
  if (
    !isValidConversationId(conversationId) ||
    !userId
  ) {
    return null;
  }

  return Conversation.findOne({
    _id: conversationId,
    participants: userId,
  });
}

function addSocketToUser(io, userId, socketId) {
  const id = normalizeId(userId);

  if (!id) return;

  if (!io.connectedUsers.has(id)) {
    io.connectedUsers.set(id, new Set());
  }

  io.connectedUsers.get(id).add(socketId);
}

function removeSocketFromUser(io, userId, socketId) {
  const id = normalizeId(userId);

  if (!id) return false;

  const sockets = io.connectedUsers.get(id);

  if (!sockets) return false;

  sockets.delete(socketId);

  if (sockets.size === 0) {
    io.connectedUsers.delete(id);
    return true;
  }

  return false;
}

function emitToUser(io, userId, event, payload) {
  if (!userId) return;

  io.to(getUserRoom(userId)).emit(event, payload);
}

function broadcastUserStatus(io, userId, online) {
  io.emit("user:status", {
    userId: String(userId),
    online: Boolean(online),
    status: online ? "online" : "offline",
  });
}

function initializeSocket(server) {
  const io = new Server(server, {
    cors: {
      origin: true,
      credentials: true,
    },
    transports: ["websocket", "polling"],
  });

  io.connectedUsers = new Map();

  io.use((socket, next) => {
    try {
      const token =
        socket.handshake?.auth?.token ||
        socket.handshake?.headers?.authorization?.replace(
          /^Bearer\s+/i,
          ""
        );

      if (!token) {
        return next(new Error("Authentication token required"));
      }

      if (!process.env.JWT_SECRET) {
        return next(new Error("JWT_SECRET is not configured"));
      }

      const decoded = jwt.verify(
        token,
        process.env.JWT_SECRET
      );

      const userId =
        decoded?.id ||
        decoded?._id ||
        decoded?.userId;

      if (!userId) {
        return next(new Error("Invalid authentication token"));
      }

      socket.userId = String(userId);

      next();
    } catch (error) {
      console.error(
        "SOCKET AUTH ERROR:",
        error.message
      );

      next(new Error("Socket authentication failed"));
    }
  });

  io.on("connection", (socket) => {
    const userId = normalizeId(socket.userId);

    if (!userId) {
      socket.disconnect(true);
      return;
    }

    console.log(
      `Socket connected: ${socket.id} | User: ${userId}`
    );

    addSocketToUser(io, userId, socket.id);

    // Automatically join personal room
    socket.join(getUserRoom(userId));

    try {
      registerCallSocket(io, socket);
    } catch (error) {
      console.error("CALL SOCKET REGISTRATION ERROR:", error);
    }

    try {
      registerLiveSocket(io, socket);
    } catch (error) {
      console.error("LIVE SOCKET REGISTRATION ERROR:", error);
    }

    try {
      registerMessageSocket(io, socket);
    } catch (error) {
      console.error("MESSAGE SOCKET REGISTRATION ERROR:", error);
    }

    // Broadcast online status only on first connection
    if (io.connectedUsers.get(userId)?.size === 1) {
      broadcastUserStatus(io, userId, true);
    }

    socket.on("conversation:join", async (payload = {}) => {
      try {
        const conversationId = normalizeId(
          payload.conversationId
        );

        if (!conversationId) return;

        const member = await isConversationMember(
          conversationId,
          userId
        );

        if (!member) {
          socket.emit("conversation:error", {
            conversationId,
            message: "You are not a member of this conversation.",
          });

          return;
        }

        const room = getConversationRoom(conversationId);

        socket.join(room);

        socket.emit("conversation:joined", {
          conversationId,
          room,
        });

        console.log(
          `Conversation joined: ${userId} -> ${conversationId}`
        );
      } catch (error) {
        console.error("CONVERSATION JOIN ERROR:", error);
      }
    });

    socket.on("conversation:leave", (payload = {}) => {
      try {
        const conversationId = normalizeId(
          payload.conversationId
        );

        if (!conversationId) return;

        socket.leave(
          getConversationRoom(conversationId)
        );

        socket.emit("conversation:left", {
          conversationId,
        });
      } catch (error) {
        console.error("CONVERSATION LEAVE ERROR:", error);
      }
    });

    socket.on("typing:start", async (payload = {}) => {
      try {
        const conversationId = normalizeId(
          payload.conversationId
        );

        if (!conversationId) return;

        const conversation = await getConversation(
          conversationId,
          userId
        );

        if (!conversation) return;

        const receiverId = conversation.participants
          .map(normalizeId)
          .find((id) => id !== userId);

        if (!receiverId) return;

        emitToUser(
          io,
          receiverId,
          "typing:start",
          {
            conversationId,
            userId,
          }
        );
      } catch (error) {
        console.error("TYPING START ERROR:", error);
      }
    });

    socket.on("typing:stop", async (payload = {}) => {
      try {
        const conversationId = normalizeId(
          payload.conversationId
        );

        if (!conversationId) return;

        const conversation = await getConversation(
          conversationId,
          userId
        );

        if (!conversation) return;

        const receiverId = conversation.participants
          .map(normalizeId)
          .find((id) => id !== userId);

        if (!receiverId) return;

        emitToUser(
          io,
          receiverId,
          "typing:stop",
          {
            conversationId,
            userId,
          }
        );
      } catch (error) {
        console.error("TYPING STOP ERROR:", error);
      }
    });

    socket.on("message:seen", async (payload = {}) => {
      try {
        const conversationId = normalizeId(
          payload.conversationId
        );

        const messageId = normalizeId(
          payload.messageId ||
          (
            Array.isArray(payload.messageIds)
              ? payload.messageIds[0]
              : null
          )
        );

        if (!conversationId || !messageId) return;

        const conversation = await getConversation(
          conversationId,
          userId
        );

        if (!conversation) return;

        const message = await Message.findOne({
          _id: messageId,
          conversation: conversationId,
        }).select("sender conversation");

        if (!message) return;

        const senderId = normalizeId(message.sender);

        if (!senderId || senderId === userId) return;

        emitToUser(
          io,
          senderId,
          "message:seen",
          {
            conversationId,
            messageId,
            seenBy: userId,
          }
        );
      } catch (error) {
        console.error("MESSAGE SEEN ERROR:", error);
      }
    });

    socket.on("user:join", () => {
      socket.join(getUserRoom(userId));
    });

    socket.on("disconnect", (reason) => {
      try {
        const becameOffline = removeSocketFromUser(
          io,
          userId,
          socket.id
        );

        if (becameOffline) {
          broadcastUserStatus(io, userId, false);
        }

        console.log(
          `Socket disconnected: ${socket.id} | User: ${userId} | Reason: ${reason}`
        );
      } catch (error) {
        console.error("SOCKET DISCONNECT ERROR:", error);
      }
    });
  });

  console.log("Socket.IO initialized successfully");

  return io;
}

module.exports = {
  initializeSocket,
};