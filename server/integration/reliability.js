const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { before, after, test } = require("node:test");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");

process.env.NODE_ENV = "test";
process.env.STREAK_SCHEDULER = "default";
process.env.REDIS_URL = "";
process.env.TZ = "America/Los_Angeles";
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
const { ensureIndexes } = require("../migrations/001-integrity-indexes");
const { auditXp } = require("../modules/progression/xpIntegrity");
const { getDailyProgress, getWeeklyStats } = require("../modules/workouts/dailyLimitService");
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
    const result = await response.json();
    if (!response.ok) {
      assert.ok(result.requestId);
      assert.equal(result.requestId, response.headers.get("x-request-id"));
      assert.ok(result.code);
    }
    return { ...result, httpStatus: response.status };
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
  let injected = false;
  const fault = t.mock.method(model.collection, "findOneAndUpdate", async function (...args) {
    const result = await original.apply(this, args);
    if (result) {
      injected = true;
      throw new Error("Injected write failure");
    }
    return result;
  });
  return () => {
    fault.mock.restore();
    assert.ok(injected, "expected a failure after the database write");
  };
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
  const restore = failAfterWrite(t, UserChallengeProgress);
  const failed = await complete();
  restore();
  assert.equal(failed.httpStatus, 500);
  assert.equal(failed.code, "SERVER_ERROR");
  assert.equal(failed.retryable, true);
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
  const submit = (loadKg = 52) => request("POST", "/workout-logs", {
    workoutId: workout.id, completedExercises: [{ exerciseId, resultValue: 8, loadKg, rpe: 7 }],
  }, { "X-Idempotency-Key": key, "X-Workout-Owner": String(id) });
  const wrongOwner = await request("POST", "/workout-logs", {
    workoutId: workout.id, completedExercises: [{ exerciseId, resultValue: 8, loadKg: 52, rpe: 7 }],
  }, { "X-Idempotency-Key": key, "X-Workout-Owner": "other-athlete" });
  assert.equal(wrongOwner.httpStatus, 409);
  assert.equal(wrongOwner.code, "WORKOUT_OWNER_MISMATCH");
  assert.equal(await WorkoutLog.countDocuments({ user: id }), 0);
  const restore = failAfterWrite(t, WeeklyPlan);
  const failed = await submit();
  restore();
  assert.equal(failed.httpStatus, 500);
  assert.equal(failed.code, "SERVER_ERROR");
  assert.equal(failed.retryable, true);
  assert.equal(await WorkoutLog.countDocuments({ user: id }), 0);
  assert.equal(await WeeklyPlan.countDocuments({ userId: id }), 0);
  assert.equal(await UserChallengeProgress.countDocuments({ userId: id }), 0);
  assert.equal(await XpLedger.countDocuments({ user: id }), 0);
  const beforeRetry = await User.findById(id);
  assert.equal(beforeRetry.totalXp, 0);
  assert.equal(beforeRetry.dailyStreak, 0);

  const [saved, concurrent] = await Promise.all([submit(), submit()]);
  assert.equal(concurrent.httpStatus, 201, concurrent.message);
  assert.equal((await submit(54)).code, "SUBMISSION_CONFLICT");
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
  const replay = await claim();
  assert.ok(replay.data.claim.claimedAt);
  for (const result of results) assert.equal(result.data.claim.claimedAt, replay.data.claim.claimedAt);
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
  process.env.STREAK_SCHEDULER = "worker";
  try {
    assert.equal((await run("invalid")).status, 401);
    assert.equal((await run(secret)).status, 204);
    assert.equal((await User.findById(id)).dailyStreak, 7);
  } finally {
    process.env.STREAK_SCHEDULER = "default";
  }
  assert.equal((await (await run(secret)).json()).modifiedCount, 1);
  assert.equal((await (await run(secret)).json()).modifiedCount, 0);
  assert.equal((await User.findById(id)).dailyStreak, 0);
});

