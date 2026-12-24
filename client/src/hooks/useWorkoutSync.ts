import { useEffect, useEffectEvent } from "react";
import { notifications } from "@mantine/notifications";
import { useTranslation } from "react-i18next";
import { useMatch } from "react-router-dom";
import { useUser } from "./useUser";
import { useCreateWorkoutLog } from "./useWorkoutLogs";
import { getDraft } from "@/utils/workoutDraftStorage";
import { rejectedWorkout, watchQueue } from "@/utils/workoutQueue";
import type { WorkoutDraft } from "@/types/Workout/workoutDraft";

export function useWorkoutSync() {
  const { user, token } = useUser();
  const userId = user?._id;
  const { t } = useTranslation();
  const activeWorkout = useMatch("/zapis-treninga/:id")?.params.id;
  const { mutateAsync } = useCreateWorkoutLog();

  const sync = useEffectEvent(async (draft: WorkoutDraft) => {
    if (userId !== draft.userId) return;
    // The open workout controls its own retry screen and celebration.
    const current = getDraft(draft.workoutId, userId);
    if (activeWorkout === draft.workoutId && current?.pending &&
        current.idempotencyKey === draft.idempotencyKey) return;
    try {
      await mutateAsync({ draft, background: true });
      notifications.show({ color: "teal", message: t("training.draft.synced") });
    } catch (error) {
      if (rejectedWorkout(error)) {
        notifications.show({ color: "orange", message: t("training.draft.review") });
      }
      throw error;
    }
  });

  useEffect(() => {
    if (userId && token) return watchQueue(userId, sync);
  }, [userId, token, activeWorkout]);
}
