import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deleteDB } from "idb";
import { waitFor } from "@testing-library/react";
import { apiClient } from "@/utils/apiService";
import { STORAGE_KEYS } from "@/constants/storageKeys";
import { queuedWorkouts, submitWorkout, watchQueue } from "@/utils/workoutQueue";
import { clearDraft, getDraft, saveDraft } from "@/utils/workoutDraftStorage";
import type { WorkoutDraft } from "@/types/Workout/workoutDraft";

vi.mock("@/utils/apiService", () => ({ apiClient: { post: vi.fn() } }));
const post = vi.mocked(apiClient.post);

function draft(key: string, userId = "athlete"): WorkoutDraft {
  const values = { resultValue: 5, loadKg: 40, rpe: 7 };
  return {
    version: 2, workoutId: "workout", userId, idempotencyKey: key,
    startedAt: "2025-01-01T10:00:00Z", lastSavedAt: "2025-01-01T11:00:00Z",
    exerciseIndex: 0, exercises: [{ exerciseId: "a", setIndex: 0, sets: [values] }],
    pending: [{ exerciseId: "a", ...values }],
  };
}

function ack(key: string, user = "athlete") {
  return { data: { data: { workoutLog: {
    _id: "log", user, workoutId: "workout", idempotencyKey: key,
  } } } };
}

let online = true;
beforeEach(() => {
  online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  localStorage.setItem(STORAGE_KEYS.TOKEN, "token");
});
afterEach(async () => {
  vi.restoreAllMocks();
  post.mockReset();
  localStorage.clear();
  await deleteDB("atletikum-workouts");
});

it("commits the final snapshot before POST and retains it through missing or wrong acknowledgements", async () => {
  const original = draft("one");
  saveDraft(original);
  post.mockImplementationOnce(async () => {
    expect(await queuedWorkouts("athlete")).toEqual([original]);
    return ack("wrong-key");
  }).mockResolvedValueOnce(ack("one", "other")).mockResolvedValueOnce(ack("one"));
  await expect(submitWorkout(original, "token")).rejects.toThrow("Unconfirmed");
  await expect(submitWorkout(original, "token")).rejects.toThrow("Unconfirmed");
  expect(getDraft("workout", "athlete")).toEqual(original);
  const [stored] = await queuedWorkouts("athlete");
  await submitWorkout(stored, "token", true);
  expect(post.mock.calls[2]).toEqual(post.mock.calls[0]);
  expect(await queuedWorkouts("athlete")).toEqual([]);
  expect(getDraft("workout", "athlete")).toBeNull();
});

it("drains multiple offline saves on reconnect without touching another athlete or a newer draft", async () => {
  online = false;
  for (const row of [draft("a"), draft("b"), draft("c", "other")]) {
    await expect(submitWorkout(row, "token")).rejects.toThrow();
  }
  expect(post).not.toHaveBeenCalled();
  saveDraft(draft("new"));
  post.mockResolvedValueOnce(ack("a")).mockResolvedValueOnce(ack("b"));
  const stop = watchQueue("athlete", async (row) => { await submitWorkout(row, "token", true); });
  try {
    online = true;
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
    await waitFor(async () => expect(await queuedWorkouts("athlete")).toEqual([]));
    expect(post).toHaveBeenCalledTimes(2);
    expect(await queuedWorkouts("other")).toEqual([draft("c", "other")]);
    expect(getDraft("workout", "athlete")?.idempotencyKey).toBe("new");
  } finally { stop(); }
});

it("stops on an account change and keeps uncertain responses until a definitive rejection", async () => {
  const row = draft("one");
  await expect(submitWorkout(row, "stale")).rejects.toThrow();
  expect(post).not.toHaveBeenCalled();
  for (const status of [401, 503, 429, 400]) {
    post.mockRejectedValueOnce({ isAxiosError: true, response: { status, data: { retryable: status === 429 } } });
    await expect(submitWorkout(row, "token", true)).rejects.toBeDefined();
    expect(await queuedWorkouts("athlete")).toHaveLength(status === 400 ? 0 : 1);
  }
  expect(getDraft("workout", "athlete")?.pending).toBeNull();
});

it("parks rejected input until a newer draft is gone, without retrying the rejected request", async () => {
  saveDraft(draft("new"));
  post.mockRejectedValueOnce({ isAxiosError: true, response: { status: 400 } });
  await expect(submitWorkout(draft("old"), "token")).rejects.toBeDefined();
  expect(await queuedWorkouts("athlete")).toEqual([]);
  expect(getDraft("workout", "athlete")?.idempotencyKey).toBe("new");
  clearDraft("workout", "athlete");
  const process = vi.fn();
  const stop = watchQueue("athlete", process);
  try {
    await waitFor(() => expect(getDraft("workout", "athlete")).toMatchObject({
      idempotencyKey: "old", pending: null,
    }));
    expect(process).not.toHaveBeenCalled();
  } finally { stop(); }
});
