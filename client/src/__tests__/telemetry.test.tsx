import * as navigation from "@/telemetry/navigation";
import { StrictMode } from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { scrubBrowserEvent } from "@/telemetry/sentry";
import { pageName } from "@/telemetry/routes";
import { filterCapture, setConsent, track } from "@/telemetry/analytics";
import PageMetrics from "@/telemetry/PageMetrics";

const sdk = vi.hoisted(() => {
  vi.stubEnv("VITE_POSTHOG_KEY", "phc_test");
  return {
    init: vi.fn(), capture: vi.fn(), opt_in_capturing: vi.fn(), opt_out_capturing: vi.fn(),
    has_opted_out_capturing: () => false,
  };
});
vi.mock("posthog-js/dist/module.slim.no-external", () => ({ default: sdk }));

afterEach(() => {
  cleanup();
  setConsent(false);
  vi.clearAllMocks();
});

it("uses route templates and removes URL, profile and form data", () => {
  expect(pageName("/edukacija/private/kviz?search=private")).toBe("/edukacija/:id/kviz");
  expect(pageName("/private")).toBe("/unknown");
  const filtered = filterCapture({
    event: "page_viewed", uuid: "test",
    properties: { page: "/reset-lozinka/private", $current_url: "private", $set: { email: "private" } },
    $set_once: { referrer: "private" },
  });
  expect(filtered?.properties.page).toBe("/reset-lozinka/:token");
  expect(JSON.stringify(filtered)).not.toContain("private");
  expect(filterCapture({ event: "$autocapture", uuid: "test", properties: {} })).toBeNull();
  const cleaned = scrubBrowserEvent({
    transaction: "/reset-lozinka/private", request: { data: "private" },
    contexts: { trace: { data: { url: "private" }, trace_id: "one", span_id: "two" } },
    exception: { values: [{ value: "private", type: "Error" }] },
    breadcrumbs: [{ message: "private" }],
  });
  expect(JSON.stringify(cleaned)).not.toContain("private");
});

it("only captures after consent and stops on withdrawal", async () => {
  track("workout_started");
  await vi.dynamicImportSettled();
  expect(sdk.init).not.toHaveBeenCalled();
  setConsent(true);
  track("workout_resumed");
  await waitFor(() => expect(sdk.capture).toHaveBeenCalledTimes(1));
  setConsent(false);
  track("workout_completed");
  await vi.dynamicImportSettled();
  expect(sdk.capture).toHaveBeenCalledTimes(1);
  expect(sdk.opt_out_capturing).toHaveBeenCalledOnce();
});

it("waits for new queries and reports each visit once in StrictMode", async () => {
  const client = new QueryClient();
  let resolve!: (value: string) => void;
  const loading = new Promise<string>(done => { resolve = done; });
  function SlowPage() {
    useQuery({ queryKey: ["test"], queryFn: () => loading });
    return null;
  }
  setConsent(true);
  const started = performance.now();
  vi.spyOn(navigation, "navigationStart").mockReturnValue(started);
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/zapis-treninga/private"]}>
          <Routes>
            <Route element={<PageMetrics />}>
              <Route path="/zapis-treninga/:id" element={<SlowPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
  await waitFor(() => expect(sdk.capture).toHaveBeenCalledOnce());
  expect(sdk.capture.mock.calls[0][0]).toBe("page_viewed");
  resolve("ok");
  await waitFor(() => expect(sdk.capture).toHaveBeenCalledTimes(2));
  expect(sdk.capture.mock.calls[1]).toEqual(["page_ready", expect.objectContaining({
    page: "/zapis-treninga/:id", duration_ms: expect.any(Number), outcome: "loaded",
  })]);
  vi.restoreAllMocks();
  client.clear();
});
