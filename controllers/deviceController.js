const mongoose = require("mongoose");

const Device = require("../models/Device");
const PreKey = require("../models/PreKey");

function getUserId(req) {
  return (
    req.user?._id?.toString() ||
    req.user?.id?.toString() ||
    req.userId?.toString() ||
    null
  );
}

function normalizeBase64(value, fieldName = "key data") {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Missing or invalid ${fieldName}`);
  }

  return value.trim();
}

function normalizePositiveInteger(value, fieldName) {
  const number = Number(value);

  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(`Invalid ${fieldName}`);
  }

  return number;
}

function normalizePreKeys(preKeys) {
  if (!Array.isArray(preKeys)) {
    throw new Error("preKeys must be an array");
  }

  const seen = new Set();

  return preKeys.map((key, index) => {
    if (!key || key.keyId === undefined || !key.publicKey) {
      throw new Error(`Invalid pre-key at index ${index}`);
    }

    const keyId = normalizePositiveInteger(
      key.keyId,
      `preKeys[${index}].keyId`
    );

    if (seen.has(keyId)) {
      throw new Error(`Duplicate pre-key ID: ${keyId}`);
    }

    seen.add(keyId);

    return {
      keyId,
      publicKey: normalizeBase64(
        key.publicKey,
        `preKeys[${index}].publicKey`
      ),
    };
  });
}

function normalizeSignedPreKey(value) {
  if (
    !value ||
    value.keyId === undefined ||
    !value.publicKey ||
    !value.signature
  ) {
    throw new Error("Invalid signed pre-key");
  }

  return {
    keyId: normalizePositiveInteger(
      value.keyId,
      "signedPreKey.keyId"
    ),
    publicKey: normalizeBase64(
      value.publicKey,
      "signedPreKey.publicKey"
    ),
    signature: normalizeBase64(
      value.signature,
      "signedPreKey.signature"
    ),
    createdAt: value.createdAt
      ? new Date(value.createdAt)
      : new Date(),
    expiresAt: value.expiresAt
      ? new Date(value.expiresAt)
      : null,
  };
}

function normalizeKyberPreKey(value) {
  if (
    !value ||
    value.keyId === undefined ||
    !value.publicKey ||
    !value.signature
  ) {
    throw new Error("Invalid Kyber pre-key");
  }

  return {
    keyId: normalizePositiveInteger(
      value.keyId,
      "kyberPreKey.keyId"
    ),
    publicKey: normalizeBase64(
      value.publicKey,
      "kyberPreKey.publicKey"
    ),
    signature: normalizeBase64(
      value.signature,
      "kyberPreKey.signature"
    ),
    createdAt: value.createdAt
      ? new Date(value.createdAt)
      : new Date(),
    expiresAt: value.expiresAt
      ? new Date(value.expiresAt)
      : null,
  };
}

async function registerDevice(req, res) {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    const {
      deviceId,
      registrationId,
      identityKey,
      signedPreKey,
      kyberPreKey,
      preKeys,
    } = req.body || {};

    const normalizedDeviceId = normalizePositiveInteger(
      deviceId,
      "deviceId"
    );

    const normalizedRegistrationId = normalizePositiveInteger(
      registrationId,
      "registrationId"
    );

    const normalizedIdentityKey = normalizeBase64(
      identityKey,
      "identityKey"
    );

    const normalizedSignedPreKey =
      normalizeSignedPreKey(signedPreKey);

    const normalizedKyberPreKey =
      normalizeKyberPreKey(kyberPreKey);

    const normalizedPreKeys = normalizePreKeys(preKeys);

    let device = await Device.findOne({
      user: userId,
      deviceId: normalizedDeviceId,
    });

    if (device) {
      if (
        device.registrationId !== normalizedRegistrationId ||
        device.identityKey !== normalizedIdentityKey
      ) {
        return res.status(409).json({
          message:
            "Device identity mismatch. Existing encryption identity was preserved.",
        });
      }

      device.isActive = true;
      device.lastSeenAt = new Date();

      await device.save();
    } else {
      device = await Device.create({
        user: userId,
        deviceId: normalizedDeviceId,
        registrationId: normalizedRegistrationId,
        identityKey: normalizedIdentityKey,
        signedPreKey: normalizedSignedPreKey,
        kyberPreKey: normalizedKyberPreKey,
        nextPreKeyId: 1,
        isActive: true,
        lastSeenAt: new Date(),
      });
    }

    let added = 0;

    if (normalizedPreKeys.length > 0) {
      const existingKeys = await PreKey.find({
        device: device._id,
        keyId: {
          $in: normalizedPreKeys.map((key) => key.keyId),
        },
      })
        .select("keyId publicKey")
        .lean();

      const existingById = new Map(
        existingKeys.map((key) => [
          key.keyId,
          key.publicKey,
        ])
      );

      for (const key of normalizedPreKeys) {
        if (
          existingById.has(key.keyId) &&
          existingById.get(key.keyId) !== key.publicKey
        ) {
          return res.status(409).json({
            message:
              `PreKey ID collision: ${key.keyId}. ` +
              "Existing server key was preserved.",
          });
        }
      }

      const newDocuments = normalizedPreKeys
        .filter((key) => !existingById.has(key.keyId))
        .map((key) => ({
          device: device._id,
          keyId: key.keyId,
          publicKey: key.publicKey,
          consumed: false,
          consumedAt: null,
        }));

      if (newDocuments.length > 0) {
        await PreKey.insertMany(newDocuments, {
          ordered: true,
        });

        added = newDocuments.length;
      }
    }

    // Find the highest ID, including consumed PreKeys.
    const highest = await PreKey.findOne({
      device: device._id,
    })
      .sort({ keyId: -1 })
      .select("keyId")
      .lean();

    const highestSubmitted = normalizedPreKeys.reduce(
      (maximum, key) => Math.max(maximum, key.keyId),
      0
    );

    const minimumNextId = Math.max(
      (highest?.keyId || 0) + 1,
      highestSubmitted + 1
    );

    await Device.updateOne(
      { _id: device._id },
      {
        $max: {
          nextPreKeyId: minimumNextId,
        },
        $set: {
          lastSeenAt: new Date(),
          isActive: true,
        },
      }
    );

    return res.status(200).json({
      success: true,
      device: {
        id: device._id,
        deviceId: device.deviceId,
        registrationId: device.registrationId,
      },
      addedPreKeys: added,
    });
  } catch (error) {
    console.error("REGISTER DEVICE ERROR:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        message: "Device or PreKey ID already exists",
      });
    }

    return res.status(500).json({
      message: "Unable to register device",
    });
  }
}

async function getUserDevices(req, res) {
  try {
    const userId = getUserId(req);
    const targetUserId = req.params.userId;

    if (!userId) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
      return res.status(400).json({
        message: "Invalid user id",
      });
    }

    const devices = await Device.find({
      user: targetUserId,
      isActive: true,
    })
      .select(
        "deviceId registrationId identityKey signedPreKey kyberPreKey"
      )
      .lean();

    return res.json({
      success: true,
      devices,
    });
  } catch (error) {
    console.error("GET DEVICES ERROR:", error);

    return res.status(500).json({
      message: "Unable to load devices",
    });
  }
}

async function getDevicePreKeyBundle(req, res) {
  try {
    const requesterId = getUserId(req);
    const targetUserId = req.params.userId;

    if (!requesterId) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(targetUserId)) {
      return res.status(400).json({
        message: "Invalid user id",
      });
    }

    const requestedDeviceId =
      req.query.deviceId !== undefined
        ? normalizePositiveInteger(
            req.query.deviceId,
            "deviceId"
          )
        : null;

    const deviceQuery = {
      user: targetUserId,
      isActive: true,
    };

    if (requestedDeviceId !== null) {
      deviceQuery.deviceId = requestedDeviceId;
    }

    const device = await Device.findOne(deviceQuery)
      .select(
        "_id deviceId registrationId identityKey signedPreKey kyberPreKey"
      )
      .lean();

    if (!device) {
      return res.status(404).json({
        message: "Device not found",
      });
    }

    if (
      !device.identityKey ||
      !device.signedPreKey ||
      !device.kyberPreKey
    ) {
      return res.status(409).json({
        message: "Device encryption keys are incomplete",
      });
    }

    const preKey = await PreKey.findOneAndUpdate(
      {
        device: device._id,
        consumed: false,
      },
      {
        $set: {
          consumed: true,
          consumedAt: new Date(),
        },
      },
      {
        sort: {
          createdAt: 1,
          _id: 1,
        },
        new: true,
      }
    ).lean();

    return res.json({
      success: true,
      bundle: {
        registrationId: device.registrationId,
        deviceId: device.deviceId,
        identityKey: device.identityKey,

        signedPreKey: {
          keyId: device.signedPreKey.keyId,
          publicKey: device.signedPreKey.publicKey,
          signature: device.signedPreKey.signature,
        },

        kyberPreKey: {
          keyId: device.kyberPreKey.keyId,
          publicKey: device.kyberPreKey.publicKey,
          signature: device.kyberPreKey.signature,
        },

        preKey: preKey
          ? {
              keyId: preKey.keyId,
              publicKey: preKey.publicKey,
            }
          : null,
      },
    });
  } catch (error) {
    console.error("GET PREKEY BUNDLE ERROR:", error);

    return res.status(500).json({
      message: "Unable to load encryption keys",
    });
  }
}

async function replenishPreKeys(req, res) {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    const { deviceId, preKeys } = req.body || {};

    const normalizedDeviceId = normalizePositiveInteger(
      deviceId,
      "deviceId"
    );

    const normalizedPreKeys = normalizePreKeys(preKeys);

    const device = await Device.findOne({
      user: userId,
      deviceId: normalizedDeviceId,
      isActive: true,
    });

    if (!device) {
      return res.status(404).json({
        message: "Device not found",
      });
    }

    if (normalizedPreKeys.length === 0) {
      return res.json({
        success: true,
        added: 0,
      });
    }

    const existingKeys = await PreKey.find({
      device: device._id,
      keyId: {
        $in: normalizedPreKeys.map((key) => key.keyId),
      },
    })
      .select("keyId publicKey")
      .lean();

    const existingById = new Map(
      existingKeys.map((key) => [
        key.keyId,
        key.publicKey,
      ])
    );

    for (const key of normalizedPreKeys) {
      if (
        existingById.has(key.keyId) &&
        existingById.get(key.keyId) !== key.publicKey
      ) {
        return res.status(409).json({
          message: `PreKey ID collision: ${key.keyId}`,
        });
      }
    }

    const documents = normalizedPreKeys
      .filter((key) => !existingById.has(key.keyId))
      .map((key) => ({
        device: device._id,
        keyId: key.keyId,
        publicKey: key.publicKey,
        consumed: false,
        consumedAt: null,
      }));

    if (documents.length > 0) {
      await PreKey.insertMany(documents, {
        ordered: true,
      });
    }

    const highestSubmitted = normalizedPreKeys.reduce(
      (maximum, key) => Math.max(maximum, key.keyId),
      0
    );

    await Device.updateOne(
      { _id: device._id },
      {
        $max: {
          nextPreKeyId: highestSubmitted + 1,
        },
      }
    );

    return res.json({
      success: true,
      added: documents.length,
    });
  } catch (error) {
    console.error("REPLENISH PREKEY ERROR:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        message: "One or more PreKey IDs already exist",
      });
    }

    return res.status(400).json({
      message: error.message || "Unable to replenish PreKeys",
    });
  }
}

async function reservePreKeyIds(req, res) {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        message: "Authentication required",
      });
    }

    const deviceId = normalizePositiveInteger(
      req.body?.deviceId,
      "deviceId"
    );

    const count = normalizePositiveInteger(
      req.body?.count,
      "count"
    );

    if (count > 1000) {
      return res.status(400).json({
        message: "Cannot reserve more than 1000 IDs",
      });
    }

    const device = await Device.findOne({
      user: userId,
      deviceId,
      isActive: true,
    }).select("_id nextPreKeyId");

    if (!device) {
      return res.status(404).json({
        message: "Device not found",
      });
    }

    // Find the highest existing ID, including consumed keys.
    const highest = await PreKey.findOne({
      device: device._id,
    })
      .sort({ keyId: -1 })
      .select("keyId")
      .lean();

    const minimumNextId = (highest?.keyId || 0) + 1;

    // Ensure the counter never moves backwards.
    await Device.updateOne(
      { _id: device._id },
      {
        $max: {
          nextPreKeyId: minimumNextId,
        },
      }
    );

    const reserved = await Device.findOneAndUpdate(
      {
        _id: device._id,
        user: userId,
        isActive: true,
        nextPreKeyId: {
          $lte: Number.MAX_SAFE_INTEGER - count,
        },
      },
      {
        $inc: {
          nextPreKeyId: count,
        },
      },
      {
        new: false,
      }
    ).select("nextPreKeyId");

    if (!reserved) {
      return res.status(409).json({
        message: "Unable to reserve PreKey IDs",
      });
    }

    return res.json({
      success: true,
      startId: reserved.nextPreKeyId,
      count,
    });
  } catch (error) {
    console.error("RESERVE PREKEY IDS ERROR:", error);

    return res.status(500).json({
      message: error.message || "Unable to reserve PreKey IDs",
    });
  }
}

async function listDevices(req, res) {
  try {
    const userId = req.params.userId;
    if (!mongoose.Types.ObjectId.isValid(userId)) return res.status(400).json({ message: "Invalid user id" });
    const devices = await Device.find({ user: userId, isActive: true })
      .select("deviceId registrationId identityKey signedPreKey kyberPreKey lastSeenAt").lean();
    return res.json({ success: true, devices });
  } catch (error) { return res.status(500).json({ message: "Unable to list devices" }); }
}

async function revokeDevice(req, res) {
  try {
    const deviceId = normalizePositiveInteger(req.params.deviceId, "deviceId");
    const device = await Device.findOneAndUpdate(
      { user: getUserId(req), deviceId, isActive: true },
      { $set: { isActive: false, revokedAt: new Date() } },
      { new: true }
    );
    if (!device) return res.status(404).json({ message: "Active device not found" });
    await PreKey.updateMany({ device: device._id, consumed: false }, { $set: { consumed: true, consumedAt: new Date() } });
    return res.json({ success: true, device: { deviceId: device.deviceId, revokedAt: device.revokedAt || new Date() } });
  } catch (error) { return res.status(400).json({ message: error.message || "Unable to revoke device" }); }
}

module.exports = {
  registerDevice,
  getUserDevices,
  getDevicePreKeyBundle,
  replenishPreKeys,
  reservePreKeyIds,
  listDevices,
  revokeDevice,
};