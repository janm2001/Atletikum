const { getSentryConfig } = require("./config/env");

// Keep route names useful even on 404s, where Express has no matched template.
const resources = new Set([
  "auth", "exercises", "workouts", "workout-logs", "articles", "quiz", "achievements",
  "leaderboard", "recommendations", "users", "analytics", "analytics-events",
  "challenges", "admin", "weekly-plan",
]);

function apiRoute(url) {
  const path = url.split(/[?#]/)[0];
  if (path === "/") return "/";
  if (path === "/api/cron/streak-expiration") return path;
  const [, api, version, resource, ...parts] = path.split("/");
  if (api !== "api" || version !== "v1" || !resources.has(resource)) return "unmatched";
  const prefix = "/api/v1/" + resource;
  if (resource === "auth" && parts[0] === "reset-password") return prefix + "/reset-password/:token";
  const suffix = parts.filter(Boolean).map(part =>
    /^(login|register|request-reset|custom|latest|daily-progress|status|submit|bookmark|me|weekly|history|leaderboard|progress|templates|publish|claim|users|challenges|role|my-completions|revision|gamification-status|xp-history|gamification|abandoned)$/.test(part)
      ? part : ":id");
  return [prefix, ...suffix].join("/");
}

function scrubEvent(event) {
  const { request, contexts } = event;
  if (request?.url) {
    try {
      event.transaction = [request.method, apiRoute(new URL(request.url, "http://localhost").pathname)].join(" ");
    } catch {
      event.transaction = "unmatched";
    }
  } else if (event.transaction?.includes("/")) {
    event.transaction = "request";
  }
  delete event.request;
  delete event.user;
  delete event.extra;
  delete event.breadcrumbs;
  delete event.message;
  delete event.logentry;
  delete event.server_name;
  const trace = contexts?.trace;
  event.contexts = { trace: trace && { ...trace, data: {} }, runtime: contexts?.runtime };
  for (const exception of event.exception?.values ?? []) {
    // Mongoose, validation and network errors can embed documents or credentials.
    exception.value = exception.type || "Server error";
    delete exception.mechanism?.data;
    for (const frame of exception.stacktrace?.frames ?? []) {
      delete frame.vars;
      delete frame.pre_context;
      delete frame.context_line;
      delete frame.post_context;
    }
  }
  for (const span of event.spans ?? []) {
    span.description = span.op;
    span.data = {};
  }
  return event;
}

function initSentry() {
  const config = getSentryConfig();
  if (!config) return;
  // Must run before importing Express, Mongoose or the application routes.
  const sentry = require("@sentry/node");
  const client = sentry.init({
    ...config,
    sendDefaultPii: false,
    maxBreadcrumbs: 0,
    integrations: [sentry.httpIntegration({ maxRequestBodySize: "none" })],
    beforeSend: scrubEvent,
    beforeSendTransaction: scrubEvent,
    tracePropagationTargets: [],
  });
  // Sentry also puts transaction names into envelope headers, outside beforeSend.
  client?.on("beforeEnvelope", ([header]) => { delete header.trace?.transaction; });
  return sentry;
}

module.exports = { apiRoute, initSentry, scrubEvent };
