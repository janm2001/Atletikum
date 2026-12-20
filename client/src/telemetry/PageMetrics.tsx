import { useEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useIsFetching, useQueryClient, type Query } from "@tanstack/react-query";
import { canMeasureSince, track, useConsent } from "./analytics";
import { navigationStart } from "./navigation";
import { pageName } from "./routes";

const initialQueries = {
  predicate: (query: Query) => query.getObserversCount() > 0 && query.state.data === undefined,
};

export default function PageMetrics() {
  const { pathname, key } = useLocation();
  const consent = useConsent();
  const client = useQueryClient();
  const fetching = useIsFetching(initialQueries);
  const view = useRef<{ path: string; start: number; ready: boolean } | null>(null);

  useEffect(() => {
    if (consent !== "accepted" || pathname === "/") {
      view.current = null;
      return;
    }
    const page = pageName(pathname);
    if (view.current?.path !== pathname) {
      view.current = { path: pathname, start: navigationStart(key), ready: false };
      track("page_viewed", { page });
    }
    const visit = view.current;
    if (visit.ready || fetching || !canMeasureSince(visit.start)) return;

    // Allow effects, chained queries and a paint before sampling. Background refetches
    // with cached data do not block the user. Cancel when a different route takes over.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (client.isFetching(initialQueries) || visit.ready) return;
        visit.ready = true;
        if (document.visibilityState === "hidden") return;
        const failed = client.getQueryCache().findAll(initialQueries)
          .some(query => query.state.status === "error");
        track("page_ready", {
          outcome: failed ? "query_error" : "loaded",
          page,
          navigation: visit.start ? "navigation" : "initial",
          duration_ms: Math.round(performance.now() - visit.start),
        });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [client, consent, fetching, key, pathname]);

  return <Outlet />;
}
