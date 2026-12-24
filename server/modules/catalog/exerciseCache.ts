import type RedisClient from "ioredis";
const Redis: typeof RedisClient = require("ioredis");
const { randomUUID } = require("node:crypto");

let client: RedisClient | undefined;
let unavailable = false;
function warn() {
  if (!unavailable) console.warn("[ExerciseCache] Redis unavailable, using MongoDB");
  unavailable = true;
}

function connection() {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return;
  if (!client) {
    client = new Redis(url, {
      connectTimeout: 500,
      commandTimeout: 300,
      maxRetriesPerRequest: 0,
      autoResendUnfulfilledCommands: false,
      retryStrategy: attempts => Math.min(1000 * attempts, 30000),
    });
    client.on("error", warn);
    client.on("ready", () => { unavailable = false; });
  }
  return client.status === "reconnecting" ? undefined : client;
}

function closeCache() {
  client?.disconnect();
  client = undefined;
}

// A write deletes the in-flight marker too. A slow pre-edit read can only
// publish while it still owns that marker, even across API instances.
const publish = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('SET', KEYS[1], ARGV[2], 'EX', 60)
  end
  return 0
`;

const key = () => "atletikum:" + (process.env.CACHE_NAMESPACE || process.env.NODE_ENV || "development") + ":exercises:v1";

async function listExercises<T>(load: () => Promise<T[]>) {
  let redis;
  const marker = "loading:" + randomUUID();
  const name = key();
  try {
    redis = connection();
    if (!redis) return load();
    const raw = await redis.get(name);
    if (raw?.startsWith("loading:")) return load();
    if (raw) {
      const rows = JSON.parse(raw);
      if (Array.isArray(rows)) return rows;
    }
    if (!await redis.set(name, marker, "EX", 5, "NX")) return load();
  } catch {
    warn();
    return load();
  }

  const rows = await load();
  try {
    await redis.eval(publish, 1, name, marker, JSON.stringify(rows));
  } catch {
    warn();
  }
  return rows;
}

async function invalidateExercises() {
  try {
    await connection()?.del(key());
  } catch {
    warn();
  }
}

module.exports = { listExercises, invalidateExercises, closeCache };
