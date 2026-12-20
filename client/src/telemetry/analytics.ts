import { useSyncExternalStore } from "react";
import type { CaptureResult, PostHog } from "posthog-js/dist/module.slim.no-external";
import { entryPage, pageName } from "./routes";

const key = import.meta.env.VITE_POSTHOG_KEY?.trim();
const preference = "atletikum_analytics";
export const analyticsConfigured = !!key;
type Consent = "accepted" | "declined" | null;

function readConsent(): Consent {
  if (!analyticsConfigured) return null;
  try {
    const value = localStorage.getItem(preference);
    return value === "accepted" || value === "declined" ? value : null;
  } catch {
    return null;
  }
}

let consent = readConsent();
let acceptedSince = consent === "accepted" ? 0 : Infinity;
export function canMeasureSince(start: number) {
  return start >= acceptedSince;
}
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useConsent() {
  return useSyncExternalStore(subscribe, () => consent);
}

const events = [
  "page_viewed", "page_ready", "web_vital", "registration_completed", "login_completed",
  "workout_started", "workout_resumed", "workout_completed", "workout_save_failed",
  "exercise_viewed", "quiz_completed", "achievement_unlocked", "challenge_reward_claimed",
  "plan_day_completed", "training_tab_selected",
] as const;
type ProductEvent = typeof events[number];

const allowedProperties = new Set([
  "token", "distinct_id", "$device_id", "$session_id", "$window_id", "$lib", "$lib_version",
  "$browser", "$os", "$device_type", "$process_person_profile", "$geoip_disable",
  "page", "environment", "duration_ms", "navigation", "outcome", "metric", "value", "rating", "tab",
]);

export function filterCapture(event: CaptureResult): CaptureResult | null {
  if (!events.some(name => name === event.event)) return null;
  const properties = Object.fromEntries(
    Object.entries(event.properties).filter(([name]) => allowedProperties.has(name)),
  );
  properties.page = pageName(properties.page ?? "/unknown");
  return { event: event.event, uuid: event.uuid, timestamp: event.timestamp, properties };
}

let client: PostHog | undefined;
let loading: Promise<PostHog | undefined> | undefined;
function loadClient() {
  loading ??= import("posthog-js/dist/module.slim.no-external").then(({ default: posthog }) => {
    if (consent !== "accepted") return;
    if (client) {
      client.opt_in_capturing();
      return client;
    }
    posthog.init(key, {
      api_host: import.meta.env.VITE_POSTHOG_HOST?.trim() || "https://eu.i.posthog.com",
      persistence: "localStorage",
      person_profiles: "never",
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      capture_performance: false,
      capture_exceptions: false,
      disable_session_recording: true,
      disable_surveys: true,
      advanced_disable_flags: true,
      disable_external_dependency_loading: true,
      save_referrer: false,
      store_google: false,
      ip: false,
      get_current_url: () => location.origin + pageName(location.pathname),
      before_send: event => consent === "accepted" && event ? filterCapture(event) : null,
    });
    client = posthog;
    if (client.has_opted_out_capturing()) client.opt_in_capturing();
    return client;
  }).catch(() => undefined);
  return loading;
}

export function track(event: ProductEvent, properties: Record<string, string | number> = {}) {
  if (consent !== "accepted") return;
  const data = { page: pageName(location.pathname), environment: import.meta.env.MODE, ...properties };
  void loadClient().then(sdk => {
    if (consent === "accepted") sdk?.capture(event, data);
  }).catch(() => { /* An SDK failure must never interrupt the user's action. */ });
}

export function resetAnalytics() {
  if (consent !== "accepted") return;
  try {
    client?.reset(true);
  } catch { /* Logging out must still work when storage is unavailable. */ }
}

function updateConsent(value: Consent) {
  if (value === consent) return;
  consent = value;
  acceptedSince = value === "accepted" ? performance.now() : Infinity;
  if (value !== "accepted") {
    try {
      client?.opt_out_capturing();
    } catch { /* The local consent gate still blocks all captures. */ }
    loading = undefined;
  }
  listeners.forEach(listener => listener());
}

export function setConsent(accepted: boolean) {
  const value = accepted ? "accepted" : "declined";
  try {
    localStorage.setItem(preference, value);
  } catch { /* Respect the choice in memory if storage is unavailable. */ }
  updateConsent(value);
}

if (analyticsConfigured) {
  window.addEventListener("storage", event => {
    if (event.key === preference || event.key === null) updateConsent(readConsent());
  });
}

// Vitals cover the whole document. Start only on loads with prior consent.
if (consent === "accepted") {
  void import("web-vitals").then(({ onCLS, onINP, onLCP, onFCP, onTTFB }) => {
    for (const observe of [onCLS, onINP, onLCP, onFCP, onTTFB]) {
      observe(({ name, value, rating }) => {
        track("web_vital", { page: entryPage, metric: name, value, rating });
      });
    }
  }).catch(() => { /* Optional metrics are best effort. */ });
}
