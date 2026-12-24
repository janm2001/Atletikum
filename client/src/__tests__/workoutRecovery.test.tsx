import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import TrackWorkout from "@/pages/TrackWorkout/TrackWorkout";
import { apiClient } from "@/utils/apiService";
import { getDraft } from "@/utils/workoutDraftStorage";
import type { Workout } from "@/types/Workout/workout";

const athlete = vi.hoisted(() => ({ _id: "athlete" }));
vi.mock("@/hooks/useUser", () => ({
  useUser: () => ({ user: athlete, updateUser: vi.fn() }),
}));
vi.mock("@/utils/apiService", () => ({ apiClient: { get: vi.fn(), post: vi.fn() } }));

const get = vi.mocked(apiClient.get);
const post = vi.mocked(apiClient.post);
const exercises = [{ _id: "a", title: "Čučanj" }, { _id: "b", title: "Potisak" }];
const set = { loadKg: 52, resultValue: 8, rpe: 7 };
function success(idempotencyKey: string) {
  return { data: { data: {
    workoutLog: { _id: "log", workoutId: "w", idempotencyKey },
    totalXpGained: 20, newAchievements: [], user: null,
  } } };
}
let workout: Workout;
let canTrain: boolean;
let latest: unknown;
let client: QueryClient;

function open(path = "/zapis-treninga/w") {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MantineProvider env="test">
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/zapis-treninga/:id" element={<TrackWorkout />} />
            <Route path="/slavlje" element={<div>Saved</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  );
}

function close() {
  cleanup();
  client.clear();
}

async function click(name: string | RegExp) {
  fireEvent.click(await screen.findByRole("button", { name }));
}

function inputs() {
  return Array.from(document.querySelectorAll("form input"), (input) => (input as HTMLInputElement).value);
}

