import { track } from "@/telemetry/analytics";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    type PaginatedWorkoutLogs,
    getLatestWorkoutLog,
    getWorkoutLogs,
} from "@/api/workoutLogs";
import { useUser } from "./useUser";
import type { WorkoutDraft } from "@/types/Workout/workoutDraft";
import { submitWorkout } from "@/utils/workoutQueue";
import { STORAGE_KEYS } from "@/constants/storageKeys";
import { keys } from "@/lib/query-keys";
import { invalidateQueryKeys } from "@/lib/query-invalidation";
import type {
    WorkoutLog,
    WorkoutLogPayload,
    CreateWorkoutLogResult,
} from "@/types/WorkoutLog/workoutLog";

export type { WorkoutLog, WorkoutLogPayload, CreateWorkoutLogResult };

export function useWorkoutLogs() {
    return useInfiniteQuery<PaginatedWorkoutLogs, Error>({
        queryKey: keys.workoutLogs.list(),
        queryFn: ({ pageParam }) => getWorkoutLogs({ page: pageParam as number }),
        initialPageParam: 1,
        getNextPageParam: (lastPage) =>
            lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
    });
}

export function useLatestWorkoutLog(workoutId: string, enabled = true) {
    return useQuery<WorkoutLog | null, Error>({
        queryKey: keys.workoutLogs.latest(workoutId),
        queryFn: () => getLatestWorkoutLog(workoutId),
        enabled: Boolean(workoutId) && enabled,
        staleTime: 5 * 60 * 1000,
    });
}

export function useCreateWorkoutLog() {
    const queryClient = useQueryClient();

    const { user, token, updateUser } = useUser();
    return useMutation<CreateWorkoutLogResult, Error, { draft: WorkoutDraft; background?: boolean }>({
        networkMode: "always",
        retry: false,
        mutationFn: async ({ draft, background }) => {
            if (draft.userId !== user?._id) throw new Error("Workout owner changed");
            return submitWorkout(draft, token, background);
        },
        onError: () => track("workout_save_failed"),
        onSuccess: async ({ workoutLog, newAchievements, user: updated }) => {
            if (token && token !== localStorage.getItem(STORAGE_KEYS.TOKEN)) return;
            if (updated && updated._id === user?._id) updateUser(updated);
            track("workout_completed");
            if (newAchievements?.length) track("achievement_unlocked");
            await invalidateQueryKeys(queryClient, [
                { queryKey: keys.workoutLogs.list() },
                { queryKey: keys.challenges.weekly() },
                { queryKey: keys.workoutLogs.latest(workoutLog.workoutId) },
                { queryKey: keys.dailyProgress.current() },
                { queryKey: keys.weeklyPlan.current() },
                { queryKey: keys.recommendations.weekly() },
                { queryKey: keys.leaderboard.all },
                { queryKey: keys.gamification.status() },
            ]);
        },
    });
}
