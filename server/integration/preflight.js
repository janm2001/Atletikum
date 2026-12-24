const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const { globSync } = require("node:fs");
const path = require("node:path");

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

test("Vercel includes the TS sources referenced by CommonJS imports", () => {
  const { builds } = require("../vercel.json");
  const { includeFiles } = builds.find(build => build.src === "api/index.js").config;
  for (const file of globSync("modules/**/*.ts", { cwd: path.join(__dirname, "..") })) {
    assert.ok(path.matchesGlob(file, includeFiles), file);
  }
});

test("login preflight bypasses startup checks and failures still carry CORS headers", async t => {
  const app = require("../api/index");
  const server = app.listen(0, "127.0.0.1");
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
  const failure = await fetch(url, { method: "POST", headers: { Origin: origin } });
  assert.equal(failure.status, 500);
  assert.equal(failure.headers.get("access-control-allow-origin"), origin);
  assert.equal((await failure.json()).code, "SERVER_ERROR");
});

test("a cold Vercel login connects to MongoDB and returns the expected origin", async t => {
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
  const server = app.listen(0, "127.0.0.1");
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
});
