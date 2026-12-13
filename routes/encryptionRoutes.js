const express = require("express");
const auth = require("../middleware/auth");
const { sendEncryptedMessage, validateEnvelope } = require("../controllers/encryptionController");
const router = express.Router();
router.use(auth);
router.post("/messages", sendEncryptedMessage);
router.post("/envelope/validate", validateEnvelope);
router.get("/status", (req, res) => res.json({ success: true, protocol: "signal-v1", serverStoresPlaintext: false }));
module.exports = router;
