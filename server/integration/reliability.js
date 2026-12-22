const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { before, after, test } = require("node:test");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = randomUUID();
process.env.CRON_SECRET = randomUUID();
process.env.ARTICLE_IMAGE_STORAGE = "local";

const { app } = require("../index");
const { User } = require("../models/User");
const { Article } = require("../models/Article");
const { ArticleBookmark } = require("../models/ArticleBookmark");
const { UserChallengeProgress } = require("../models/UserChallengeProgress");
const { Workout } = require("../models/Workout");
const { WorkoutLog } = require("../models/WorkoutLog");
const { WeeklyPlan } = require("../models/WeeklyPlan");
const { XpLedger } = require("../models/XpLedger");
const { QuizCompletion } = require("../models/QuizCompletion");
const { getOrCreateWeeklyChallenges } = require("../services/weeklyChallengeService");
const { updateReadingProgress } = require("../services/articleService");
const { startOfUtcDay, addUtcDays } = require("../utils/dateUtils");
const { crons } = require("../vercel.json");

let replica, server, origin;

before(async () => {
  // Start a disposable database even if the developer has a real MONGO_URI.
  replica = await MongoMemoryReplSet.create({
    binary: { version: "8.0.11" },
    replSet: { count: 1 },
  });
  await mongoose.connect(replica.getUri("reliability"));
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = "http://127.0.0.1:" + server.address().port;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await replica?.stop();
});

