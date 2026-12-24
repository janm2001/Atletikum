import { openDB, type DBSchema } from "idb";
import { isAxiosError } from "axios";
import { createWorkoutLog } from "@/api/workoutLogs";
import { STORAGE_KEYS } from "@/constants/storageKeys";
import { workoutDraftSchema, type WorkoutDraft } from "@/types/Workout/workoutDraft";
import type { CreateWorkoutLogResult } from "@/types/WorkoutLog/workoutLog";
import { clearDraft, getDraft, saveDraft } from "./workoutDraftStorage";

interface QueueDatabase extends DBSchema {
  submissions: {
    key: [string, string];
    value: WorkoutDraft;
    indexes: { athlete: string };
  };
}

async function database() {
  return openDB<QueueDatabase>("atletikum-workouts", 1, {
    upgrade(db) {
      const store = db.createObjectStore("submissions", { keyPath: ["userId", "idempotencyKey"] });
      store.createIndex("athlete", "userId");
    },
  });
}

async function storedWorkouts(userId: string): Promise<WorkoutDraft[]> {
  const db = await database();
  try {
    const rows = await db.getAllFromIndex("submissions", "athlete", userId);
    return rows.flatMap((row) => {
      const parsed = workoutDraftSchema.safeParse(row);
      return parsed.success && parsed.data.userId === userId ? [parsed.data] : [];
    }).sort((a, b) => a.lastSavedAt.localeCompare(b.lastSavedAt));
  } finally {
    db.close();
  }
}

export async function queuedWorkouts(userId: string) {
  return (await storedWorkouts(userId)).filter((draft) => draft.pending);
}

async function storeSubmission(draft: WorkoutDraft, remove = false) {
  const db = await database();
  try {
    if (remove) await db.delete("submissions", [draft.userId, draft.idempotencyKey]);
    else await db.put("submissions", draft);
  } finally {
    db.close();
  }
}

async function restoreForReview(draft: WorkoutDraft) {
  const current = getDraft(draft.workoutId, draft.userId);
  if (current && current.idempotencyKey !== draft.idempotencyKey) return false;
  if ((!current || current.pending) &&
      !saveDraft({ ...draft, pending: null, lastSavedAt: new Date().toISOString() })) return false;
  await storeSubmission(draft, true).catch(() => undefined);
  return true;
}

export function rejectedWorkout(error: unknown) {
  if (!isAxiosError<{ retryable?: boolean; code?: string }>(error)) return false;
  const response = error.response;
  return !!response && response.status >= 400 && response.status < 500 &&
    response.data?.code !== "WORKOUT_OWNER_MISMATCH" && ![401, 408].includes(response.status) && !response.data?.retryable;
}

function ownsDraft(draft: WorkoutDraft) {
  return getDraft(draft.workoutId, draft.userId)?.idempotencyKey === draft.idempotencyKey;
}

async function send(draft: WorkoutDraft, token: string | null, background: boolean) {
  const { userId, workoutId, pending, idempotencyKey } = draft;
  if (!pending) throw new Error("Missing completed sets");
  // Await the durable write before dispatch. The synchronous draft remains
  // available for manual recovery if IndexedDB is disabled or full.
  if (!background) await storeSubmission(draft).catch(() => undefined);
  if (!navigator.onLine || (token && localStorage.getItem(STORAGE_KEYS.TOKEN) !== token)) {
    throw new Error("Waiting for a connection and the original session");
  }
  try {
    const result = await createWorkoutLog({
      payload: { workoutId, completedExercises: pending }, idempotencyKey, userId,
    });
    if (ownsDraft(draft)) clearDraft(workoutId, userId);
    await storeSubmission(draft, true).catch(() => undefined);
    return result;
  } catch (error) {
    if (rejectedWorkout(error)) {
      // Park rejected input until the newer session releases the draft slot.
      if (!(await restoreForReview(draft))) {
        await storeSubmission({ ...draft, pending: null }).catch(() => undefined);
      }
    }
    throw error;
  }
}

const active = new Map<string, Promise<CreateWorkoutLogResult>>();

export function submitWorkout(draft: WorkoutDraft, token: string | null, background = false) {
  const key = JSON.stringify([draft.userId, draft.idempotencyKey]);
  const existing = active.get(key);
  if (existing && background) return existing;
  const promise = send(draft, token, background).finally(() => {
    if (active.get(key) === promise) active.delete(key);
  });
  active.set(key, promise);
  return promise;
}

// Both the active workout and the signed-in app use these recovery triggers.
export function watchQueue(userId: string, process: (draft: WorkoutDraft) => Promise<void>) {
  let stopped = false;
  let draining = false;
  async function drain() {
    if (stopped || draining || !navigator.onLine) return;
    draining = true;
    try {
      for (const draft of await storedWorkouts(userId).catch(() => [])) {
        if (stopped || !navigator.onLine) break;
        try {
          if (draft.pending) await process(draft);
          else await restoreForReview(draft);
        } catch (error) {
          if (!rejectedWorkout(error)) break;
        }
      }
    } finally {
      draining = false;
    }
  }
  void drain();
  window.addEventListener("online", drain);
  const timer = window.setInterval(drain, 60_000);
  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener("online", drain);
  };
}
