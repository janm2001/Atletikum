import { useCallback, useState } from "react";
import { getExerciseId, type Workout } from "@/types/Workout/workout";
import type { CompletedExercisePayload } from "@/types/WorkoutLog/workoutLog";
import type { DraftSetValues, WorkoutDraft } from "@/types/Workout/workoutDraft";
import { getDraft, getLegacyDraft, saveDraft } from "@/utils/workoutDraftStorage";

type DraftSource = "fresh" | "restored" | "repeat";
type Params = { workout: Workout; userId: string };

function newDraft({ workout, userId }: Params, previous: CompletedExercisePayload[] = []): WorkoutDraft {
  const now = new Date().toISOString();
  const byExercise = new Map<string, DraftSetValues[]>();
  for (const { exerciseId, loadKg, resultValue, rpe } of previous) {
    const sets = byExercise.get(exerciseId) ?? [];
    sets.push({ loadKg: loadKg ?? null, resultValue, rpe });
    byExercise.set(exerciseId, sets);
  }

  return {
    version: 2,
    userId,
    workoutId: workout._id,
    exerciseIndex: 0,
    exercises: workout.exercises.map(({ exerciseId, sets }) => {
      const id = getExerciseId(exerciseId);
      return { exerciseId: id, setIndex: 0, sets: byExercise.get(id)?.splice(0, sets) ?? [] };
    }),
    idempotencyKey: crypto.randomUUID(),
    pending: null,
    startedAt: now,
    lastSavedAt: now,
  };
}

function loadDraft({ workout, userId }: Params): WorkoutDraft | null {
  const saved = getDraft(workout._id, userId);
  if (saved) {
    const compatible = saved.exercises.length === workout.exercises.length &&
      saved.exerciseIndex < saved.exercises.length &&
      saved.exercises.every((entry, index) => {
        const exercise = workout.exercises[index];
        return entry.exerciseId === getExerciseId(exercise.exerciseId) &&
          entry.setIndex < exercise.sets && entry.sets.length <= exercise.sets &&
          entry.setIndex <= entry.sets.length;
      });
    return compatible || saved.pending ? saved : null;
  }

  // Version 1 had no cursor. Keep recorded values for review from set one,
  // and replay an interrupted submission exactly as it was sent.
  const legacy = getLegacyDraft(workout._id);
  if (!legacy || !workout.exercises[legacy.exerciseIndex]) return null;
  const draft = newDraft({ workout, userId }, legacy.completedExercises);
  draft.exerciseIndex = legacy.exerciseIndex;
  draft.startedAt = legacy.startedAt;
  draft.idempotencyKey = legacy.idempotencyKey;
  if (legacy.submitting && legacy.completedExercises.length) {
    draft.pending = legacy.completedExercises;
  }
  draft.exercises.forEach((entry, index) => {
    if (index < legacy.exerciseIndex) entry.setIndex = Math.max(0, entry.sets.length - 1);
    if (index === legacy.exerciseIndex) {
      entry.sets = legacy.currentSetValues.slice(0, workout.exercises[index].sets);
    }
  });
  return draft;
}

export const useWorkoutDraft = ({ workout, userId }: Params) => {
  const [draft, setDraft] = useState(() => loadDraft({ workout, userId }));
  const [draftSource, setDraftSource] = useState<DraftSource | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);

  const persist = useCallback((next: WorkoutDraft) => {
    const snapshot = { ...next, lastSavedAt: new Date().toISOString() };
    setStorageFailed(!saveDraft(snapshot));
    setDraft(snapshot);
  }, []);

  const start = useCallback((previous?: CompletedExercisePayload[]) => {
    const next = newDraft({ workout, userId }, previous);
    persist(next);
    setDraftSource(previous ? "repeat" : "fresh");
    return next;
  }, [persist, workout, userId]);

  function resumeDraft() {
    if (!draft) return;
    persist(draft);
    setDraftSource("restored");
  }

  return { draft, draftSource, storageFailed, persist, start, resumeDraft };
};
