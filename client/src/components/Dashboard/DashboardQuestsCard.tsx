import {
  Badge,
  Card,
  Group,
  Progress,
  Skeleton,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { IconTarget } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { useWeeklyRecommendations } from "@/hooks/useRecommendations";
import { useWeeklyChallenges } from "@/hooks/useChallenges";
import DashboardQueryError from "./DashboardQueryError";
import { ChallengeRow } from "./DashboardChallengeRow";
import classes from "./DashboardQuestsCard.module.css";

interface DashboardQuestsCardProps {
  recommendations: ReturnType<typeof useWeeklyRecommendations>;
}

const DashboardQuestsCard = ({ recommendations }: DashboardQuestsCardProps) => {
  const { t } = useTranslation();
  const challenges = useWeeklyChallenges();
  const insight = recommendations.data?.insight;
  const weeklyChallenges = challenges.data;

  const completed = Math.max(0, insight?.completedThisWeek ?? 0);
  const weeklyTarget = Math.max(0, insight?.weeklyTarget ?? 0);
  const targetForProgress = weeklyTarget > 0 ? weeklyTarget : 1;
  const goalProgress = Math.min(
    100,
    Math.round((completed / targetForProgress) * 100),
  );

  return (
    <Card withBorder radius="md" shadow="sm" p="md">
      <Title
        order={5}
        tt="uppercase"
        fw={700}
        mb="sm"
        size="xs"
        c="var(--app-text-muted)"
      >
        {t("dashboard.quests.title")}
      </Title>

      <Stack gap="sm">
        {recommendations.isPending && <Skeleton height={92} radius="md" />}
        {recommendations.isLoadingError && (
          <DashboardQueryError section="weeklyGoal" retry={recommendations.refetch} />
        )}
        {insight && (
          <Card
            withBorder
            radius="md"
            p="sm"
            shadow="xs"
            className={classes.innerCard}
          >
            <Stack gap={8}>
              <Group justify="space-between" align="center" wrap="nowrap">
                <Group gap="sm" wrap="nowrap">
                  <ThemeIcon
                    size={44}
                    radius="xl"
                    color="violet"
                    variant="light"
                    className={classes.shrink0}
                  >
                    <IconTarget size={22} />
                  </ThemeIcon>
                  <Stack gap={2}>
                    <Text fw={600} size="md">
                      {t("dashboard.weeklyGoal.title")}
                    </Text>
                    <Text size="sm" c="var(--app-text-muted)">
                      {completed}/{weeklyTarget}
                    </Text>
                  </Stack>
                </Group>
                {completed >= weeklyTarget && weeklyTarget > 0 && (
                  <Badge size="sm" variant="filled" color="green">
                    ✓
                  </Badge>
                )}
              </Group>
              <Progress
                value={goalProgress}
                radius="xl"
                size="md"
                color="violet"
                ml={56}
              />
            </Stack>
          </Card>
        )}

        {challenges.isLoadingError && (
          <DashboardQueryError section="challenges" retry={challenges.refetch} />
        )}
        {challenges.isPending && (
          <Stack gap="lg">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} height={90} radius="md" />
            ))}
          </Stack>
        )}
        {weeklyChallenges && weeklyChallenges.length > 0 && (
          <Stack gap="lg">
            {weeklyChallenges.map((challenge) => (
              <ChallengeRow key={challenge._id} challenge={challenge} />
            ))}
          </Stack>
        )}
        {recommendations.isSuccess && !insight && weeklyChallenges?.length === 0 && (
          <Text c="var(--app-text-muted)" size="sm">
            {t("dashboard.weeklyChallenges.completed")}
          </Text>
        )}
      </Stack>
    </Card>
  );
};

export default DashboardQuestsCard;
