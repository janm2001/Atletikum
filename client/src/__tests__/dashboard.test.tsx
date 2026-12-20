import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { keys } from "@/lib/query-keys";
import Dashboard from "@/pages/Dashboard/Dashboard";
import { apiClient } from "@/utils/apiService";

vi.mock("@/hooks/useUser", () => ({
  useUser: () => ({
    updateUser: vi.fn(),
    user: { level: 2, totalXp: 543, brainXp: 43, bodyXp: 500, dailyStreak: 4 },
  }),
}));

vi.mock("@/utils/apiService", () => ({ apiClient: { get: vi.fn(), post: vi.fn() } }));

const workout = { _id: "w", title: "Snaga", exercises: [], requiredLevel: 1 };
const article = { _id: "a", title: "Mobilnost", tag: "TRAINING", summary: "Savjeti" };
const recommendations = {
  insight: { completedThisWeek: 1, weeklyTarget: 3 },
  workouts: [workout],
  articles: [article],
};
const get = vi.mocked(apiClient.get);
let client: QueryClient;
let responses: Record<string, () => unknown>;

function renderDashboard() {
  return render(
    <MantineProvider env="test">
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/zapis-treninga/w" element={<p>Workout route</p>} />
            <Route path="/edukacija/a" element={<p>Article route</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
  responses = {
    "/recommendations/weekly": () => recommendations,
    "/weekly-plan": () => ({ completedDays: [], targetSessions: 3, completedCount: 0 }),
    "/workout-logs/daily-progress": () => ({ completed: 1, limit: 2 }),
    "/challenges/weekly": () => ({ challenges: [] }),
    "/leaderboard": () => ({ leaderboard: [] }),
    "/articles": () => ({ articles: [{ ...article, title: "Oporavak" }] }),
    "/workouts": () => ({
      workouts: [
        workout,
        { ...workout, title: "Brzina", requiredLevel: 2 },
        { ...workout, title: "Napredni", requiredLevel: 3 },
      ],
    }),
  };
  get.mockImplementation(async (path) => ({ data: { data: await responses[path]() } }));
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Dashboard loading", () => {
  it("shows stats immediately and recommendations before a slow leaderboard", async () => {
    responses["/leaderboard"] = () => new Promise(() => {});
    const view = renderDashboard();
    expect(screen.getByText("543")).toBeTruthy();
    expect(screen.queryByText("Nema preporučenih treninga.")).toBeNull();
    expect(screen.queryByText("Izazov završen!")).toBeNull();
    await screen.findByText("Snaga");
    expect(screen.getByText("Mobilnost")).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(5);

    view.unmount();
    renderDashboard();
    expect(screen.getByText("Snaga")).toBeTruthy();
    expect(screen.getByText("Mobilnost")).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(5);
  });

  it.each([
    ["articles", "Oporavak", "Snaga"],
    ["workouts", "Brzina", "Mobilnost"],
  ])("fetches only the missing %s catalogue", async (missing, fallback, retained) => {
    responses["/recommendations/weekly"] = () => ({ ...recommendations, [missing]: [] });
    renderDashboard();
    await screen.findByText(fallback);
    expect(screen.getByText(retained)).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(6);
  });

  it("uses both fallbacks on failure and restores recommendations on retry", async () => {
    responses["/recommendations/weekly"] = () => Promise.reject(new Error("offline"));
    renderDashboard();
    await screen.findByText("Brzina");
    await screen.findByText("Oporavak");
    expect(get).toHaveBeenCalledTimes(7);
    expect(screen.queryByText("Izazov završen!")).toBeNull();

    responses["/recommendations/weekly"] = () => recommendations;
    fireEvent.click(screen.getByRole("button", { name: "Pokušaj ponovno" }));
    await screen.findByText("Snaga");
    expect(screen.getByText("Mobilnost")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("offers a local retry when a fallback fails instead of showing an empty workout", async () => {
    responses["/recommendations/weekly"] = () => ({ ...recommendations, workouts: [] });
    responses["/workouts"] = () => Promise.reject(new Error("offline"));
    renderDashboard();
    await screen.findByText("Greška pri učitavanju treninga.");
    expect(screen.queryByText("Nema preporučenih treninga.")).toBeNull();
    expect(screen.getByText("Mobilnost")).toBeTruthy();

    responses["/workouts"] = () => ({ workouts: [workout] });
    fireEvent.click(screen.getByRole("button", { name: "Pokušaj ponovno" }));
    await screen.findByText("Snaga");
  });

  it.each([
    ["Započni trening", "Workout route"],
    ["Mobilnost", "Article route"],
  ])("navigates from %s while other sections are pending", async (label, destination) => {
    responses["/leaderboard"] = () => new Promise(() => {});
    renderDashboard();
    fireEvent.click(await screen.findByText(label));
    await screen.findByText(destination);
  });

  it("allows claiming a completed challenge before the weekly goal arrives", async () => {
    responses["/recommendations/weekly"] = () => new Promise(() => {});
    const challenge = {
      _id: "c", type: "quiz", currentCount: 1, targetCount: 1, completed: true, xpReward: 10,
    };
    responses["/challenges/weekly"] = () => ({ challenges: [challenge] });
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { data: { claim: { xpAwarded: 10 }, progress: { totalXp: 553 } } },
    });
    renderDashboard();
    const claim = await screen.findByText("Preuzmi nagradu");
    responses["/challenges/weekly"] = () => ({
      challenges: [{ ...challenge, claimed: true, xpAwarded: true }],
    });
    fireEvent.click(claim);
    await screen.findByText("Nagrada preuzeta");
    expect(apiClient.post).toHaveBeenCalledWith("/challenges/weekly/c/claim");
  });

  it("isolates failed challenges and keeps cached content during a refresh", async () => {
    responses["/challenges/weekly"] = () => Promise.reject(new Error("offline"));
    client.setQueryData(keys.recommendations.weekly(), recommendations, { updatedAt: 1 });
    responses["/recommendations/weekly"] = () => new Promise(() => {});
    renderDashboard();
    expect(screen.getByText("Snaga")).toBeTruthy();
    expect(screen.getByText("Mobilnost")).toBeTruthy();
    await screen.findByText("Greška pri učitavanju izazova.");
    expect(screen.getByText("Tjedni cilj")).toBeTruthy();

    responses["/challenges/weekly"] = () => ({ challenges: [] });
    fireEvent.click(screen.getByRole("button", { name: "Pokušaj ponovno" }));
    await waitFor(() => expect(client.getQueryState(keys.challenges.weekly())?.status).toBe("success"));
    expect(get).toHaveBeenCalledTimes(6);
  });
});
