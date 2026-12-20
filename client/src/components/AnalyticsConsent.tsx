import { Button, Card, Group, Modal, Stack, Switch, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { analyticsConfigured, setConsent, useConsent } from "@/telemetry/analytics";

export default function AnalyticsConsent({ settings = false }: { settings?: boolean }) {
  const { t } = useTranslation();
  const consent = useConsent();
  if (!analyticsConfigured) return null;
  const description = <Text size="sm">{t("analytics.description")}</Text>;
  if (settings) {
    return (
      <Card withBorder radius="md">
        <Stack>
          <Switch
            checked={consent === "accepted"}
            label={t("analytics.title")}
            onChange={event => setConsent(event.currentTarget.checked)}
          />
          {description}
        </Stack>
      </Card>
    );
  }
  return (
    <Modal opened={consent === null} onClose={() => setConsent(false)} title={t("analytics.title")} centered>
      <Stack>
        {description}
        <Group grow>
          <Button variant="light" onClick={() => setConsent(false)}>{t("analytics.decline")}</Button>
          <Button variant="light" onClick={() => setConsent(true)}>{t("analytics.accept")}</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
