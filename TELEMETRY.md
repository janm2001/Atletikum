# Monitoring Atletikum

All three integrations are optional. Leaving a DSN or PostHog key blank disables that integration. The browser and API can be enabled independently. No dashboard or cloud project is created by the application.

## 1. Connect the services

1. In one Sentry organization, create a **React** project for the client and a **Node.js / Express** project for the API. Copy the public DSN from each project's Client Keys settings. Using the same organization lets you follow a browser request into the server trace. The [React Router integration](https://docs.sentry.io/platforms/javascript/guides/react/features/react-router/v7/) and [Express instrumentation](https://docs.sentry.io/platforms/javascript/guides/express/) are already installed.
2. In [PostHog project settings](https://posthog.com/docs/libraries/js), copy the **project token** and ingestion host. Use `https://eu.i.posthog.com` for EU Cloud or `https://us.i.posthog.com` for US Cloud. Select the host matching your project. Do not use a personal API key.
3. Add the values below to the existing environments. See [client/.env.example](client/.env.example) and [server/.env.example](server/.env.example). Keep existing database, API and authentication settings.

**Client** — put these in `client/.env.local` for development or the frontend build environment for production.

```dotenv
VITE_SENTRY_DSN=<React DSN>
VITE_SENTRY_TRACES_SAMPLE_RATE=0.1
VITE_POSTHOG_KEY=<PostHog project token>
VITE_POSTHOG_HOST=https://eu.i.posthog.com
```

**API** — put these in `server/.env` or the server runtime environment.

```dotenv
SENTRY_DSN=<Node DSN>
SENTRY_TRACES_SAMPLE_RATE=0.1
```

Web Vitals needs no account or key of its own. It sends metrics to PostHog. Sentry also collects browser performance data independently when tracing is enabled.

4. Restart both processes with `npm start` from the repository root. In production, rebuild and redeploy the client and restart the API. Verify `VITE_API_BASE_URL` matches the deployed API base including `/api/v1`. If a reverse proxy restricts CORS, allow the `sentry-trace` and `baggage` request headers. If the frontend has a Content Security Policy, allow the API, PostHog ingestion host and browser DSN origin in `connect-src`.
5. Optionally set `VITE_SENTRY_ENVIRONMENT` and `SENTRY_ENVIRONMENT` to matching values (defaults are Vite mode and NODE_ENV). Set `VITE_SENTRY_RELEASE` and `SENTRY_RELEASE` to the same deployment identifier, such as a Git commit SHA. Use separate development projects or filter the PostHog `environment` property by Vite mode.

### Optional source maps

For readable production stack traces, configure [Sentry's Vite source map upload](https://docs.sentry.io/platforms/javascript/guides/react/sourcemaps/uploading/vite/) in the **client build job**. Supply `SENTRY_ORG` (organization slug), `SENTRY_PROJECT` (React project slug) and `SENTRY_AUTH_TOKEN` (organization build token) as exported environment variables. Keep the token in the CI secret store. Never prefix private credentials with `VITE_` or add them to source control. The plugin runs when all three variables are present, uses hidden maps and removes the maps from build output. Without them, the build skips upload and production stack frames may be minified.

## 2. Verify in staging

* Temporarily set both trace rates to `1`. The default `0.1` samples about 10% of new traces. This setting does not sample errors. Restore normal rates after testing.
* In a fresh browser, decline the Croatian prompt. Confirm there are no PostHog requests. Enable **Analitika korištenja** under **Postavke**, reload and visit a few pages. Check PostHog's live events for `page_viewed`, `page_ready` and `web_vital`. Interact with the page, then switch tabs to flush metrics such as INP and CLS. Some metrics need interaction or browser support. Test with tracking blockers disabled for this site.
* Check Sentry traces for the route, an API call and a linked server transaction. For a safe browser error test, run `setTimeout(() => { throw new Error("Atletikum staging check") }, 0)` in the staging browser console. Expect a generic Error with a stack. Error messages are stripped. The API reports unexpected errors and 5xx failures. Ordinary validation and authorization errors are excluded.
* Add alerts for new errors, recurring workout save failures and increases in API latency. Check volumes before setting thresholds.

## 3. Build the first dashboards

| Question | Report |
| --- | --- |
| Which pages get used? | Count `page_viewed` by `page`. Dynamic routes use templates like `/edukacija/:id`. Query changes alone do not count as visits. |
| Which pages feel slow? | Plot median and 95th percentile of `page_ready.duration_ms` by `page` and `navigation` (initial or navigation). Filter `outcome=loaded` and inspect `query_error` separately. |
| How are real page loads performing? | For `web_vital`, group by `metric`, entry `page` and device. Use the 75th percentile of `value`. LCP, INP, FCP and TTFB are in milliseconds. CLS is unitless. |
| Where do users drop off? | Create a [funnel](https://posthog.com/docs/product-analytics/funnels) from `page_viewed` on `/zapis-treninga` to `workout_started` to `workout_completed`. Track `workout_resumed` and `workout_save_failed` separately. |
| What other features get used? | Trend `login_completed`, `registration_completed`, `training_tab_selected`, `exercise_viewed`, `quiz_completed`, `challenge_reward_claimed`, `plan_day_completed` and `achievement_unlocked` (one event per successful quiz or workout with new achievements). |

**Timing definition.** A visit starts at document load or the router's navigation notification. If a cached route commits immediately, timing starts at that commit. The readiness estimate waits for active React Query requests without cached data to settle and for two animation frames. It includes lazy loading and data waits, excludes background refreshes with cached data, and can include secondary widgets. It does not measure React CPU time or wait for every image. Web Vitals cover the document lifecycle and are attributed to the entry page. The first visit where consent is granted gets a view event but skips timing that began before consent. Reload to start Web Vitals.

**Data handling.** PostHog uses a browser-local random identifier after opt-in. Logging out resets it, so counts represent browser identities and can differ from account counts. Session replay, autocapture, person profiles and automatic page views are disabled. The setting controls PostHog and its Web Vitals events. Sentry diagnostics are controlled separately by the DSNs. Event filters discard form fields, raw paths, query strings, exception messages and request bodies. Review your privacy notice, provider retention settings and proxy logs before rollout. Existing first-party MongoDB gamification analytics and the legacy workout exit beacon remain independent. An exit beacon can also mean a reload, so avoid using it as proof of abandonment.
