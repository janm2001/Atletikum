import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { preview } from "vite";

const user = {
  _id: "athlete", username: "Marin", role: "user", level: 1, totalXp: 0,
  bodyXp: 0, brainXp: 0, dailyStreak: 0, focus: "snaga", trainingFrequency: 3,
};
const exercise = { _id: "squat", title: "Čučanj", tags: ["STRENGTH"] };
const workout = {
  _id: "strength", title: "Snaga", requiredLevel: 1, description: "", tags: ["STRENGTH"],
  exercises: [{ exerciseId: exercise, reps: "10", sets: 1, rpe: "6", baseXp: 20 }],
};

test("a mobile athlete can recover an unconfirmed save through a session outage", async (t) => {
  const server = await preview({
    configFile: false,
    build: { outDir: process.env.BROWSER_TEST_DIST || "dist" },
    preview: { host: "127.0.0.1", port: 0 },
  });
  t.after(() => server.close());
  const origin = server.resolvedUrls.local[0];
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  page.setDefaultTimeout(10000);
  const saves = [];
  let unavailable = false;
  const draft = () => page.evaluate(() => localStorage.getItem("atletikum_workout_draft_athlete:strength"));
  const data = {
    "/users/me": { user },
    "/workouts": { workouts: [workout] },
    "/exercises": { exercises: [exercise] },
    "/workout-logs/latest/strength": { workoutLog: null },
    "/workout-logs/daily-progress": { canTrain: true, limit: 2, completed: 0, remaining: 2 },
  };

  // Intercept the API even if a local production build points at a remote backend.
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      return request.url().startsWith(origin) ? route.continue() : route.abort();
    }
    const path = url.pathname.slice("/api/v1".length);
    if (path === "/users/me" && unavailable) return route.fulfill({ status: 503, json: {} });
    if (path === "/workout-logs" && request.method() === "POST") {
      const idempotencyKey = request.headers()["x-idempotency-key"];
      const payload = request.postDataJSON();
      saves.push({ idempotencyKey, payload, owner: request.headers()["x-workout-owner"] });
      if (saves.length === 1) return route.abort("connectionreset");
      return route.fulfill({ status: 201, json: { data: {
        workoutLog: { ...payload, _id: "saved", idempotencyKey },
        totalXpGained: 20, newAchievements: [], user,
      } } });
    }
    return route.fulfill({ json: { data: data[path] ?? {} } });
  });

  // Seed the session only once so a logout cannot be hidden by a reload.
  await page.goto(origin + "login");
  await page.evaluate(() => localStorage.setItem("atletikum_token", "test-token"));
  await page.goto(origin + "zapis-treninga/strength");
  const fields = page.locator("form input");
  await fields.nth(0).fill("52");
  await fields.nth(1).fill("8");
  await fields.nth(2).fill("7");
  await page.locator("form button[type=submit]").click();
  await page.getByRole("alert").waitFor();
  const savedDraft = await draft();
  assert.equal(JSON.parse(savedDraft).pending.length, 1);

  unavailable = true;
  await page.reload();
  await page.getByText(/ne možemo provjeriti prijavu/).waitFor();
  assert.equal(await draft(), savedDraft);
  assert.equal(await fields.count(), 0);
  unavailable = false;
  await page.getByRole("button", { name: "Pokušaj ponovno", exact: true }).click();
  // Verification restores the session and automatically drains the IndexedDB queue.
  await page.waitForURL("**/slavlje");
  assert.equal(saves.length, 2);
  assert.ok(saves[0].idempotencyKey);
  assert.deepEqual(saves[1], saves[0]);
  assert.equal(await draft(), null);

  await page.goto(origin + "zapis-treninga/strength");
  await fields.nth(0).fill("57");
  await fields.nth(1).fill("9");
  await fields.nth(2).fill("7");
  await page.context().setOffline(true);
  await page.locator("form button[type=submit]").click();
  await page.getByRole("alert").waitFor();
  const pending = JSON.parse(await draft());
  assert.equal(saves.length, 2);
  await page.context().setOffline(false);
  await page.waitForURL("**/slavlje");
  assert.equal(saves.length, 3);
  assert.equal(saves[2].owner, user._id);
  assert.equal(saves[2].idempotencyKey, pending.idempotencyKey);
  assert.deepEqual(saves[2].payload.completedExercises, pending.pending);
  assert.equal(await draft(), null);
});
