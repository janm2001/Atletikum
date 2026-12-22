import { Navigate } from "react-router-dom";
import { Button, Center, Group, Stack, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { useUser } from "../../hooks/useUser";
import SpinnerComponent from "../SpinnerComponent/SpinnerComponent";

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export const ProtectedRoute = ({ children }: ProtectedRouteProps) => {
  const { isAuthenticated, loading, sessionUnavailable, retrySession, logout } = useUser();
  const { t } = useTranslation();

  if (loading) {
    return <SpinnerComponent />;
  }

  if (sessionUnavailable) {
    return (
      <Center mih="100dvh" p="lg">
        <Stack align="center" maw={420}>
          <Text role="alert" ta="center">{t("auth.sessionUnavailable")}</Text>
          <Group>
            <Button onClick={retrySession}>{t("errors.generic.retry")}</Button>
            <Button variant="subtle" onClick={logout}>{t("nav.logout")}</Button>
          </Group>
        </Stack>
      </Center>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};
