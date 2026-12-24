jest.mock("ioredis", () => jest.fn());
jest.mock("../models/Exercise", () => ({
  Exercise: { create: jest.fn(), findByIdAndUpdate: jest.fn(), findByIdAndDelete: jest.fn() },
}));
const Redis = require("ioredis");
const { Exercise } = require("../models/Exercise");
const { listExercises, closeCache } = require("../modules/catalog/exerciseCache.ts");
const service = require("../services/exerciseService");
const env = process.env;
let redis;

beforeEach(() => {
  process.env = { ...env, REDIS_URL: "redis://example.invalid" };
  redis = { on: jest.fn(), get: jest.fn(), del: jest.fn(), disconnect: jest.fn(),
    set: jest.fn().mockResolvedValue("OK"), eval: jest.fn() };
  Redis.mockImplementation(() => redis);
  jest.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  closeCache();
  process.env = env;
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it("does not connect when disabled and propagates database failures once", async () => {
  delete process.env.REDIS_URL;
  const load = jest.fn().mockRejectedValue(new Error("Mongo offline"));
  await expect(listExercises(load)).rejects.toThrow("Mongo offline");
  expect(load).toHaveBeenCalledTimes(1);
  expect(Redis).not.toHaveBeenCalled();
});

it("falls back on cache failures without repeating MongoDB operations", async () => {
  const load = jest.fn().mockResolvedValue([{ title: "Squat" }]);
  redis.get.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce("invalid JSON");
  redis.eval.mockRejectedValueOnce(new Error("offline"));
  for (let i = 0; i < 3; i++) expect(await listExercises(load)).toEqual([{ title: "Squat" }]);
  expect(load).toHaveBeenCalledTimes(3);
  expect(redis.eval).toHaveBeenCalledTimes(1);
});

it("invalidates after successful mutations even if Redis goes offline", async () => {
  redis.del.mockRejectedValue(new Error("offline"));
  const row = { title: "Squat" };
  Exercise.create.mockResolvedValue(row);
  Exercise.findByIdAndUpdate.mockResolvedValue(row);
  Exercise.findByIdAndDelete.mockResolvedValue(row);
  expect(await service.createExercise(row)).toBe(row);
  expect(await service.updateExercise("id", row)).toBe(row);
  await service.deleteExercise("id");
  expect(redis.del).toHaveBeenCalledTimes(3);
  Exercise.create.mockRejectedValueOnce(new Error("invalid"));
  await expect(service.createExercise(row)).rejects.toThrow("invalid");
  expect(redis.del).toHaveBeenCalledTimes(3);
});
