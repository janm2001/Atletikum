require("dotenv").config();
const { apiRoute, initSentry } = require("./telemetry");
const sentry = initSentry();

const { randomUUID } = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const helmet = require("helmet");
const compression = require("compression");
const morgan = require("morgan");
const sanitizeMongo = require("./middleware/sanitizeMongo");
const errorHandler = require("./middleware/errorHandler");
const hpp = require("hpp");
const AppError = require("./utils/AppError");
const { authLimiter, globalLimiter } = require("./middleware/rateLimiters");
const authRoutes = require("./routes/authRoutes");
const exerciseRoutes = require("./routes/exerciseRoutes");
const workoutRoutes = require("./routes/workoutRoutes");
const workoutLogRoutes = require("./modules/workouts/workoutLogRoutes");
const articleRoutes = require("./routes/articleRoutes");
const quizRoutes = require("./routes/quizRoutes");
const achievementRoutes = require("./routes/achievementRoutes");
const leaderboardRoutes = require("./routes/leaderboardRoutes");
const recommendationRoutes = require("./routes/recommendationRoutes");
const userRoutes = require("./routes/userRoutes");
const analyticsRoutes = require("./routes/analyticsRoutes");
const analyticsEventRoutes = require("./routes/analyticsEventRoutes");
const challengeRoutes = require("./routes/challengeRoutes");
const adminUserRoutes = require("./routes/adminUserRoutes");
const adminChallengeRoutes = require("./routes/adminChallengeRoutes");
const weeklyPlanRoutes = require("./routes/weeklyPlanRoutes");
const { expireStreaks, startStreakExpirationJob } = require("./jobs/streakExpirationJob");
const {
  getClientUrl,
  getMongoUri,
  usesDedicatedWorker,
  getPort,
  getTrustProxy,
  validateServerEnvironment,
} = require("./config/env");

const path = require("path");

const app = express();

app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.set("X-Request-Id", req.requestId);
  next();
});
morgan.token("route", (req) => apiRoute(req.originalUrl));
app.use(morgan(":res[x-request-id] :method :route :status :response-time ms"));

const trustProxy = getTrustProxy();
if (trustProxy !== false) {
  app.set("trust proxy", trustProxy);
}

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "https://res.cloudinary.com"],
        objectSrc: ["'none'"],
        frameSrc: ["'none'"],
      },
    },
  }),
);
app.use(
  cors({
    origin: getClientUrl(),
    credentials: true,
    exposedHeaders: ["X-Request-Id"],
  }),
);
// The serverless entrypoint connects lazily. Let CORS finish OPTIONS first
// and keep connection failures inside the normal API error handler.
app.use(async (req, res, next) => {
  if (app.locals.ensureDatabase) await app.locals.ensureDatabase();
  next();
});
app.use(express.json({ limit: "10kb" }));
app.use(sanitizeMongo);
app.use(hpp());
app.use(compression());

app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.get("/api/cron/streak-expiration", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const secret = process.env.CRON_SECRET;
  if (!secret || req.get("Authorization") !== `Bearer ${secret}`) {
    throw new AppError("Neovlašten pristup.", 401);
  }
  if (usesDedicatedWorker()) return res.status(204).end();
  const modifiedCount = await expireStreaks();
  return res.json({ modifiedCount });
});

app.use("/api", globalLimiter);

app.use("/api/v1/auth", authLimiter, authRoutes);

app.use("/api/v1/exercises", exerciseRoutes);
app.use("/api/v1/workouts", workoutRoutes);
app.use("/api/v1/workout-logs", workoutLogRoutes);
app.use("/api/v1/articles", articleRoutes);
app.use("/api/v1/quiz", quizRoutes);
app.use("/api/v1/achievements", achievementRoutes);
app.use("/api/v1/leaderboard", leaderboardRoutes);
app.use("/api/v1/recommendations", recommendationRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/analytics", analyticsRoutes);
app.use("/api/v1/analytics-events", analyticsEventRoutes);
app.use("/api/v1/challenges", challengeRoutes);
app.use("/api/v1/admin/users", adminUserRoutes);
app.use("/api/v1/admin/challenges", adminChallengeRoutes);
app.use("/api/v1/weekly-plan", weeklyPlanRoutes);

app.get("/", (req, res) => {
  res.json({ status: "ok" });
});

app.use((req, res, next) => {
  next(new AppError(`Cannot ${req.method} ${req.originalUrl}`, 404));
});

sentry?.setupExpressErrorHandler(app, {
  shouldHandleError: (error) =>
    !["CastError", "ValidationError", "MulterError"].includes(error.name) &&
    error.code !== 11000 &&
    Number(error.statusCode ?? error.status ?? 500) >= 500,
});
app.use(errorHandler);

const startServer = async () => {
  validateServerEnvironment();

  await mongoose.connect(getMongoUri(), {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
    autoIndex: process.env.NODE_ENV !== "production",
  });
  console.log("MongoDB povezan!");

  if (process.env.NODE_ENV !== "test" && !usesDedicatedWorker()) {
    startStreakExpirationJob(sentry);
  }

  const port = getPort();

  return app.listen(port, () => {
    console.log(`Server pokrenut na portu: ${port}`);
  });
};

if (require.main === module) {
  startServer()
    .then((server) => {
      const shutdown = async (signal) => {
        console.log(`${signal} primljen, gašenje servera...`);
        server.close(async () => {
          require("./modules/catalog/exerciseCache.ts").closeCache();
          await mongoose.connection.close();
          await sentry?.close(2000);
          console.log("Server ugašen.");
          process.exit(0);
        });
      };
      process.on("SIGTERM", () => shutdown("SIGTERM"));
      process.on("SIGINT", () => shutdown("SIGINT"));
    })
    .catch(async (error) => {
      sentry?.captureException(error);
      await sentry?.close(2000);
      console.error("Greška pri pokretanju servera:", error);
      process.exit(1);
    });
}

process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Promise Rejection:", reason);
  // Don't exit — let existing shutdown handlers deal with it
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception:", error);
  if (sentry) {
    void sentry.close(2000).finally(() => process.exit(1));
  } else {
    process.exit(1);
  }
});

module.exports = {
  app,
  startServer,
};