async function athlete() {
  const name = randomUUID();
  const user = await User.create({
    username: name, email: name + "@example.org", password: randomUUID(), trainingFrequency: 3,
  });
  const id = String(user._id);
  const token = jwt.sign({ id }, process.env.JWT_SECRET);
  const request = async (method, path, body, headers = {}) => {
    const response = await fetch(origin + "/api/v1" + path, {
      method,
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    return { ...await response.json(), httpStatus: response.status };
  };
  return { id, request };
}

const article = () => Article.create({
  title: "Test", summary: "Summary", content: "Text", tag: "TRAINING",
  quiz: [{ question: "Test?", options: ["A", "B"], correctIndex: 0 }],
});

// Fail after a real write, before the service can commit it.
function failAfterWrite(t, model) {
  const original = model.collection.findOneAndUpdate;
  return t.mock.method(model.collection, "findOneAndUpdate", async function (...args) {
    const result = await original.apply(this, args);
    if (result) throw new Error("Injected write failure");
    return result;
  });
}

test("concurrent completions, retries and late partial progress count a distinct article once", async () => {
  const { id, request } = await athlete();
  const first = await article();
  const path = "/articles/" + first.id + "/progress";
  const complete = () => request("PATCH", path, { progressPercent: 100 });
  const results = await Promise.all([complete(), complete(), complete()]);
  for (const result of results) assert.equal(result.httpStatus, 200, result.message);
  assert.equal((await complete()).httpStatus, 200);
  const late = await request("PATCH", path, { progressPercent: 25 });
  assert.equal(late.data.bookmark.progressPercent, 100);
  assert.equal(late.data.bookmark.isCompleted, true);
  const progress = await UserChallengeProgress.findOne({ userId: id });
  assert.equal(progress.currentCount, 1);
  assert.equal(progress.completed, false);
  assert.deepEqual(progress.creditedArticles.map(String), [first.id]);

  for (let i = 0; i < 5; i++) {
    const next = await article();
    const response = await request("PATCH", "/articles/" + next.id + "/progress", { isCompleted: true });
    assert.equal(response.httpStatus, 200, response.message);
  }
  const done = await UserChallengeProgress.findById(progress._id);
  assert.equal(done.completed, true);
  assert.equal(done.currentCount, 5);
  assert.equal(done.creditedArticles.length, 5);
});

test("parallel articles count separately and a new week gets an independent reading target", async () => {
  const { id, request } = await athlete();
  const missing = await request("PATCH", "/articles/" + new mongoose.Types.ObjectId() + "/progress", { isCompleted: true });
  assert.equal(missing.httpStatus, 404);
  assert.equal(await UserChallengeProgress.countDocuments({ userId: id }), 0);

  const items = await Promise.all([article(), article(), article()]);
  const read = (item, now) => updateReadingProgress({
    userId: id, articleId: item.id, payload: { progressPercent: 100 }, now,
  });
  const sunday = new Date("2026-03-22T23:59:59Z");
  await Promise.all(items.map((item) => read(item, sunday)));
  await read(items[0], new Date("2026-03-23T00:00:00Z"));
  const rows = await UserChallengeProgress.find({ userId: id }).sort({ currentCount: 1 });
  assert.deepEqual(rows.map((row) => row.currentCount), [1, 3]);
});

test("reading failures roll back the bookmark and credit and allow a clean retry", async (t) => {
  const { id, request } = await athlete();
  const item = await article();
  const complete = () => request("PATCH", "/articles/" + item.id + "/progress", { isCompleted: true });
  const fault = failAfterWrite(t, UserChallengeProgress);
  const failed = await complete();
  fault.mock.restore();
  assert.equal(failed.httpStatus, 500);
  assert.equal(failed.message, "Injected write failure");
  assert.equal(await ArticleBookmark.countDocuments({ user: id }), 0);
  assert.equal(await UserChallengeProgress.countDocuments({ userId: id }), 0);
  assert.equal((await complete()).httpStatus, 200);
  assert.equal((await UserChallengeProgress.findOne({ userId: id })).currentCount, 1);
});

test("workout rollback covers XP, streak, challenge and plan, then a lost response is replayable", async (t) => {
  const { id, request } = await athlete();
  const exerciseId = new mongoose.Types.ObjectId();
  const workout = await Workout.create({
    title: "Training", exercises: [{ exerciseId, sets: 1, reps: "8", rpe: "7", baseXp: 20 }],
  });
  const key = randomUUID();
  const submit = () => request("POST", "/workout-logs", {
    workoutId: workout.id, completedExercises: [{ exerciseId, resultValue: 8, loadKg: 52, rpe: 7 }],
  }, { "X-Idempotency-Key": key });
  const fault = failAfterWrite(t, WeeklyPlan);
  const failed = await submit();
  fault.mock.restore();
  assert.equal(failed.httpStatus, 500);
  assert.equal(failed.message, "Injected write failure");
  assert.equal(await WorkoutLog.countDocuments({ user: id }), 0);
  assert.equal(await WeeklyPlan.countDocuments({ userId: id }), 0);
  assert.equal(await UserChallengeProgress.countDocuments({ userId: id }), 0);
  assert.equal(await XpLedger.countDocuments({ user: id }), 0);
  const beforeRetry = await User.findById(id);
  assert.equal(beforeRetry.totalXp, 0);
  assert.equal(beforeRetry.dailyStreak, 0);

  const saved = await submit();
  assert.equal(saved.httpStatus, 201, saved.message);
  const replay = await submit();
  assert.equal(replay.httpStatus, 201, replay.message);
  assert.equal(replay.data.workoutLog._id, saved.data.workoutLog._id);
  assert.equal(await WorkoutLog.countDocuments({ user: id }), 1);
  assert.equal(await XpLedger.countDocuments({ user: id }), 1);
  assert.equal((await User.findById(id)).totalXp, saved.data.totalXpGained);
  assert.equal((await UserChallengeProgress.findOne({ userId: id })).currentCount, 1);
  assert.equal((await WeeklyPlan.findOne({ userId: id })).completedDays.length, 1);
});

test("concurrent quiz submissions yield a single completion and a cooldown", async () => {
  const { id, request } = await athlete();
  const item = await article();
  const submit = () => request("POST", "/quiz/" + item.id + "/submit", { submittedAnswers: [0] });
  const results = await Promise.all([submit(), submit()]);
  assert.deepEqual(results.map((result) => result.httpStatus).sort(), [201, 429]);
  assert.equal(await QuizCompletion.countDocuments({ user: id }), 1);
  assert.equal(await XpLedger.countDocuments({ user: id }), 1);
});

test("two simultaneous claims award the final challenge and split bonus exactly once", async () => {
  const { id, request } = await athlete();
  const challenges = await getOrCreateWeeklyChallenges(new Date());
  const last = challenges.find((c) => c.type === "workout");
  await UserChallengeProgress.insertMany(challenges.map((challenge) => ({
    userId: id, challengeId: challenge._id, completed: true, claimed: challenge.type !== "workout",
  })));
  const claim = () => request("POST", "/challenges/weekly/" + last._id + "/claim");
  const results = await Promise.all([claim(), claim()]);
  for (const result of results) assert.equal(result.httpStatus, 200, result.message);
  assert.equal(results.filter((r) => r.data.allChallengesCompleted.bonusAwarded).length, 1);
  const user = await User.findById(id);
  assert.equal(user.brainXp, 25);
  assert.equal(user.bodyXp, last.xpReward + 25);
  assert.equal(await XpLedger.countDocuments({ user: id }), 3);
});

test("the configured cron endpoint fails closed and resets only expired streaks once", async () => {
  const { id } = await athlete();
  const yesterday = addUtcDays(startOfUtcDay(), -1);
  const cron = crons.find((job) => job.path === "/api/cron/streak-expiration");
  assert.equal(cron.schedule, "0 2 * * *");
  const run = (secret) => fetch(origin + cron.path, { headers: { Authorization: "Bearer " + secret } });
  const secret = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  assert.equal((await run("undefined")).status, 401);
  process.env.CRON_SECRET = secret;
  assert.equal((await run("invalid")).status, 401);
  await User.updateOne({ _id: id }, { dailyStreak: 7, lastActivityDate: yesterday });
  assert.equal((await (await run(secret)).json()).modifiedCount, 0);
  await User.updateOne({ _id: id }, { lastActivityDate: new Date(yesterday.getTime() - 1) });
  assert.equal((await (await run(secret)).json()).modifiedCount, 1);
  assert.equal((await (await run(secret)).json()).modifiedCount, 0);
  assert.equal((await User.findById(id)).dailyStreak, 0);
});
