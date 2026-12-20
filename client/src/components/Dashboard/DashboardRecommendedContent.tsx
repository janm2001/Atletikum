import { Card, SimpleGrid, Skeleton, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import type { ArticleSummary } from "@/types/Article/article";
import { ArticleThumb } from "./DashboardArticleThumb";
import classes from "./DashboardRecommendedContent.module.css";

interface DashboardRecommendedContentProps {
  articles: ArticleSummary[] | undefined;
  onNavigate: (id: string) => void;
}

const DashboardRecommendedContent = ({
  articles,
  onNavigate,
}: DashboardRecommendedContentProps) => {
  const { t } = useTranslation();

  if (articles?.length === 0) return null;

  return (
    <Card p="md" className={classes.card}>
      <Text size="xs" tt="uppercase" fw={700} c="var(--app-text-muted)" mb="sm">
        {t("dashboard.recommendedContent.title")}
      </Text>

      <SimpleGrid cols={articles?.length === 1 ? { base: 1 } : { base: 1, xs: 2 }} spacing={10}>
        {!articles && [0, 1].map((index) => (
          <Skeleton key={index} radius="md">
            <div style={{ aspectRatio: "16 / 9" }} />
            <div style={{ height: 128 }} />
          </Skeleton>
        ))}
        {articles?.slice(0, 2).map((article) => (
          <ArticleThumb
            key={article._id}
            article={article}
            onNavigate={onNavigate}
          />
        ))}
      </SimpleGrid>
    </Card>
  );
};

export default DashboardRecommendedContent;
