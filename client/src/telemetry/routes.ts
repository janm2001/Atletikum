// Never pass raw locations (including password reset tokens) to telemetry.
const pages = new Set([
  "/", "/login", "/register", "/dobrodosli", "/zaboravljena-lozinka", "/pregled",
  "/profil", "/postavke", "/zapis-treninga", "/edukacija", "/upravljanje",
  "/ljestvica", "/izazovi/povijest", "/slavlje",
]);

export function pageName(path: string) {
  const page = path.split(/[?#]/)[0].replace(/\/$/, "") || "/";
  if (pages.has(page)) return page;
  if (page.startsWith("/reset-lozinka/")) return "/reset-lozinka/:token";
  if (/^\/zapis-treninga\/[^/]+$/.test(page)) return "/zapis-treninga/:id";
  if (/^\/edukacija\/[^/]+\/kviz$/.test(page)) return "/edukacija/:id/kviz";
  if (/^\/edukacija\/[^/]+$/.test(page)) return "/edukacija/:id";
  return "/unknown";
}

export const entryPage = pageName(location.pathname);
