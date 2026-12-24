import { useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useCreateWorkoutLog } from "@/hooks/useWorkoutLogs";
import type { WorkoutDraft } from "@/types/Workout/workoutDraft";
import { useUser } from "@/hooks/useUser";
import { STORAGE_KEYS } from "@/constants/storageKeys";
import type { CelebrationState } from "@/types/Celebration/celebration";
import {
  getExerciseId,
  getExerciseName,
  type Workout,
} from "@/types/Workout/workout";
import type {
  CreateWorkoutLogResult,
} from "@/types/WorkoutLog/workoutLog";
import { persistCelebrationState } from "@/utils/flowSessionStorage";

type UseWorkoutCompletionParams = {
  workout: Workout;
};

export const buildWorkoutCelebrationState = (
  workout: Workout,
  result: CreateWorkoutLogResult,
): CelebrationState => ({
  type: "workout",
  xpGained: result.totalXpGained,
  title: workout.title,
  newAchievements: result.newAchievements,
  level: result.user?.level,
  totalXp: result.user?.totalXp,
  brainXp: result.user?.brainXp,
  bodyXp: result.user?.bodyXp,
  personalBests:
    result.personalBests?.map((exercise) => {
      const workoutExercise = workout.exercises.find(
        (candidate) => getExerciseId(candidate.exerciseId) === exercise.exerciseId,
      );

      return {
        ...exercise,
        exerciseName: getExerciseName(workoutExercise?.exerciseId ?? null),
      };
    }) ?? [],
});

export const useWorkoutCompletion = ({
  workout,
}: UseWorkoutCompletionParams) => {
  const navigate = useNavigate();
  const { token } = useUser();
  const createWorkoutLogMutation = useCreateWorkoutLog();

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const completeWorkout = useCallback(
    async (draft: WorkoutDraft) => {
      const result = await createWorkoutLogMutation.mutateAsync({ draft });
      if (!mounted.current || (token && localStorage.getItem(STORAGE_KEYS.TOKEN) !== token)) return;

      const celebrationState = buildWorkoutCelebrationState(workout, result);
      persistCelebrationState(celebrationState);
      navigate("/slavlje", { replace: true, state: celebrationState });
    },
    [createWorkoutLogMutation, navigate, token, workout],
  );

  return { completeWorkout, isSubmitting: createWorkoutLogMutation.isPending };
};
