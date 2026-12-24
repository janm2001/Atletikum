import {
  legacyDraftSchema,
  workoutDraftSchema,
  type WorkoutDraft,
  type LegacyDraft,
} from "@/types/Workout/workoutDraft";

const DRAFT_KEY_PREFIX = "atletikum_workout_draft_";
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export const getDraftKey = (workoutId: string, userId: string) =>
  `${DRAFT_KEY_PREFIX}${userId}:${workoutId}`;

function remove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage can be unavailable in private browsing.
  }
}

function read(key: string, workoutId: string, userId?: string) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const draft = (userId ? workoutDraftSchema : legacyDraftSchema).parse(JSON.parse(raw));
    if (draft.workoutId !== workoutId ||
        (draft.version === 2 && draft.userId !== userId) ||
        (!(draft.version === 2 && draft.pending) && Date.now() - Date.parse(draft.lastSavedAt) > DRAFT_TTL_MS)) {
      remove(key);
      return null;
    }
    return draft;
  } catch {
    remove(key);
    return null;
  }
}

export function getDraft(workoutId: string, userId: string): WorkoutDraft | null {
  const draft = read(getDraftKey(workoutId, userId), workoutId, userId);
  return draft?.version === 2 ? draft : null;
}

export function getLegacyDraft(workoutId: string): LegacyDraft | null {
  const draft = read(DRAFT_KEY_PREFIX + workoutId, workoutId);
  return draft?.version === 1 ? draft : null;
}

export function saveDraft(draft: WorkoutDraft) {
  try {
    localStorage.setItem(getDraftKey(draft.workoutId, draft.userId), JSON.stringify(draft));
    remove(DRAFT_KEY_PREFIX + draft.workoutId);
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(workoutId: string, userId: string) {
  remove(getDraftKey(workoutId, userId));
}
