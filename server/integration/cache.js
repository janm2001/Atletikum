const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const Redis = require("ioredis");
const { listExercises, invalidateExercises, closeCache } = require("../modules/catalog/exerciseCache.ts");

if (!process.env.TEST_REDIS_URL) throw new Error("Set TEST_REDIS_URL to a disposable Redis instance");
process.env.REDIS_URL = process.env.TEST_REDIS_URL;
process.env.CACHE_NAMESPACE = randomUUID();
const key = "atletikum:" + process.env.CACHE_NAMESPACE + ":exercises:v1";
const probe = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
after(async () => {
  await invalidateExercises();
  closeCache();
  probe.disconnect();
});

test("Redis serves catalog hits with a bounded lifetime and invalidates after changes", async () => {
  const rows = [{ title: "Squat" }];
  await listExercises(async () => rows);
  assert.deepEqual(await listExercises(async () => assert.fail("cache miss")), rows);
  const ttl = await probe.ttl(key);
  assert.ok(ttl > 0 && ttl <= 60);
  await invalidateExercises();
  assert.equal(await probe.exists(key), 0);
});

test("a stale read cannot overwrite the result of a later edit", async () => {
  await invalidateExercises();
  const before = await listExercises(async () => {
    await invalidateExercises();
    await listExercises(async () => [{ title: "new" }]);
    return [{ title: "old" }];
  });
  assert.equal(before[0].title, "old");
  assert.deepEqual(await listExercises(async () => assert.fail("cache miss")), [{ title: "new" }]);
});
