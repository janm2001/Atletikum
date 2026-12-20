import type { createBrowserRouter } from "react-router-dom";

let pending: { key: string; start: number } | undefined;

export function observeNavigation(router: ReturnType<typeof createBrowserRouter>) {
  // Start before the lazy route import. The initial document uses performance.timeOrigin.
  return router.subscribe(({ navigation }) => {
    const key = navigation.location?.key;
    if (key && key !== pending?.key) pending = { key, start: performance.now() };
  });
}

export function navigationStart(key: string) {
  return pending?.key === key ? pending.start : 0;
}
