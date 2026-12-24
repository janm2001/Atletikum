require("dotenv").config({ path: require("path").join(__dirname, "../.env") });
const { randomUUID } = require("node:crypto");
const cors = require("../middleware/cors");
const { getMongoUri, validateServerEnvironment } = require("../config/env");

let app;
let connecting;

async function ensureDatabase() {
  const mongoose = require("mongoose");
  if (mongoose.connection.readyState === 1) return;
  if (!connecting) {
    validateServerEnvironment();
    connecting = mongoose.connect(getMongoUri(), {
      autoIndex: process.env.NODE_ENV !== "production",
      serverSelectionTimeoutMS: 5000,
    }).finally(() => { connecting = undefined; });
  }
  await connecting;
}

module.exports = (req, res) => {
  // A preflight needs only the configured origin, even on a cold function.
  if (req.method === "OPTIONS") return cors(req, res, () => res.end());

  if (!app) {
    try {
      // vercel-build rewrites all local .ts imports to emitted CommonJS files.
      const compiled = require("../dist/index.js");
      compiled.app.locals.ensureDatabase = ensureDatabase;
      app = compiled.app;
    } catch (error) {
      const requestId = randomUUID();
      console.error("[API] Startup failed", requestId, error.code || error.name);
      return cors(req, res, () => {
        res.writeHead(503, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Request-Id": requestId,
        });
        res.end(JSON.stringify({
          status: "error", code: "SERVICE_UNAVAILABLE", retryable: true, requestId,
          message: "Usluga trenutno nije dostupna.",
        }));
      });
    }
  }
  return app(req, res);
};
