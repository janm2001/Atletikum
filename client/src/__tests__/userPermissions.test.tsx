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
