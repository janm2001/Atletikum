import type {
  TrackWorkoutFormValues,
  TrackWorkoutMetric,
} from "@/types/Workout/trackWorkout";
import {
  getExerciseId,
  type Workout,
} from "@/types/Workout/workout";
import type { CompletedExercisePayload } from "@/types/WorkoutLog/workoutLog";

const getExerciseSetCount = (exercise: Workout["exercises"][number] | undefined) =>
  Math.max(1, Number(exercise?.sets ?? 1));

const getCurrentPrescribedLoadKg = (
  exercise: Workout["exercises"][number] | undefined,
) =>
  exercise?.progression?.prescribedLoadKg ??
  exercise?.progression?.initialWeightKg ??
  null;

export const createDefaultSets = (
  setCount: number,
  prescribedLoadKg: number | null | undefined,
  carryOver?: { loadKg: number | null; resultValue: number; rpe: number },
  defaultResultValue?: number | null,
): TrackWorkoutFormValues["sets"] =>
  Array.from({ length: Math.max(1, setCount) }, () => ({
    loadKg: carryOver?.loadKg ?? prescribedLoadKg ?? null,
    resultValue: carryOver?.resultValue ?? defaultResultValue ?? 0,
    rpe: carryOver?.rpe ?? 6,
  }));

export const getMetricFromPrescription = (
  prescription: string,
): TrackWorkoutMetric => {
  const normalized = prescription.trim().toLowerCase();
  const withoutSetPrefix = normalized.replace(/^\d+\s*[x×]\s*/, "");

  if (/^(?:\d+(?:[.,]\d+)?)\s*(m|meter|metara|metar)$/.test(withoutSetPrefix)) {
    return {
      metricType: "distance",
      unitLabel: "m",
      label: "Udaljenost (m)",
    };
  }

  if (
    /^(?:\d+(?:[.,]\d+)?)\s*(s|sec|sek|sekundi|min|minute)$/.test(
      withoutSetPrefix,
    )
  ) {
    return {
      metricType: "time",
      unitLabel: withoutSetPrefix.includes("min") ? "min" : "s",
      label: withoutSetPrefix.includes("min")
        ? "Trajanje (min)"
        : "Trajanje (s)",
    };
  }

  return {
    metricType: "reps",
    unitLabel: "reps",
    label: "Ponavljanja",
  };
};

export const getDefaultResultFromPrescription = (
  prescription: string,
  metric: TrackWorkoutMetric,
): number | null => {
  const normalized = prescription.trim().toLowerCase();
  const withoutSetPrefix = normalized.replace(/^\d+\s*[x×]\s*/, "");
  const compact = withoutSetPrefix.replace(/\s+/g, "");

  if (metric.metricType === "reps") {
    const repsMatch = compact.match(/^(\d+)/);
    if (repsMatch) {
      return Number(repsMatch[1]);
    }
    return null;
  }

  if (metric.metricType === "distance" || metric.metricType === "time") {
    const valueMatch = withoutSetPrefix.match(/^(\d+(?:[.,]\d+)?)/);
    if (valueMatch) {
      return Number(valueMatch[1].replace(",", "."));
    }
  }

  return null;
};

type BuildCompletedExerciseSetsParams = {
  currentExercise: Workout["exercises"][number];
  currentMetric: TrackWorkoutMetric;
  values: TrackWorkoutFormValues;
};

export const buildCompletedExerciseSets = ({
  currentExercise,
  currentMetric,
  values,
}: BuildCompletedExerciseSetsParams): CompletedExercisePayload[] =>
  values.sets.map((setItem) => ({
    exerciseId: getExerciseId(currentExercise.exerciseId),
    metricType: currentMetric.metricType,
    unitLabel: currentMetric.unitLabel,
    resultValue: Number(setItem.resultValue ?? 0),
    loadKg:
      setItem.loadKg === null || setItem.loadKg === undefined
        ? null
        : Number(setItem.loadKg),
    rpe: Number(setItem.rpe ?? 0),
  }));

export const getPrescribedSets = (exercise: Workout["exercises"][number]) =>
  createDefaultSets(
    getExerciseSetCount(exercise),
    getCurrentPrescribedLoadKg(exercise),
    undefined,
    getDefaultResultFromPrescription(exercise.reps, getMetricFromPrescription(exercise.reps)),
  );
