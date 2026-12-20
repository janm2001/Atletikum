import { Center, Group, Text, RingProgress, Skeleton } from "@mantine/core";
import { IconBarbell } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useDailyProgress } from "@/hooks/useDailyProgress";
import DashboardQueryError from "../DashboardQueryError";
import classes from "./DashboardDailyProgress.module.css";

export const DashboardDailyProgress = () => {
  const { t } = useTranslation();
  const { data, isPending, refetch } = useDailyProgress();

  if (isPending) return <Skeleton height={70} radius="md" />;
  if (!data) return <DashboardQueryError section="dailyProgress" retry={refetch} />;

  const percentage = (data.completed / data.limit) * 100;

  return (
    <Group gap="xs" className={classes.container}>
      <RingProgress
        size={50}
        thickness={4}
        sections={[{ value: percentage, color: "violet" }]}
        label={
          <Center>
            <IconBarbell size={16} color="var(--mantine-color-violet-5)" />
          </Center>
        }
      />
      <Text size="sm" c="dimmed">
        {t("training.dailyProgress")}: {data.completed}/{data.limit}
      </Text>
    </Group>
  );
};
