import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { isAxiosError } from "axios";
import { useTranslation } from "react-i18next";
import {
  buildCompletedExerciseSets,
  getMetricFromPrescription,
  getPrescribedSets,
} from "@/hooks/useExerciseProgression";
import { useWorkoutCompletion } from "@/hooks/useWorkoutCompletion";
import { useWorkoutDraft } from "@/hooks/useWorkoutDraft";
import { workoutLogSchema } from "@/schema/workoutLog.schema";
import { rejectedWorkout, watchQueue } from "@/utils/workoutQueue";
import { getDraft, saveDraft } from "@/utils/workoutDraftStorage";
import type { TrackWorkoutFormValues } from "@/types/Workout/trackWorkout";
import type { WorkoutDraft, DraftSetValues } from "@/types/Workout/workoutDraft";
import type { Workout } from "@/types/Workout/workout";
import type { CompletedExercisePayload } from "@/types/WorkoutLog/workoutLog";

function formValues(workout: Workout, draft: WorkoutDraft | null) {
  const index = draft?.exerciseIndex ?? 0;
  const exercise = workout.exercises[index];
  const saved = draft?.exercises[index]?.sets;
  const defaults = exercise ? getPrescribedSets(exercise) : [];
  return { sets: defaults.map((value, i) => saved?.[i] ?? value) };
}

function withActiveSet(draft: WorkoutDraft, values: DraftSetValues[]) {
  const exercises = [...draft.exercises];
  const entry = exercises[draft.exerciseIndex];
  const sets = [...entry.sets];
  sets[entry.setIndex] = { ...values[entry.setIndex] };
  exercises[draft.exerciseIndex] = { ...entry, sets };
  return { ...draft, exercises };
}

export const useTrackWorkoutFlow = ({ workout, userId }: { workout: Workout; userId: string }) => {
  const { t } = useTranslation();
  const { draft, draftSource, start, persist, resumeDraft, storageFailed } =
    useWorkoutDraft({ workout, userId });
  const { completeWorkout, isSubmitting } = useWorkoutCompletion({ workout });
  const saving = useRef(false);
  const stopAutosave = useRef<(() => void) | null>(null);
  const [selectedExerciseId, setSelectedExerciseId] = useState<string | null>(null);
  const [setSaveTrigger, setSetSaveTrigger] = useState(0);

  const currentIndex = draft?.exerciseIndex ?? 0;
  const currentExercise = workout.exercises[currentIndex];
  const completedSetCount = draft?.exercises[currentIndex]?.setIndex ?? 0;
  const totalExercises = workout.exercises.length;
  const isLastExercise = currentIndex === totalExercises - 1;
  const { control, handleSubmit, reset, getValues, subscribe, formState: { errors } } =
    useForm<TrackWorkoutFormValues>({ defaultValues: formValues(workout, draft) });
  const { fields: setFields } = useFieldArray({ control, name: "sets" });

  // Save edits synchronously, including changes made just before a reload.
  // Programmatic resets must never overwrite a restored or pending draft.
  useEffect(() => {
    if (!draft || !draftSource || draft.pending) return;
    const unsubscribe = subscribe({
      formState: { values: true },
      callback: ({ values, type }) => {
        if (type !== "change" || saving.current) return;
        saveDraft({ ...withActiveSet(draft, values.sets), lastSavedAt: new Date().toISOString() });
      },
    });
    stopAutosave.current = unsubscribe;
    return unsubscribe;
  }, [draft, draftSource, subscribe]);

  const startWorkout = useCallback((previous?: CompletedExercisePayload[]) => {
    reset(formValues(workout, start(previous)));
  }, [reset, start, workout]);

  function move(next: WorkoutDraft) {
    // Form resets can notify the old subscription before React runs cleanup.
    stopAutosave.current?.();
    persist(next);
    reset(formValues(workout, next));
  }

  function goToPreviousExercise() {
    if (!draft || !currentIndex || saving.current) return;
    move({ ...withActiveSet(draft, getValues("sets")), exerciseIndex: currentIndex - 1 });
  }

  function editSetAtIndex(index: number) {
    if (!draft || saving.current) return;
    const next = withActiveSet(draft, getValues("sets"));
    next.exercises[currentIndex].setIndex = index;
    move(next);
  }

  async function submitFinal(next: WorkoutDraft) {
    if (saving.current || !next.pending) return;
    const current = getDraft(workout._id, userId);
    if (current && current.idempotencyKey !== next.idempotencyKey) {
      throw new Error(t("workout.errors.conflict"));
    }
    saving.current = true;
    stopAutosave.current?.();
    persist(next);
    try {
      await completeWorkout(next);
    } catch (error) {
      const response = isAxiosError<{ retryable?: boolean }>(error) ? error.response : undefined;
      const status = response?.status;
      // Only a definitive rejection lets us edit the request. A lost response
      // may mean the server already committed this key and its original values.
      if (rejectedWorkout(error)) {
        const latest = getDraft(workout._id, userId);
        if (!latest || latest.idempotencyKey === next.idempotencyKey) {
          persist({ ...next, pending: null });
        }
        if (status === 409) throw new Error(t("workout.errors.conflict"));
        if (status === 400) throw new Error(t("workout.errors.validationFailed"));
        throw error;
      }
      throw new Error(t(status ? "workout.errors.serverError" : "workout.errors.networkError"));
    } finally {
      saving.current = false;
    }
  }

  const retryPending = useEffectEvent(async (queued: WorkoutDraft) => {
    if (draft?.pending && draft.idempotencyKey === queued.idempotencyKey) {
      await submitFinal(draft);
    }
  });

  // Subscribe once per workout, not after every failed send.
  useEffect(() => watchQueue(userId, retryPending), [userId, workout._id]);

  const onSubmitCurrentExercise = handleSubmit(async ({ sets }) => {
    if (!draft || draft.pending || !currentExercise || saving.current) return;
    const next = withActiveSet(draft, sets);
    const entry = next.exercises[currentIndex];
    if (entry.setIndex + 1 < sets.length) {
      entry.setIndex++;
      // Carry over only into a new set, never over a previous result or repeat.
      entry.sets[entry.setIndex] ??= { ...sets[entry.setIndex - 1] };
    } else if (!isLastExercise) {
      next.exerciseIndex++;
    } else {
      next.pending = next.exercises.flatMap(({ sets }, index) => {
        const exercise = workout.exercises[index];
        return buildCompletedExerciseSets({
          currentExercise: exercise,
          currentMetric: getMetricFromPrescription(exercise.reps),
          values: { sets },
        });
      });
      if (!workoutLogSchema.safeParse({ workoutId: workout._id, completedExercises: next.pending }).success) {
        throw new Error(t("workout.errors.validationFailed"));
      }
      await submitFinal(next);
      return;
    }
    move(next);
    setSetSaveTrigger((previous) => previous + 1);
  });

  return {
    completedSetCount, control, currentExercise, currentIndex, draftSource, errors,
    currentMetric: getMetricFromPrescription(currentExercise?.reps ?? ""),
    hasDraft: !!draft,
    hasPendingSave: !!draft?.pending,
    isLastExercise, isSubmitting, onSubmitCurrentExercise,
    onRetry: () => draft && submitFinal(draft),
    onEditSetAtIndex: editSetAtIndex,
    onGoToPreviousExercise: goToPreviousExercise,
    progressValue: totalExercises ? (currentIndex / totalExercises) * 100 : 0,
    resumeDraft, selectedExerciseId, setFields, setSaveTrigger, setSelectedExerciseId,
    startWorkout, storageFailed, totalExercises,
  };
};
