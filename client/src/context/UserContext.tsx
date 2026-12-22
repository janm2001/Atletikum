import { resetAnalytics } from "@/telemetry/analytics";
import { useState, useEffect, type ReactNode } from "react";
import type { User } from "../types/User/user";
import { UserContext } from "./UserContextCreate";
import { queryClient } from "../lib/queryClient";
import { STORAGE_KEYS } from "../constants/storageKeys";
import { apiClient } from "../utils/apiService";
import { keys } from "../lib/query-keys";
import { getMe } from "../api/users";

interface UserProviderProps {
  children: ReactNode;
}

export const UserProvider = ({ children }: UserProviderProps) => {
  const [authState, setAuthState] = useState<{
    user: User | null;
    token: string | null;
    unavailable?: boolean;
  }>(() => {
    const legacyToken = localStorage.getItem("token");
    const legacyUser = localStorage.getItem("user");
    if (legacyToken) {
      localStorage.setItem(STORAGE_KEYS.TOKEN, legacyToken);
      localStorage.removeItem("token");
    }
    if (legacyUser) {
      localStorage.setItem(STORAGE_KEYS.USER, legacyUser);
      localStorage.removeItem("user");
    }

    // Keep saved credentials on network errors, but verify permissions before
    // mounting protected routes. A cached profile cannot verify a session.
    return { user: null, token: localStorage.getItem(STORAGE_KEYS.TOKEN) };
  });
  const [retryCount, setRetryCount] = useState(0);

  const login = (userData: User, newToken: string) => {
    setAuthState({ user: userData, token: newToken });
    localStorage.setItem(STORAGE_KEYS.TOKEN, newToken);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userData));
  };

  const updateUser = (userData: User) => {
    setAuthState((prev) => ({ ...prev, user: userData, unavailable: false }));
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userData));
  };

  const logout = () => {
    resetAnalytics();
    setAuthState({ user: null, token: null });
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
    queryClient.clear();
  };

  useEffect(() => {
    if (!authState.token) {
      return;
    }

    let active = true;
    let refreshing = false;
    const isCurrent = () => active && localStorage.getItem(STORAGE_KEYS.TOKEN) === authState.token;
    const refresh = async () => {
      if (!active || refreshing) return;
      refreshing = true;
      try {
        const freshUser = await getMe();
        if (!isCurrent()) return;
        updateUser(freshUser);
        if (freshUser.role !== "admin") {
          queryClient.removeQueries({ queryKey: keys.adminUsers.all });
        }
      } catch {
        if (isCurrent()) {
          // A failed background refresh must not unmount an active workout.
          setAuthState((prev) => prev.user ? prev : { ...prev, unavailable: true });
        }
      } finally {
        refreshing = false;
      }
    };

    const interceptor = apiClient.interceptors.response.use(undefined, (error) => {
      if (error.response?.status === 401 && isCurrent() &&
          error.config?.headers?.Authorization === `Bearer ${authState.token}`) {
        logout();
      } else if (error.response?.status === 403 && error.config?.url !== "/users/me") {
        void refresh();
      }
      return Promise.reject(error);
    });
    const onReturn = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh();
    window.addEventListener("online", refresh);
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);

    return () => {
      active = false;
      apiClient.interceptors.response.eject(interceptor);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [authState.token, retryCount]);

  const loading = Boolean(authState.token) && !authState.user && !authState.unavailable;

  return (
    <UserContext.Provider
      value={{
        user: authState.user,
        token: authState.token,
        login,
        updateUser,
        logout,
        isAuthenticated: Boolean(authState.token && authState.user),
        sessionUnavailable: Boolean(authState.unavailable),
        retrySession: () => {
          setAuthState((prev) => ({ ...prev, unavailable: false }));
          setRetryCount((count) => count + 1);
        },
        loading,
      }}
    >
      {children}
    </UserContext.Provider>
  );
};
