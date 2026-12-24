require("dotenv").config();
const sentry = require("./telemetry").initSentry();
const mongoose = require("mongoose");
const { getMongoUri, usesDedicatedWorker } = require("./config/env");
const { startStreakExpirationJob } = require("./jobs/streakExpirationJob");

async function main() {
  if (!usesDedicatedWorker()) {
    throw new Error("Set STREAK_SCHEDULER=worker on the worker and API");
  }
  await mongoose.connect(getMongoUri(), {
    maxPoolSize: 2,
    autoIndex: false,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
  });
  const task = startStreakExpirationJob(sentry, [5000, 30000]);
  async function shutdown() {
    process.off("SIGTERM", shutdown);
    process.off("SIGINT", shutdown);
    await task.stop();
    await mongoose.disconnect();
    await sentry?.close(2000);
  }
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

main().catch(async error => {
  console.error("[Worker] Startup failed. Check STREAK_SCHEDULER and MongoDB connectivity.");
  sentry?.captureException(error);
  await mongoose.disconnect();
  await sentry?.close(2000);
  process.exitCode = 1;
});
