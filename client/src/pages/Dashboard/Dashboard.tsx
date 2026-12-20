import { useMemo } from "react";
import { Container, Grid, Skeleton, Stack } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { useUser } from "../../hooks/useUser";
import { useArticles } from "../../hooks/useArticle";
import { useWorkouts } from "../../hooks/useWorkout";
import { useWeeklyRecommendations } from "@/hooks/useRecommendations";
import DashboardQueryError from "@/components/Dashboard/DashboardQueryError";
import DashboardStatsGrid from "@/components/Dashboard/DashboardStatsGrid";
import DashboardQuestsCard from "@/components/Dashboard/DashboardQuestsCard";
import DashboardTrainingRecommendation from "@/components/Dashboard/DashboardTrainingRecommendation";
import DashboardLeaderboardPeek from "@/components/Dashboard/DashboardLeaderboardPeek";
import DashboardRecommendedContent from "@/components/Dashboard/DashboardRecommendedContent";
import { DashboardDailyProgress } from "@/components/Dashboard/DashboardDailyProgress/DashboardDailyProgress";
import { DashboardWeeklyPlan } from "@/components/Dashboard/DashboardWeeklyPlan/DashboardWeeklyPlan";

const Dashboard = () => {
  const navigate = useNavigate();
  const { user } = useUser();
  const level = user?.level ?? 1;
  const recommendations = useWeeklyRecommendations();
  const recommendedWorkout = recommendations.data?.workouts?.[0];
  const recommendedArticles = recommendations.data?.articles;

  // Wait for the first recommendation result before requesting either fallback.
  const needsArticles = recommendations.isFetched && !recommendedArticles?.length;
  const needsWorkout = recommendations.isFetched && !recommendedWorkout;
  const articles = useArticles({ enabled: needsArticles });
  const workouts = useWorkouts("available", { enabled: needsWorkout });
  const workoutPending = !recommendations.isFetched || (needsWorkout && workouts.isPending);

  const suggestedWorkout = useMemo(() => {
    if (recommendedWorkout) return recommendedWorkout;
    if (!needsWorkout || !workouts.data) return null;
    const available = workouts.data
      .filter((w) => w.requiredLevel <= level)
      .sort((a, b) => b.requiredLevel - a.requiredLevel);
    return available[0] ?? workouts.data[0] ?? null;
  }, [recommendedWorkout, needsWorkout, workouts.data, level]);

  const topArticles = needsArticles ? articles.data : recommendedArticles;

  return (
    <Container size="xl" py={{ base: "sm", md: "md" }}>
      <Stack gap="md">
        <DashboardStatsGrid
          level={level}
          totalXp={user?.totalXp ?? 0}
          dailyStreak={user?.dailyStreak ?? 0}
        />

        <Grid gutter="md" align="stretch">
          <Grid.Col span={{ base: 12, md: 6, xl: 4 }}>
            <Stack gap="md">
              <DashboardQuestsCard recommendations={recommendations} />
              <DashboardWeeklyPlan />
            </Stack>
          </Grid.Col>

          <Grid.Col span={{ base: 12, md: 6, xl: 4 }}>
            {workoutPending ? (
              <Skeleton height="100%" mih={300} radius="md" />
            ) : needsWorkout && workouts.isLoadingError ? (
              <DashboardQueryError section="workouts" retry={workouts.refetch} />
            ) : (
              <DashboardTrainingRecommendation
                workout={suggestedWorkout}
                onStart={(id) => navigate(`/zapis-treninga/${id}`)}
              />
            )}
          </Grid.Col>

          <Grid.Col span={{ base: 12, md: 12, xl: 4 }}>
            <Stack gap="md">
              <DashboardDailyProgress />
              <DashboardLeaderboardPeek />
              {needsArticles && articles.isLoadingError ? (
                <DashboardQueryError section="articles" retry={articles.refetch} />
              ) : (
                <DashboardRecommendedContent
                  articles={topArticles}
                  onNavigate={(id) => navigate(`/edukacija/${id}`)}
                />
              )}
            </Stack>
          </Grid.Col>
        </Grid>
      </Stack>
    </Container>
  );
};

export default Dashboard;
