import { z } from "zod";
import { completedExerciseSchema } from "@/schema/workoutLog.schema";

const setValues = z.object({
  loadKg: z.number().nullable(),
  resultValue: z.number(),
  rpe: z.number(),
});

const draftBase = z.object({
  workoutId: z.string().min(1),
  exerciseIndex: z.number().int().nonnegative(),
  idempotencyKey: z.string().min(1),
  startedAt: z.iso.datetime(),
  lastSavedAt: z.iso.datetime(),
});

export const legacyDraftSchema = draftBase.extend({
  version: z.literal(1),
  completedExercises: z.array(completedExerciseSchema),
  currentSetValues: z.array(setValues),
  submitting: z.boolean(),
});

export const workoutDraftSchema = draftBase.extend({
  version: z.literal(2),
  userId: z.string().min(1),
  exercises: z.array(z.object({
    exerciseId: z.string(),
    setIndex: z.number().int().nonnegative(),
    sets: z.array(setValues),
  })),
  // A retry must send the original values even if the prescription changes.
  pending: z.array(completedExerciseSchema).min(1).nullable(),
});

export type WorkoutDraft = z.infer<typeof workoutDraftSchema>;
export type LegacyDraft = z.infer<typeof legacyDraftSchema>;
export type DraftSetValues = z.infer<typeof setValues>;
