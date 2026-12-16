import type {
  AddressSuggestion,
  AdminStats,
  AuditEvent,
  CourierProfile,
  NotificationItem,
  Order,
  ReviewInfo,
  RouteCalculation,
  Tariff,
  TrackingData,
  User,
} from "./types";

const TOKEN_KEY = "ft_access_token";
const REFRESH_KEY = "ft_refresh_token";
const USER_KEY = "ft_current_user";

export const authStore = {
  getAccess(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  },
  getRefresh(): string | null {
    return localStorage.getItem(REFRESH_KEY);
  },
  getUser(): User | null {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as User;
    } catch {
      return null;
    }
  },
  setSession(user: User, access: string, refresh?: string): void {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    localStorage.setItem(TOKEN_KEY, access);
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
  },
  updateUser(user: User): void {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USER_KEY);
  },
};

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;
  constructor(message: string, status: number, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

let refreshPromise: Promise<string | null> | null = null;

async function tryRefreshToken(): Promise<string | null> {
  const refresh = authStore.getRefresh();
  if (!refresh) return null;
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch("/api/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refresh }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { access_token?: string };
        if (data.access_token) {
          localStorage.setItem(TOKEN_KEY, data.access_token);
          return data.access_token;
        }
        return null;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  allowRetry = true
): Promise<T> {
  const headers = new Headers(options.headers || {});
  const isFormData = options.body instanceof FormData;
  if (!isFormData && !headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  const token = authStore.getAccess();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(path, { ...options, headers });

  if (response.status === 401 && allowRetry && path !== "/api/auth/login" && path !== "/api/auth/refresh") {
    const newAccess = await tryRefreshToken();
    if (newAccess) {
      headers.set("Authorization", `Bearer ${newAccess}`);
      return request<T>(path, { ...options, headers }, false);
    }
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      (payload as { error?: string }).error || `Ошибка сервера (${response.status})`,
      response.status,
      (payload as { fields?: Record<string, string> }).fields
    );
  }
  return payload as T;
}

export const api = {
  // Public
  getTariffs: () => request<{ tariffs: Tariff[] }>("/api/tariffs"),
  suggestAddresses: (q: string) =>
    request<{ suggestions: AddressSuggestion[] }>(`/api/maps/suggest?q=${encodeURIComponent(q)}`),
  calculateOrder: (body: Record<string, unknown>) =>
    request<RouteCalculation>("/api/orders/calculate", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  trackOrder: (track: string) =>
    request<TrackingData>(`/api/tracking/${encodeURIComponent(track.trim().toUpperCase())}`),

  // Auth
  login: (email: string, password: string) =>
    request<{ user: User; access_token: string; refresh_token: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (body: Record<string, unknown>) =>
    request<{ user: User; access_token: string; refresh_token: string }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getMe: () => request<{ user: User }>("/api/auth/me"),
  updateMe: (body: Record<string, unknown>) =>
    request<{ user: User }>("/api/auth/me", { method: "PATCH", body: JSON.stringify(body) }),
  deleteMe: () => request<{ message: string }>("/api/auth/me", { method: "DELETE" }),
  changePassword: (old_password: string, new_password: string) =>
    request<{ message: string }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ old_password, new_password }),
    }),
  requestPasswordReset: (email: string) =>
    request<{ message: string; demo_reset_token?: string }>("/api/auth/password-reset/request", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  confirmPasswordReset: (token: string, new_password: string) =>
    request<{ message: string }>("/api/auth/password-reset/confirm", {
      method: "POST",
      body: JSON.stringify({ token, new_password }),
    }),

  // Orders & Client Cabinet
  listOrders: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request<{ orders: Order[] }>(`/api/orders${qs ? `?${qs}` : ""}`);
  },
  createOrder: (body: Record<string, unknown>, idempotencyKey: string) =>
    request<{ order: Order; duplicate?: boolean; payment?: { payment_url?: string } }>("/api/orders", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(body),
    }),
  claimGuestOrder: (track_number: string, contact: string) =>
    request<{ order: Order }>("/api/orders/claim", {
      method: "POST",
      body: JSON.stringify({ track_number, contact }),
    }),
  getOrder: (id: number) =>
    request<{ order: Order; history: TrackingData["history"]; payments: Order["payments"]; review: ReviewInfo | null }>(
      `/api/orders/${id}`
    ),
  cancelOrder: (id: number, reason = "") =>
    request<{ order: Order }>(`/api/orders/${id}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  payOrder: (id: number, method = "card") =>
    request<{ payment: { external_id: string } }>(`/api/orders/${id}/pay`, {
      method: "POST",
      body: JSON.stringify({ method }),
    }),
  reviewOrder: (id: number, rating: number, comment: string) =>
    request<{ review: ReviewInfo }>(`/api/orders/${id}/review`, {
      method: "POST",
      body: JSON.stringify({ rating, comment }),
    }),
  getNotifications: () => request<{ notifications: NotificationItem[] }>("/api/orders/notifications"),

  // Courier
  courierAvailable: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request<{ orders: Order[] }>(`/api/courier/orders/available${qs ? `?${qs}` : ""}`);
  },
  courierMy: () =>
    request<{ profile: CourierProfile; orders: Order[]; reviews: ReviewInfo[] }>("/api/courier/orders/my"),
  courierUpdateProfile: (body: Record<string, unknown>) =>
    request<{ profile: CourierProfile }>("/api/courier/profile", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  courierTake: (id: number) =>
    request<{ order: Order }>(`/api/courier/orders/${id}/take`, { method: "POST" }),
  courierUpdateStatus: (id: number, status: string, comment = "") =>
    request<{ order: Order }>(`/api/courier/orders/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, comment }),
    }),
  courierUploadPhoto: (id: number, file: File) => {
    const fd = new FormData();
    fd.append("photo", file);
    return request<{ order: Order; delivery_photo: string }>(`/api/courier/orders/${id}/photo`, {
      method: "POST",
      body: fd,
    });
  },

  // Admin
  adminStats: () => request<AdminStats>("/api/admin/stats"),
  adminOrders: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request<{ orders: Order[] }>(`/api/admin/orders${qs ? `?${qs}` : ""}`);
  },
  adminUpdateOrder: (id: number, body: Record<string, unknown>) =>
    request<{ order: Order }>(`/api/orders/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  adminUsers: () => request<{ users: User[] }>("/api/admin/users"),
  adminCreateUser: (body: Record<string, unknown>) =>
    request<{ user: User }>("/api/admin/users", { method: "POST", body: JSON.stringify(body) }),
  adminUpdateUser: (id: number, body: Record<string, unknown>) =>
    request<{ user: User }>(`/api/admin/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  adminTariffs: () => request<{ tariffs: Tariff[] }>("/api/admin/tariffs"),
  adminCreateTariff: (body: Record<string, unknown>) =>
    request<{ tariff: Tariff }>("/api/admin/tariffs", { method: "POST", body: JSON.stringify(body) }),
  adminToggleTariff: (id: number, is_active: boolean) =>
    request<{ tariff: Tariff }>(`/api/admin/tariffs/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_active }),
    }),
  adminAudit: () => request<{ audit_logs: AuditEvent[] }>("/api/admin/audit"),
};
