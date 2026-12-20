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

    const storedToken = localStorage.getItem(STORAGE_KEYS.TOKEN);
    const storedUser = localStorage.getItem(STORAGE_KEYS.USER);

    if (storedToken && storedUser) {
      try {
        return {
          user: JSON.parse(storedUser) as User,
          token: storedToken,
        };
      } catch {
        localStorage.removeItem(STORAGE_KEYS.USER);
        localStorage.removeItem(STORAGE_KEYS.TOKEN);
      }
    }

    return { user: null, token: null };
  });

  const login = (userData: User, newToken: string) => {
    setAuthState({ user: userData, token: newToken });
    localStorage.setItem(STORAGE_KEYS.TOKEN, newToken);
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(userData));
  };

  const updateUser = (userData: User) => {
    setAuthState((prev) => ({ ...prev, user: userData }));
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
    const refresh = async (initial = false) => {
      if (!active || refreshing) return;
      refreshing = true;
      try {
        const freshUser = await getMe();
        if (!active || localStorage.getItem(STORAGE_KEYS.TOKEN) !== authState.token) return;
        updateUser(freshUser);
        if (freshUser.role !== "admin") {
          queryClient.removeQueries({ queryKey: keys.adminUsers.all });
        }
      } catch {
        // Keep the existing startup check. The API interceptor handles later 401s.
        if (initial && active && localStorage.getItem(STORAGE_KEYS.TOKEN) === authState.token) {
          logout();
        }
      } finally {
        refreshing = false;
      }
    };

    const interceptor = apiClient.interceptors.response.use(undefined, (error) => {
      if (error.response?.status === 403 && error.config?.url !== "/users/me") {
        void refresh();
      }
      return Promise.reject(error);
    });
    const onReturn = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    void refresh(true);
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);

    return () => {
      active = false;
      apiClient.interceptors.response.eject(interceptor);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [authState.token]);

  const loading = Boolean(authState.token) && authState.user === null;

  return (
    <UserContext.Provider
      value={{
        user: authState.user,
        token: authState.token,
        login,
        updateUser,
        logout,
        isAuthenticated: !!authState.token,
        loading,
      }}
    >
      {children}
    </UserContext.Provider>
  );
};
