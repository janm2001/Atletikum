import * as Sentry from "@sentry/react";
import { useEffect } from "react";
import {
  createBrowserRouter, createRoutesFromChildren, matchRoutes, useLocation, useNavigationType,
} from "react-router-dom";
import { pageName } from "./routes";

const enabled = Boolean(import.meta.env.VITE_SENTRY_DSN) && !import.meta.env.TEST;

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
    span.description = span.op;
    span.data = {};
  }
  return event;
}

function instrumentRouter() {
  const api = import.meta.env.VITE_API_BASE_URL?.trim() || "http://localhost:5001/api/v1";
  const rate = Number(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE?.trim() || "0.1");
  Sentry.init({
    dsn: import.meta.env.VITE_SENTRY_DSN,
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
    release: import.meta.env.VITE_SENTRY_RELEASE || undefined,
    tracesSampleRate: rate >= 0 && rate <= 1 ? rate : 0.1,
    tracePropagationTargets: [new RegExp("^" + api.replace(/\/$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:/|$)")],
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
  return Sentry.wrapCreateBrowserRouter(createBrowserRouter);
}

export const createAppRouter = enabled ? instrumentRouter() : createBrowserRouter;

export function reportError(error: unknown) {
  if (enabled) Sentry.captureException(error);
}
