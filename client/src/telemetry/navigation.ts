import type { createBrowserRouter } from "react-router-dom";

let pending: { key: string; start: number } | undefined;
let current: { key: string; start: number };

export function observeNavigation(router: ReturnType<typeof createBrowserRouter>) {
  // Start before the lazy route import. The initial document uses performance.timeOrigin.
  current = { key: router.state.location.key, start: 0 };
  return router.subscribe(({ navigation, location }) => {
    const key = navigation.location?.key;
    if (key && key !== pending?.key) pending = { key, start: performance.now() };
    if (location.key !== current.key) {
      // An already-loaded route can commit without a loading notification.
      current = pending?.key === location.key ? pending : { key: location.key, start: performance.now() };
      pending = undefined;
    }
  });
}

export function navigationStart(key: string) {
  return current?.key === key ? current.start : performance.now();
}