function enterSet() {
  document.querySelectorAll("form input").forEach((input, i) => {
    fireEvent.change(input, { target: { value: ["52", "8", "7"][i] } });
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  athlete._id = "athlete";
  canTrain = true;
  latest = null;
  workout = {
    _id: "w", title: "Snaga", description: "", requiredLevel: 1,
    exercises: [{ exerciseId: "a", sets: 1, reps: "10", rpe: "6", baseXp: 20 }],
  };
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  get.mockImplementation(async (path) => {
    const data: Record<string, unknown> = {
      "/workouts": { workouts: [workout] },
      "/exercises": { exercises },
      "/workout-logs/daily-progress": { canTrain, limit: 2 },
      "/workout-logs/latest/w": { workoutLog: latest },
    };
    return { status: 200, data: { data: data[path] } };
  });
  post.mockImplementation(async (_path, _payload, config) =>
    success(String(config?.headers?.["X-Idempotency-Key"])),
  );
});

afterEach(() => {
  close();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("workout recovery", () => {
  it("does not clear the pending save when the server returns a different session", async () => {
    post.mockResolvedValueOnce(success("different-key"));
    open();
    await screen.findByText("Set 1");
    await click(/Završi trening/);
    await screen.findByRole("alert");
    expect(screen.queryByText("Saved")).toBeNull();
    expect(getDraft("w", "athlete")?.pending).toHaveLength(1);
    await click("Pokušaj ponovo");
    await screen.findByText("Saved");
    expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
  });

  it("can finish an interrupted save written by the previous draft format", async () => {
    const timestamp = new Date().toISOString();
    const completedExercises = [{ exerciseId: "a", ...set }];
    localStorage.setItem("atletikum_workout_draft_w", JSON.stringify({
      version: 1, workoutId: "w", exerciseIndex: 0, currentSetValues: [set],
      completedExercises, idempotencyKey: "legacy-key", submitting: true,
      startedAt: timestamp, lastSavedAt: timestamp,
    }));
    open();
    await click("Pokušaj ponovo");
    await screen.findByText("Saved");
    expect(post).toHaveBeenCalledWith("/workout-logs", { workoutId: "w", completedExercises },
      { headers: { "X-Idempotency-Key": "legacy-key", "X-Workout-Owner": "athlete" } });
    expect(localStorage.getItem("atletikum_workout_draft_w")).toBeNull();
  });

  it("restores unsent input only for the same athlete and starts fresh on request", async () => {
    open();
    await screen.findByText("Set 1");
    enterSet();
    close();
    athlete._id = "someone-else";
    open();
    await screen.findByText("Set 1");
    expect(inputs()).toEqual(["", "10", "6"]);
    close();
    athlete._id = "athlete";
    open();
    await click("Nastavi trening");
    expect(inputs()).toEqual(["52", "8", "7"]);
    close();
    open();
    await click("Započni ispočetka");
    expect(inputs()).toEqual(["", "10", "6"]);
  });

  it.each([
    { status: 503 },
    { status: 429, data: { code: "RATE_LIMITED", retryable: true } },
  ])("preserves the final payload through $status, reload and retry", async (response) => {
    post.mockRejectedValueOnce({ isAxiosError: true, response });
    open();
    await screen.findByText("Set 1");
    enterSet();
    await click(/Završi trening/);
    await screen.findByRole("alert");
    close();
    open();
    await click("Pokušaj ponovo");
    await screen.findByText("Saved");
    expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
    expect(getDraft("w", "athlete")).toBeNull();
  });

  it("resumes on set two with the saved weight, reps and RPE, and clears only after success", async () => {
    workout.exercises[0].sets = 2;
    open();
    await screen.findByText("Set 1");
    enterSet();
    await click(/Spremi set/);
    await screen.findByText("Set 1 završen");
    expect(getDraft("w", "athlete")?.exercises[0]).toMatchObject({ setIndex: 1, sets: [set, set] });
    close();
    open();
    await click("Nastavi trening");
    await screen.findByText("Set 1 završen");
    expect(inputs()).toEqual(["52", "8", "7"]);
    await click(/Završi trening/);
    await screen.findByText("Saved");
    expect(post.mock.calls[0][1]).toMatchObject({ completedExercises: [set, set] });
    close();
    open();
    await screen.findByText("Set 1");
    expect(inputs()).toEqual(["", "10", "6"]);
  });

  it("retries an interrupted final save with identical body and key even at the daily limit", async () => {
    post.mockImplementationOnce(() => new Promise(() => {}));
    open();
    await screen.findByText("Set 1");
    enterSet();
    await click(/Završi trening/);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    close();
    canTrain = false;
    open();
    await click("Pokušaj ponovo");
    await screen.findByText("Saved");
    expect(post.mock.calls[0][2]?.headers?.["X-Idempotency-Key"]).toBeTruthy();
    expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
  });

  it("keeps a conflicting save editable after reload without celebrating", async () => {
    post.mockRejectedValueOnce({ isAxiosError: true, response: { status: 409 } });
    open();
    await screen.findByText("Set 1");
    enterSet();
    await click(/Završi trening/);
    await screen.findByRole("alert");
    expect(screen.queryByText("Saved")).toBeNull();
    close();
    open();
    await click("Nastavi trening");
    expect(inputs()).toEqual(["52", "8", "7"]);
    await click(/Završi trening/);
    await screen.findByText("Saved");
    expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
  });

  it("prefills each repeated set, preserves edits across exercises and previews without advancing", async () => {
    workout.exercises[0].sets = 2;
    workout.exercises.push({ ...workout.exercises[0], exerciseId: "b", sets: 1 });
    latest = { completedExercises: [
      { exerciseId: "a", ...set },
      { exerciseId: "a", ...set, loadKg: 48 },
      { exerciseId: "b", ...set, loadKg: 32 },
    ] };
    open("/zapis-treninga/w?prefill=last");
    await screen.findByText("Set 1");
    expect(inputs()).toEqual(["52", "8", "7"]);
    await click("Potisak");
    expect(screen.getByText("1/2")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await click(/Spremi set/);
    await screen.findByText("Set 1 završen");
    expect(inputs()[0]).toBe("48");
    await click(/Spremi i nastavi/);
    await screen.findByText("2/2");
    expect(inputs()[0]).toBe("32");
    enterSet();
    await click(/Prethodna vježba/);
    await screen.findByText("1/2");
    expect(inputs()[0]).toBe("48");
    await click(/Spremi i nastavi/);
    await screen.findByText("2/2");
    expect(inputs()[0]).toBe("52");
    await click(/Završi trening/);
    await screen.findByText("Saved");
    expect(post.mock.calls[0][1]).toMatchObject({
      completedExercises: [{ ...set, exerciseId: "a" }, { ...set, loadKg: 48 }, { ...set, exerciseId: "b" }],
    });
  });
});
