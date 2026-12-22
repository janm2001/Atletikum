import { act, cleanup, fireEvent, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "@/constants/storageKeys";
import { UserProvider } from "@/context/UserContext";
import { useUser } from "@/hooks/useUser";
import { apiClient } from "@/utils/apiService";
import { queryClient } from "@/lib/queryClient";
import { keys } from "@/lib/query-keys";

const originalAdapter = apiClient.defaults.adapter;

afterEach(() => {
  cleanup();
  apiClient.defaults.adapter = originalAdapter;
  queryClient.clear();
  localStorage.clear();
});

function storedSession() {
  localStorage.setItem(STORAGE_KEYS.TOKEN, "test");
  localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify({ _id: "me", role: "admin" }));
  localStorage.setItem("atletikum_workout_draft_me:w", "saved draft");
}

it.each(["offline", "timeout", "503"])("keeps a %s startup recoverable without granting cached permissions", async (failure) => {
  storedSession();
  let online = false;
  apiClient.defaults.adapter = async (config) => {
    if (!online) {
      if (failure === "timeout") throw { config, code: "ECONNABORTED" };
      if (failure === "503") throw { config, response: { status: 503 } };
      throw { config, code: "ERR_NETWORK" };
    }
    return {
      config, headers: {}, status: 200, statusText: "OK",
      data: { data: { user: { _id: "me", role: "user" } } },
    };
  };
  const { result } = renderHook(useUser, { wrapper: UserProvider });
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.sessionUnavailable).toBe(true));
  expect(result.current.isAuthenticated).toBe(false);
  expect(result.current.user).toBeNull();
  expect(localStorage.getItem(STORAGE_KEYS.TOKEN)).toBe("test");
  expect(localStorage.getItem("atletikum_workout_draft_me:w")).toBe("saved draft");
  online = true;
  if (failure === "offline") fireEvent(window, new Event("online"));
  else act(() => result.current.retrySession());
  await waitFor(() => expect(result.current.user?.role).toBe("user"));
  expect(result.current.sessionUnavailable).toBe(false);
  expect(result.current.isAuthenticated).toBe(true);
});

it("clears the current session on a confirmed 401 and leaves the workout draft intact", async () => {
  storedSession();
  queryClient.setQueryData(keys.adminUsers.all, ["private"]);
  apiClient.defaults.adapter = async (config) => {
    throw { config, response: { status: 401 } };
  };
  const { result } = renderHook(useUser, { wrapper: UserProvider });
  await waitFor(() => expect(result.current.token).toBeNull());
  expect(result.current.sessionUnavailable).toBe(false);
  expect(localStorage.getItem(STORAGE_KEYS.TOKEN)).toBeNull();
  expect(queryClient.getQueryData(keys.adminUsers.all)).toBeUndefined();
  expect(localStorage.getItem("atletikum_workout_draft_me:w")).toBe("saved draft");
});

it("keeps verified screens mounted if a background refresh fails", async () => {
  storedSession();
  let count = 0;
  apiClient.defaults.adapter = async (config) => {
    if (++count > 1) throw { config, response: { status: 503 } };
    return {
      config, headers: {}, status: 200, statusText: "OK",
      data: { data: { user: { _id: "me", role: "user" } } },
    };
  };
  const { result } = renderHook(useUser, { wrapper: UserProvider });
  await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
  await act(async () => { fireEvent.focus(window); });
  expect(count).toBe(2);
  expect(result.current.sessionUnavailable).toBe(false);
  expect(result.current.isAuthenticated).toBe(true);
});

it("refreshes permissions on return and discards account data after losing access", async () => {
  localStorage.setItem(STORAGE_KEYS.TOKEN, "test");
  localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify({ _id: "me", role: "user" }));
  let role = "user";
  const adapter = vi.fn(async (config) => {
    if (config.url !== "/users/me") throw { config, response: { status: 403 } };
    return {
      config, headers: {}, status: 200, statusText: "OK",
      data: { data: { user: { _id: "me", role } } },
    };
  });
  apiClient.defaults.adapter = adapter;
  const { result } = renderHook(useUser, { wrapper: UserProvider });
  await waitFor(() => expect(adapter).toHaveBeenCalledTimes(1));
  role = "admin";
  fireEvent.focus(window);
  await waitFor(() => expect(result.current.user?.role).toBe("admin"));
  queryClient.setQueryData(keys.adminUsers.all, ["private"]);
  role = "user";
  await act(async () => {
    await expect(apiClient.get("/admin/users")).rejects.toMatchObject({ response: { status: 403 } });
  });
  await waitFor(() => expect(result.current.user?.role).toBe("user"));
  expect(queryClient.getQueryData(keys.adminUsers.all)).toBeUndefined();
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.USER)!).role).toBe("user");
});
