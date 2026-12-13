function validateDevice(req, res, next) {
  const value = req.body?.deviceId ?? req.params?.deviceId ?? req.query?.deviceId;
  if (value === undefined) return res.status(400).json({ message: "deviceId is required" });
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) return res.status(400).json({ message: "deviceId must be a positive 32-bit integer" });
  if (req.body && req.body.deviceId !== undefined) req.body.deviceId = id;
  return next();
}
module.exports = validateDevice;
