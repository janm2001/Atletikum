import "./App.css";
import AnalyticsConsent from "./components/AnalyticsConsent";
import { reportError } from "./telemetry/sentry";
import "@mantine/core/styles.css";
import "@mantine/charts/styles.css";
import "@mantine/tiptap/styles.css";
import "@mantine/notifications/styles.css";
import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { RouterProvider } from "react-router-dom";
import { UserProvider } from "./context/UserContext";
import { QueryClientProvider } from "@tanstack/react-query";
import { Suspense } from "react";
import SpinnerComponent from "./components/SpinnerComponent/SpinnerComponent.tsx";
import AppErrorBoundary from "./components/ErrorBoundary/AppErrorBoundary";
import { router } from "./routes.tsx";
import { queryClient } from "./lib/queryClient";
import { appCssVariablesResolver, appTheme } from "./theme/appTheme";

function App() {
  return (
    <MantineProvider
      theme={appTheme}
      defaultColorScheme="dark"
      cssVariablesResolver={appCssVariablesResolver}
    >
      <Notifications position="top-right" />
      <AnalyticsConsent />
      <UserProvider>
        <QueryClientProvider client={queryClient}>
          <AppErrorBoundary>
            <Suspense fallback={<SpinnerComponent />}>
              <RouterProvider router={router} onError={reportError} />
            </Suspense>
          </AppErrorBoundary>
        </QueryClientProvider>
      </UserProvider>
    </MantineProvider>
  );
}

export default App;
