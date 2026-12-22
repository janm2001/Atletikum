const cron = require("node-cron");
const { User } = require("../models/User");
const { startOfUtcDay, addUtcDays } = require("../utils/dateUtils");

const expireStreaks = async (now = new Date()) => {
  const yesterday = addUtcDays(startOfUtcDay(now), -1);
  const { modifiedCount } = await User.updateMany(
    { lastActivityDate: { $lt: yesterday }, dailyStreak: { $gt: 0 } },
    { $set: { dailyStreak: 0 } },
  );
  console.info(`[StreakExpirationJob] Reset ${modifiedCount} streaks`);
  return modifiedCount;
};

const startStreakExpirationJob = (sentry) => {
  const run = async () => {
    try {
      await expireStreaks();
    } catch (error) {
      console.error("[StreakExpirationJob] Failed", error);
      sentry?.captureException(error);
    }
  };
  // Catch up after downtime. The conditional update is safe to repeat.
  void run();
  return cron.schedule("0 2 * * *", run, { timezone: "UTC", noOverlap: true });
};

module.exports = { expireStreaks, startStreakExpirationJob };
