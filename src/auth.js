const jwt = require("jsonwebtoken");

const ADMIN_PIN = process.env.ADMIN_PIN || "1234";
const JWT_SECRET = process.env.JWT_SECRET || "dev-admin-secret";
const TOKEN_TTL = "12h";

function validatePin(pin) {
  return String(pin || "") === String(ADMIN_PIN);
}

function createAdminToken() {
  return jwt.sign({ role: "admin" }, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : "";

  if (!token) {
    return res.status(401).json({ error: "Admin token is required." });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.role !== "admin") {
      return res.status(403).json({ error: "Admin role required." });
    }
    req.admin = payload;
    return next();
  } catch (error) {
    return res.status(401).json({ error: "Invalid or expired admin token." });
  }
}

module.exports = {
  validatePin,
  createAdminToken,
  requireAdmin,
};
