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

const startStreakExpirationJob = (sentry, retryDelays = []) => {
  const controller = new AbortController();
  const { signal } = controller;
  let active;
  async function execute() {
    for (let attempt = 0; !signal.aborted; attempt++) {
      try {
        await expireStreaks();
        return;
      } catch (error) {
        if (attempt === retryDelays.length) {
          console.error("[StreakExpirationJob] Failed");
          sentry?.captureException(error);
          return;
        }
        console.warn("[StreakExpirationJob] Retrying");
        await require("node:timers/promises").setTimeout(retryDelays[attempt], null, { signal })
          .catch(err => { if (!signal.aborted) throw err; });
      }
    }
  }

  // Include startup catch-up in the overlap guard.
  function run() {
    active ??= execute().finally(() => { active = undefined; });
    return active;
  }
  const ready = run();
  const task = cron.schedule("0 2 * * *", run, { timezone: "UTC", noOverlap: true });
  return {
    ready,
    async stop() {
      controller.abort();
      await task.stop();
      await active;
    },
  };
};

module.exports = { expireStreaks, startStreakExpirationJob };
