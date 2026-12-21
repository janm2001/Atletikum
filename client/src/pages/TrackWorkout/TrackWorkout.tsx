import { useMemo } from "react";
import { Button, Stack, Text, ThemeIcon } from "@mantine/core";
import { IconAlertCircle } from "@tabler/icons-react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import TrackWorkoutPageContent from "@/components/TrackWorkout/TrackWorkoutPageContent";
import SpinnerComponent from "@/components/SpinnerComponent/SpinnerComponent";
import { useExercises } from "@/hooks/useExercise";
import { useWorkouts } from "@/hooks/useWorkout";
import { useDailyProgress } from "@/hooks/useDailyProgress";
import { useUser } from "@/hooks/useUser";
import { getDraft, getLegacyDraft } from "@/utils/workoutDraftStorage";

const TrackWorkout = () => {
  const { t } = useTranslation();
  const { id } = useParams();
  const { user } = useUser();
  const navigate = useNavigate();
  const { data: workouts, isLoading: workoutsLoading } = useWorkouts();
  const { data: exercises, isLoading: exercisesLoading } = useExercises();
  const { data: dailyProgress, isLoading: dailyProgressLoading } = useDailyProgress();

  const workoutFromList = useMemo(
    () => (workouts ?? []).find((item) => item._id === id),
    [workouts, id],
  );

  const exerciseById = useMemo(
    () =>
      new Map((exercises ?? []).map((exercise) => [exercise._id, exercise])),
    [exercises],
  );

  if (!user || workoutsLoading || exercisesLoading || dailyProgressLoading) {
    return <SpinnerComponent size="md" fullHeight={false} />;
  }

  if (!workoutFromList) {
    return (
      <Stack align="center" py="xl" gap="md">
        <Text c="dimmed">{t('training.track.notFound')}</Text>
        <Button variant="light" onClick={() => navigate("/zapis-treninga")}>
          {t('common.back')}
        </Button>
      </Stack>
    );
  }

  // The server checks an existing save key before the daily limit. Its
  // original request may have used the last slot before the response was lost.
  if (dailyProgress && !dailyProgress.canTrain &&
      !getDraft(workoutFromList._id, user._id)?.pending &&
      !getLegacyDraft(workoutFromList._id)?.submitting) {
    return (
      <Stack align="center" py="xl" gap="md">
        <ThemeIcon color="orange" variant="light" size="xl" radius="xl">
          <IconAlertCircle />
        </ThemeIcon>
        <Text fw={600}>{t('training.track.dailyLimitTitle')}</Text>
        <Text c="dimmed" ta="center" size="sm">
          {t('training.track.dailyLimitBody', { limit: dailyProgress.limit })}
        </Text>
        <Button variant="light" onClick={() => navigate('/pregled')}>
          {t('common.back')}
        </Button>
      </Stack>
    );
  }

  return (
    <TrackWorkoutPageContent
      key={`${user._id}:${workoutFromList._id}`}
      userId={user._id}
      workout={workoutFromList}
      exerciseById={exerciseById}
    />
  );
};

export default TrackWorkout;
