import { getDraft } from './../utils/workoutDraftStorage';
import { useWorkoutDraft } from './../hooks/useWorkoutDraft';
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { Workout } from "../types/Workout/workout";

const createTestWorkout = (): Workout => ({
  _id: "w1",
  title: "Test Workout",
  description: "Test",
  requiredLevel: 1,
  exercises: [
    {
      exerciseId: "e1",
      sets: 3,
      reps: "8",
      rpe: "7",
      baseXp: 10,
    },
    {
      exerciseId: "e2",
      sets: 3,
      reps: "10",
      rpe: "6",
      baseXp: 10,
    },
  ],
});

describe("useWorkoutDraft", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts with no draft source when no saved draft exists", () => {
    const { result } = renderHook(() =>
      useWorkoutDraft({ workout: createTestWorkout(), userId: "u" }),
    );
    expect(result.current.draft).toBeNull();
    expect(result.current.draftSource).toBeNull();
  });

  it("start creates a draft and persists it", () => {
    const { result } = renderHook(() =>
      useWorkoutDraft({ workout: createTestWorkout(), userId: "u" }),
    );

    act(() => { result.current.start(); });

    expect(result.current.draftSource).toBe("fresh");
    expect(getDraft("w1", "u")).not.toBeNull();
  });

  it("replacing a saved session generates a new retry key and removes the old entries", () => {
    const { result } = renderHook(() =>
      useWorkoutDraft({ workout: createTestWorkout(), userId: "u" }),
    );
    act(() => { result.current.start([{ exerciseId: "e1", resultValue: 7, rpe: 8 }]); });
    const first = getDraft("w1", "u");
    expect(first?.exercises[0].sets).toHaveLength(1);
    act(() => { result.current.start(); });
    const second = getDraft("w1", "u");
    expect(second?.idempotencyKey).not.toEqual(first?.idempotencyKey);
    expect(second?.exercises[0].sets).toEqual([]);
  });
});
