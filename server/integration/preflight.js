const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const { createServer } = require("node:http");

const origin = "https://atletikum-e623.vercel.app";
Object.assign(process.env, {
  NODE_ENV: "production",
  CLIENT_URL: origin,
  SENTRY_DSN: "",
  JWT_SECRET: "",
  MONGO_URI: "",
  REDIS_URL: "",
  ARTICLE_IMAGE_STORAGE: "local",
});

test("login preflight bypasses startup checks and failures still carry CORS headers", async t => {
  const app = require("../api/index");
  const server = createServer(app).listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/api/v1/auth/login";
  const headers = {
    Origin: origin,
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "content-type,authorization",
  };
  const preflight = await fetch(url, { method: "OPTIONS", headers });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.match(preflight.headers.get("access-control-allow-methods"), /POST/);
  assert.match(preflight.headers.get("access-control-allow-headers"), /content-type/i);
  const foreign = "https://untrusted.invalid";
  const other = await fetch(url, { method: "OPTIONS", headers: { ...headers, Origin: foreign } });
  assert.equal(other.headers.get("access-control-allow-origin"), origin);
  assert.equal(require.cache[require.resolve("../dist/index.js")], undefined);

  // Force a failure while loading the app, before Express can handle errors.
  process.env.TRUST_PROXY = "invalid";
  try {
    const startup = await fetch(url, { method: "POST", headers: { Origin: origin } });
    assert.equal(startup.status, 503);
    assert.equal(startup.headers.get("access-control-allow-origin"), origin);
    const error = await startup.json();
    assert.equal(error.code, "SERVICE_UNAVAILABLE");
    assert.ok(error.requestId);
    assert.equal(startup.headers.get("x-request-id"), error.requestId);
  } finally {
    process.env.TRUST_PROXY = "false";
  }

  // A later request retries initialization. Missing database configuration
  // is now handled by the regular Express error middleware.
  const failure = await fetch(url, { method: "POST", headers: { Origin: origin } });
  assert.equal(failure.status, 500);
  assert.equal(failure.headers.get("access-control-allow-origin"), origin);
  assert.equal((await failure.json()).code, "SERVER_ERROR");
});

test("a Vercel login connects to MongoDB and returns the expected origin", async t => {
  const { MongoMemoryServer } = require("mongodb-memory-server-core");
  const { randomUUID } = require("node:crypto");
  const mongoose = require("mongoose");
  const db = await MongoMemoryServer.create({ binary: { version: "8.0.11" } });
  t.after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });
  const uri = db.getUri("login");
  process.env.MONGO_URI = uri;
  process.env.JWT_SECRET = randomUUID();
  process.env.RESEND_API_KEY = "test-only";
  const username = "testAthlete";
  const password = randomUUID();
  const client = new mongoose.mongo.MongoClient(uri);
  try {
    await client.db().collection("users").insertOne({
      username, password: await require("bcryptjs").hash(password, 4),
      email: "athlete@example.org", trainingFrequency: 3,
    });
  } finally {
    await client.close();
  }

  const app = require("../api/index");
  const server = createServer(app).listen(0, "127.0.0.1");
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, "listening");
  const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/v1/auth/login", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.ok((await response.json()).token);
  for (const file of ["catalog/exerciseCache", "workouts/workoutMetrics", "progression/awardXp"]) {
    assert.ok(require.cache[require.resolve("../dist/modules/" + file + ".js")], file);
  }
});
