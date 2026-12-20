import * as Sentry from "@sentry/react";
import { useEffect } from "react";
import {
  createBrowserRouter, createRoutesFromChildren, matchRoutes, useLocation, useNavigationType,
} from "react-router-dom";
import { pageName } from "./routes";

const api = (import.meta.env.VITE_API_BASE_URL?.trim() || "http://localhost:5001/api/v1").replace(/\/$/, "");
const enabled = import.meta.env.VITE_SENTRY_DSN && !import.meta.env.TEST;

// Preserve the resource for troubleshooting without sending ids or search terms.
function apiResource(url: string) {
  const relative = url.startsWith(api + "/") ? url.slice(api.length) : url;
  return relative.match(/^\/(auth|users|workouts|workout-logs|exercises|articles|quiz|achievements|leaderboard|recommendations|challenges|admin|weekly-plan|analytics-events)(?:[/?]|$)/)?.[1];
}

export function scrubBrowserEvent<T extends Sentry.Event>(event: T): T {
  event.transaction = pageName(event.transaction || location.pathname);
  delete event.request;
  delete event.user;
  delete event.extra;
  delete event.breadcrumbs;
  delete event.message;
  delete event.logentry;
  const { trace, browser, os } = event.contexts ?? {};
  event.contexts = { trace: trace && { ...trace, data: {} }, browser, os };
  for (const exception of event.exception?.values ?? []) {
    exception.value = exception.type || "Client error";
    delete exception.mechanism?.data;
    for (const frame of exception.stacktrace?.frames ?? []) {
      delete frame.vars;
      if (frame.filename) {
        frame.filename = frame.filename.split(/[?#]/)[0]
          .replace(/\/reset-lozinka\/.*/, "/reset-lozinka/:token");
      }
    }
  }
  for (const span of event.spans ?? []) {
    // DOM selectors, resource URLs and request parameters can all contain user data.
    const url = span.data?.url ?? span.data?.["http.url"];
    const resource = typeof url === "string" && url.startsWith(api + "/") && apiResource(url);
    const status = span.data?.["http.response.status_code"];
    span.description = resource ? "API /" + resource : span.op;
    span.data = typeof status === "number" ? { "http.response.status_code": status } : {};
  }
  return event;
}

function instrumentRouter() {
  const escapedApi = api.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rate = Number(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE?.trim() || "0.1");
  const client = Sentry.init({
    dsn: import.meta.env.VITE_SENTRY_DSN,
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
    release: import.meta.env.VITE_SENTRY_RELEASE || undefined,
    tracesSampleRate: rate >= 0 && rate <= 1 ? rate : 0.1,
    tracePropagationTargets: [new RegExp("^" + escapedApi + "(?:/|$)")],
    sendDefaultPii: false,
    maxBreadcrumbs: 0,
    beforeSend: scrubBrowserEvent,
    beforeSendTransaction: scrubBrowserEvent,
    integrations: [
      Sentry.reactRouterBrowserTracingIntegration({
        useEffect, useLocation, useNavigationType, createRoutesFromChildren, matchRoutes,
      }),
    ],
  });
  // Headers and outbound baggage are independent of beforeSend's event body.
  client?.on("createDsc", context => { delete context.transaction; });
  client?.on("beforeEnvelope", ([{ trace }]) => {
    if (trace && typeof trace === "object" && "transaction" in trace) delete trace.transaction;
  });
  return Sentry.wrapCreateBrowserRouter(createBrowserRouter);
}

export const createAppRouter = enabled ? instrumentRouter() : createBrowserRouter;

export function reportApiFailure(error: unknown, url?: string, status?: number) {
  if (!enabled) return;
  Sentry.captureException(error, {
    tags: { resource: apiResource(url ?? "") || "unknown", status: status ?? "network" },
  });
}

export function reportError(error: unknown) {
  if (enabled) Sentry.captureException(error);
}
