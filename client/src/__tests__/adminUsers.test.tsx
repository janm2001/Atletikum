import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "@/i18n";
import AdminPanel from "@/pages/AdminPanel/AdminPanel";
import { apiClient } from "@/utils/apiService";
import { keys } from "@/lib/query-keys";

vi.mock("@/hooks/useUser", () => ({ useUser: () => ({ user: { _id: "me", role: "admin" } }) }));
vi.mock("@/components/Exercise/ExerciseTab", () => ({ default: () => null }));
vi.mock("@/components/Article/ArticlesTab", () => ({ default: () => null }));
vi.mock("@/components/Workouts/WorkoutTab", () => ({ default: () => null }));
vi.mock("@/components/AdminChallenges/ChallengeTemplateManager", () => ({ default: () => null }));
vi.mock("@/utils/apiService", () => ({
  apiClient: { get: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("@mantine/notifications", () => ({ notifications: { show: vi.fn() } }));

const users = [
  { _id: "me", username: "Ana", role: "admin", level: 8 },
  { _id: "other", username: "Marko", role: "user", level: 2, email: "marko@example.com" },
];

let client: QueryClient;

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(apiClient.get).mockResolvedValue({
    data: { data: { users, total: 25, matched: 25, page: 1, pages: 2 } },
  });
  render(
    <MantineProvider env="test">
      <QueryClientProvider client={client}>
        <AdminPanel />
      </QueryClientProvider>
    </MantineProvider>,
  );
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function openUsers() {
  fireEvent.click(screen.getByRole("tab", { name: "Korisnici" }));
  await screen.findByText("Marko");
}

it("loads on demand, hides self actions and resets pagination when filtering", async () => {
  expect(apiClient.get).not.toHaveBeenCalled();
  await openUsers();
  expect(screen.getByText("Registrirani korisnici (25)")).toBeTruthy();
  expect(screen.getByText("Vaš račun")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Obriši korisnika" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "2" }));
  await waitFor(() => expect(apiClient.get).toHaveBeenLastCalledWith("/admin/users", {
    params: { page: 2, search: "" },
  }));
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "admin" } });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "ana@" } });
  await waitFor(() => expect(apiClient.get).toHaveBeenLastCalledWith("/admin/users", {
    params: { page: 1, role: "admin", search: "ana@" },
  }));
});

it("confirms role changes before sending and refreshes the list and both leaderboards", async () => {
  const boards = [keys.leaderboard.all, keys.challenges.leaderboard({ week: 1 })];
  boards.forEach((key) => client.setQueryData(key, []));
  await openUsers();
  fireEvent.click(screen.getByRole("button", { name: "Promijeni ulogu" }));
  const modal = within(await screen.findByRole("dialog"));
  expect(modal.getByText("Marko")).toBeTruthy();
  expect(modal.getByText("Korisnik")).toBeTruthy();
  expect(modal.getByText("Administrator")).toBeTruthy();
  expect(apiClient.patch).not.toHaveBeenCalled();
  fireEvent.click(modal.getByRole("button", { name: "Postavi za administratora" }));
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(2));
  expect(apiClient.patch).toHaveBeenCalledWith("/admin/users/other/role", { role: "admin" });
  boards.forEach((key) => expect(client.getQueryState(key)?.isInvalidated).toBe(true));
});

it("enables permanent deletion only for an exact, case-sensitive username", async () => {
  await openUsers();
  fireEvent.click(screen.getByRole("button", { name: "Obriši korisnika" }));
  const modal = within(await screen.findByRole("dialog"));
  const button = modal.getByRole("button", { name: "Obriši korisnika" }) as HTMLButtonElement;
  const input = modal.getByRole("textbox");
  expect(button.disabled).toBe(true);
  fireEvent.change(input, { target: { value: "marko" } });
  fireEvent.click(button);
  expect(apiClient.delete).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "Marko" } });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith("/admin/users/other", {
    data: { username: "Marko" },
  }));
});