test("the dedicated worker catches up against the isolated database on startup", async t => {
  const { spawn } = require("node:child_process");
  const { setTimeout: delay } = require("node:timers/promises");
  const { id } = await athlete();
  await User.updateOne({ _id: id }, { dailyStreak: 7, lastActivityDate: addUtcDays(startOfUtcDay(), -3) });
  const worker = spawn(process.execPath, [require.resolve("../worker")], {
    env: { ...process.env, STREAK_SCHEDULER: "worker", MONGO_URI: replica.getUri("reliability") },
    stdio: "ignore",
    windowsHide: true,
  });
  const exited = once(worker, "exit");
  t.after(async () => {
    worker.kill();
    await exited;
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    assert.equal(worker.exitCode, null, "worker exited during startup");
    if ((await User.findById(id)).dailyStreak === 0) return;
    await delay(100);
  }
  assert.fail("worker did not reset the expired streak");
});

test("index migration replaces only the legacy workout key and is repeatable", async () => {
  await WorkoutLog.collection.createIndex({ idempotencyKey: 1 }, { sparse: true, unique: true });
  await WorkoutLog.collection.dropIndex("user_1_idempotencyKey_1");
  await assert.rejects(ensureIndexes(), /Missing required/);
  await ensureIndexes({ apply: true });
  await ensureIndexes({ apply: true });
  await ensureIndexes();
  const indexes = await WorkoutLog.listIndexes();
  assert.ok(indexes.some((index) => index.name === "user_1_date_-1"));
  assert.ok(!indexes.some((index) => index.name === "idempotencyKey_1"));
});

test("quiz retries replay the score, reject changed answers and isolate athletes", async () => {
  const item = await article();
  const { id, request } = await athlete();
  const key = randomUUID();
  const submit = (send, answer = 0, token = key) => send("POST", "/quiz/" + item.id + "/submit",
    { submittedAnswers: [answer] }, { "X-Idempotency-Key": token });
  const [first, second] = await Promise.all([submit(request), submit(request)]);
  assert.equal(first.httpStatus, 201, first.message);
  assert.equal(second.httpStatus, 201, second.message);
  assert.deepEqual(first.data.completion, second.data.completion);
  assert.deepEqual((await submit(request)).data.completion, first.data.completion);
  assert.equal((await submit(request, 1)).code, "SUBMISSION_CONFLICT");
  assert.equal((await submit(request, 0, randomUUID())).code, "QUIZ_COOLDOWN");
  assert.equal((await submit(request, 0, "bad key")).code, "INVALID_SUBMISSION_KEY");
  assert.equal((await submit((await athlete()).request)).httpStatus, 201);
  assert.equal(await QuizCompletion.countDocuments({ user: id }), 1);
  const entry = await XpLedger.findOne({ user: id }).lean();
  assert.equal(entry.rewardId, "quiz:" + (await QuizCompletion.findOne({ user: id })).id);
  delete entry._id;
  await assert.rejects(XpLedger.create(entry), { code: 11000 });
});

test("the read-only audit catches swapped category balances with a correct total", async () => {
  const { id } = await athlete();
  await User.updateOne({ _id: id }, { brainXp: 10, totalXp: 10 });
  await XpLedger.create({ user: id, amount: 10, source: "workout", category: "body" });
  const issues = [];
  await auditXp((issue) => issues.push(issue));
  const result = issues.find((issue) => String(issue.userId) === id);
  assert.equal(result.discrepancies.length, 2);
  assert.equal((await User.findById(id)).brainXp, 10);
});

test("daily limits and distinct active days use UTC midnight and ISO Monday", async () => {
  const { id } = await athlete();
  const now = new Date("2026-03-30T00:10:00Z");
  const dates = ["2026-03-29T23:59:59Z", "2026-03-30T00:00:00Z", "2026-03-30T00:02:00Z",
    "2026-03-31T00:00:00Z"];
  await WorkoutLog.insertMany(dates.map((date) => ({
    user: id, workoutId: new mongoose.Types.ObjectId(), date,
  })));
  const daily = await getDailyProgress({ userId: id, now });
  assert.equal(daily.completed, 2);
  assert.equal(daily.canTrain, false);
  const week = await getWeeklyStats({ userId: id, now });
  assert.equal(week.totalSessions, 2);
  assert.deepEqual(week.completedDays, [1]);
});
