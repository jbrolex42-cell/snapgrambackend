// Mount in server.js:  app.use("/api/encryption", encryptionRoutes);
const express = require("express");
const auth = require("../middleware/auth");
const validateDevice = require("../middleware/validateDevice");
const encryption = require("../controllers/encryptionController");

const router = express.Router();
router.use(auth);

router.get("/status", encryption.getEncryptionStatus);
router.post("/session-reset", validateDevice(), encryption.requestSessionReset);
router.post("/decrypt-failures", encryption.reportDecryptFailure);

module.exports = router;
