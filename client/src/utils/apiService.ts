import axios from "axios";
import { resetAnalytics } from "@/telemetry/analytics";
import { reportApiFailure } from "@/telemetry/sentry";
import { STORAGE_KEYS } from "../constants/storageKeys";
import i18n from "../i18n";

const DEFAULT_API_BASE_URL = "http://localhost:5001/api/v1";
const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();

export const API_BASE_URL = (configuredApiBaseUrl || DEFAULT_API_BASE_URL).replace(
  /\/$/,
  "",
);
export const API_ORIGIN = new URL(API_BASE_URL).origin;

export const apiClient = axios.create({
    baseURL: API_BASE_URL,
    headers: {
        "Content-Type": "application/json",
    },
    paramsSerializer: { indexes: null },
    timeout: 10000,
});

apiClient.interceptors.request.use((config) => {
    const token = localStorage.getItem(STORAGE_KEYS.TOKEN);
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

apiClient.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.code !== "ERR_CANCELED" && (!error.response || error.response.status >= 500)) {
            reportApiFailure(error, error.config?.url, error.response?.status);
        }
        if (error.code === "ECONNABORTED" || error.code === "ERR_CANCELED") {
            return Promise.reject(new Error(i18n.t("errors.generic.timeout")));
        }
        if (error.response?.status === 401) {
            const token = localStorage.getItem(STORAGE_KEYS.TOKEN);
            if (token) {
                resetAnalytics();
                localStorage.removeItem(STORAGE_KEYS.TOKEN);
                localStorage.removeItem(STORAGE_KEYS.USER);
                window.location.href = "/login";
            }
        }
        return Promise.reject(error);
    },
);
