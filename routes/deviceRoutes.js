const express = require("express");

const auth = require("../middleware/auth");

const {
  registerDevice,
  getUserDevices,
  getDevicePreKeyBundle,
  replenishPreKeys,
  reservePreKeyIds,
  revokeDevice,
} = require("../controllers/deviceController");

const router = express.Router();

router.use(auth);

router.post(
  "/",
  registerDevice
);

router.post(
  "/prekeys",
  replenishPreKeys
);

router.get(
  "/user/:userId",
  getUserDevices
);

router.get(
  "/user/:userId/bundle",
  getDevicePreKeyBundle
);

router.post("/prekeys/reserve", reservePreKeyIds);
router.delete("/:deviceId", revokeDevice);

module.exports = router;