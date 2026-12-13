// Mounted at /api/devices (unchanged). All previous routes keep their path and response shape.
const express = require("express");
const auth = require("../middleware/auth");
const validateDevice = require("../middleware/validateDevice");
const device = require("../controllers/deviceController");
const preKey = require("../controllers/preKeyController");

const router = express.Router();
router.use(auth);

router.post("/", device.registerDevice);
router.get("/me", device.getMyDevices);
router.put("/signed-keys", validateDevice(), device.rotateSignedKeys);
router.delete("/:deviceId", device.revokeDevice);

router.post("/prekeys", validateDevice(), preKey.replenishPreKeys);
router.post("/prekeys/reserve", validateDevice(), preKey.reservePreKeyIds);
router.get("/prekeys/count", validateDevice(), preKey.getPreKeyCount);

router.get("/user/:userId", device.getUserDevices);
router.get("/user/:userId/bundle", preKey.getDevicePreKeyBundle);

module.exports = router;
