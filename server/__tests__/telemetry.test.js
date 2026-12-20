const { apiRoute, scrubEvent, initSentry } = require("../telemetry");
const { getSentryConfig } = require("../config/env");

describe("server telemetry", () => {
  const env = process.env;
  afterEach(() => {
    process.env = env;
    jest.dontMock("@sentry/node");
  });

  it("is disabled in tests or without a DSN and validates sampling only when enabled", () => {
    process.env = { NODE_ENV: "test", SENTRY_DSN: "unused" };
    expect(initSentry()).toBeUndefined();
    process.env = { NODE_ENV: "production" };
    expect(initSentry()).toBeUndefined();
    process.env.SENTRY_DSN = "http://public@localhost/1";
    expect(getSentryConfig().tracesSampleRate).toBe(0.1);
    process.env.SENTRY_TRACES_SAMPLE_RATE = "1.1";
    expect(getSentryConfig).toThrow("between 0 and 1");
  });

  it("does not log queries, tokens, ids or unmatched paths", () => {
    expect(apiRoute("/api/v1/auth/reset-password/private?token=other")).toBe("/api/v1/auth/reset-password/:token");
    expect(apiRoute("/api/v1/workouts/private?search=sensitive")).toBe("/api/v1/workouts/:id");
    expect(apiRoute("/private")).toBe("unmatched");
  });

  it("keeps timings and stacks but strips personal data and DB queries", () => {
    const event = scrubEvent({
      request: { url: "/api/v1/auth/reset-password/private", method: "POST", data: "private" },
      message: "private", extra: { password: "private" }, user: { email: "private" },
      contexts: { trace: { data: { url: "private" }, trace_id: "abc" } },
      exception: { values: [{ type: "Error", value: "private", stacktrace: {
        frames: [{ filename: "file.js", lineno: 12, context_line: "private" }],
      } }] },
      spans: [{ op: "db", description: "private", data: { query: "private" }, timestamp: 2 }],
    });
    expect(JSON.stringify(event)).not.toContain("private");
    expect(event.transaction).toBe("POST /api/v1/auth/reset-password/:token");
    expect(event.spans[0].timestamp).toBe(2);
    expect(event.exception.values[0].stacktrace.frames[0].lineno).toBe(12);
  });

  it("also removes raw transaction names from Sentry envelope headers", () => {
    process.env = { NODE_ENV: "production", SENTRY_DSN: "http://public@localhost/1" };
    const on = jest.fn();
    jest.doMock("@sentry/node", () => ({ init: () => ({ on }), httpIntegration: jest.fn() }));
    initSentry();
    const header = { trace: { transaction: "POST /api/v1/auth/reset-password/private", trace_id: "abc" } };
    on.mock.calls.find(([name]) => name === "beforeEnvelope")[1]([header]);
    expect(header.trace).toEqual({ trace_id: "abc" });
  });
});
