import { track } from "@/telemetry/analytics";
import { useEffect, useRef } from "react";
import { Alert, Stack } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import ActionToast from "@/components/Common/ActionToast";
import SpinnerComponent from "@/components/SpinnerComponent/SpinnerComponent";
import useActionFeedback from "@/hooks/useActionFeedback";
import { sendAbandonedEvent } from "@/hooks/useTrackEvent";
import { useLatestWorkoutLog } from "@/hooks/useWorkoutLogs";
import type { Exercise } from "@/types/Exercise/exercise";
import { getExerciseId, type Workout } from "@/types/Workout/workout";
import { useTrackWorkoutFlow } from "@/hooks/useTrackWorkoutFlow";
import DraftPrompt from "./DraftPrompt";
import TrackWorkoutExerciseDetailsModal from "./TrackWorkoutExerciseDetailsModal";
import TrackWorkoutExerciseRail from "./TrackWorkoutExerciseRail";
import TrackWorkoutOverview from "./TrackWorkoutOverview";
import TrackWorkoutWorkoutCard from "./TrackWorkoutWorkoutCard";
import RestTimerComponent from "./RestTimer";

type TrackWorkoutPageContentProps = {
  userId: string;
  workout: Workout;
  exerciseById: Map<string, Exercise>;
};

const TrackWorkoutPageContent = ({
  userId,
  workout,
  exerciseById,
}: TrackWorkoutPageContentProps) => {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const prefillParam = searchParams.get("prefill");
  const { actionError, clearActionError, handleActionError } =
    useActionFeedback();
  const {
    setSaveTrigger,
    completedSetCount,
    control,
    currentExercise,
    currentIndex,
    currentMetric,
    draftSource,
    errors,
    hasDraft,
    isLastExercise,
    isSubmitting,
    hasPendingSave,
    storageFailed,
    onRetry,
    onSubmitCurrentExercise,
    progressValue,
    resumeDraft,
    selectedExerciseId,
    setFields,
    setSelectedExerciseId,
    startWorkout,
    totalExercises,
    onEditSetAtIndex,
    onGoToPreviousExercise,
  } = useTrackWorkoutFlow({ workout, userId });

  const {
    data: latestLog,
    isLoading: isLatestLogLoading,
  } = useLatestWorkoutLog(workout._id, prefillParam === "last" && !draftSource);

  const hasRepeatOption =
    latestLog != null &&
    (() => {
      const workoutExerciseIds = workout.exercises
        .map((exercise) => getExerciseId(exercise.exerciseId))
        .sort();
      const logExerciseIds = [
        ...new Set(latestLog.completedExercises.map((exercise) => exercise.exerciseId)),
      ].sort();

      return (
        workoutExerciseIds.length === logExerciseIds.length &&
        workoutExerciseIds.every((id, index) => id === logExerciseIds[index])
      );
    })();

  function handleRepeatLast() {
    if (!latestLog) return;
    startWorkout(latestLog.completedExercises);
    setSearchParams({}, { replace: true });
  }

  useEffect(() => {
    if (hasDraft || draftSource || isLatestLogLoading) return;
    const repeat = prefillParam === "last" && hasRepeatOption;
    startWorkout(repeat ? latestLog?.completedExercises : undefined);
    if (prefillParam) setSearchParams({}, { replace: true });
  }, [hasDraft, draftSource, isLatestLogLoading, prefillParam, hasRepeatOption, latestLog, startWorkout, setSearchParams]);

  const trackedStart = useRef(false);
  useEffect(() => {
    if (!draftSource || trackedStart.current) return;
    trackedStart.current = true;
    track(draftSource === "restored" ? "workout_resumed" : "workout_started");
  }, [draftSource]);

  // beforeunload: fire abandoned analytics event
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (draftSource) {
        sendAbandonedEvent({
          workoutId: workout._id,
          exerciseIndex: currentIndex,
        });
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [draftSource, workout._id, currentIndex]);

  async function runAction(action: () => Promise<void> | null) {
    clearActionError();
    try {
      await action();
    } catch (error) {
      handleActionError(error, t("common.saveError"));
    }
  }

  const feedback = (
    <>
      {storageFailed && <Alert color="orange">{t("training.draft.storageFailed")}</Alert>}
      <ActionToast message={actionError} onClose={clearActionError} />
    </>
  );

  if (hasPendingSave || (hasDraft && !draftSource)) {
    return (
      <Stack w="100%" maw={700} mx="auto" px="sm" py="md">
        {feedback}
        <DraftPrompt
          interrupted={hasPendingSave}
          isSubmitting={isSubmitting}
          hasRepeatOption={hasRepeatOption}
          onResume={resumeDraft}
          onStartFresh={() => startWorkout()}
          onRepeatLast={handleRepeatLast}
          onRetry={() => runAction(onRetry)}
        />
      </Stack>
    );
  }

  if (draftSource === null) {
    return <SpinnerComponent size="md" fullHeight={false} />;
  }

  const selectedExerciseDetail = selectedExerciseId
    ? exerciseById.get(selectedExerciseId)
    : undefined;

  if (!currentExercise) {
    return null;
  }

  return (
    <Stack w="100%" maw={700} mx="auto" px="sm" py="md" gap="sm">
      {feedback}

      <TrackWorkoutOverview
        workout={workout}
        completedExerciseCount={currentIndex}
        progressValue={progressValue}
        totalExercises={totalExercises}
      />

      <TrackWorkoutExerciseRail
        workout={workout}
        currentIndex={currentIndex}
        completedExerciseCount={currentIndex}
        exerciseById={exerciseById}
        onExerciseSelect={(exerciseId) => {
          track("exercise_viewed");
          setSelectedExerciseId(exerciseId);
        }}
      />

      <TrackWorkoutWorkoutCard
        control={control}
        currentExercise={currentExercise}
        currentIndex={currentIndex}
        currentMetric={currentMetric}
        errors={errors}
        exerciseById={exerciseById}
        isSubmitting={isSubmitting}
        onSubmit={(event) => runAction(() => onSubmitCurrentExercise(event))}
        onEditSet={onEditSetAtIndex}
        onPreviousExercise={onGoToPreviousExercise}
        canGoPreviousExercise={currentIndex > 0}
        completedSetCount={completedSetCount}
        restTimer={
          <RestTimerComponent
            exerciseRestSeconds={currentExercise?.restSeconds}
            visible={!!currentExercise && !isLastExercise}
            triggerCount={setSaveTrigger}
          />
        }
        setFields={setFields}
        totalExercises={totalExercises}
      />

      <TrackWorkoutExerciseDetailsModal
        exercise={selectedExerciseDetail}
        opened={!!selectedExerciseId}
        onClose={() => setSelectedExerciseId(null)}
      />
    </Stack>
  );
};

export default TrackWorkoutPageContent;
