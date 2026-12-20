import { Button, Stack } from "@mantine/core";
import { useTranslation } from "react-i18next";
import QueryErrorMessage from "@/components/Common/QueryErrorMessage";

interface DashboardQueryErrorProps {
  section:
    | "weeklyGoal"
    | "challenges"
    | "weeklyPlan"
    | "dailyProgress"
    | "leaderboard"
    | "workouts"
    | "articles";
  retry: () => void;
}

export default function DashboardQueryError({ section, retry }: DashboardQueryErrorProps) {
  const { t } = useTranslation();

  return (
    <Stack gap="xs" align="start">
      <QueryErrorMessage message={t(`dashboard.errors.${section}`)} />
      <Button size="xs" variant="light" onClick={() => retry()}>
        {t("dashboard.errors.retry")}
      </Button>
    </Stack>
  );
}
