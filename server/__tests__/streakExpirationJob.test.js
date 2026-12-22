jest.mock("node-cron", () => ({ schedule: jest.fn() }));

const cron = require("node-cron");
const { User } = require("../models/User");
const { startStreakExpirationJob } = require("../jobs/streakExpirationJob");
const { crons } = require("../vercel.json");

afterEach(() => {
  cron.schedule.mockClear();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("catches up on startup and expires streaks at the same UTC schedule as Vercel", async () => {
  jest.useFakeTimers().setSystemTime(new Date("2026-03-01T02:00:00Z"));
  jest.spyOn(console, "info").mockImplementation(() => {});
  const update = jest.spyOn(User, "updateMany").mockResolvedValue({ modifiedCount: 2 });
  startStreakExpirationJob();
  const [schedule, run, options] = cron.schedule.mock.calls[0];
  expect(schedule).toBe(crons[0].schedule);
  expect(options).toMatchObject({ timezone: "UTC", noOverlap: true });
  expect(update).toHaveBeenCalledWith(
    { lastActivityDate: { $lt: new Date("2026-02-28T00:00:00Z") }, dailyStreak: { $gt: 0 } },
    { $set: { dailyStreak: 0 } },
  );
  jest.setSystemTime(new Date("2026-03-02T02:00:00Z"));
  await run();
  expect(update).toHaveBeenCalledTimes(2);
  expect(update.mock.calls[1][0].lastActivityDate.$lt).toEqual(new Date("2026-03-01T00:00:00Z"));
});

it("reports failed background work to Sentry", async () => {
  const error = new Error("Offline");
  const sentry = { captureException: jest.fn() };
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "info").mockImplementation(() => {});
  jest.spyOn(User, "updateMany").mockResolvedValueOnce({ modifiedCount: 0 }).mockRejectedValue(error);
  startStreakExpirationJob(sentry);
  const [, run] = cron.schedule.mock.calls[0];
  await run();
  expect(sentry.captureException).toHaveBeenCalledWith(error);
});
