/**
 * FastTrack REST API client.
 * Взаимодействие с сервером осуществляется строго через JSON REST API и заголовок Authorization: Bearer.
 */
const Api = (() => {
  const TOKEN_KEY = "ft_access_token";
  const REFRESH_KEY = "ft_refresh_token";
  const USER_KEY = "ft_user";

  function getAccessToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function getRefreshToken() {
    return localStorage.getItem(REFRESH_KEY);
  }

  function getCurrentUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setSession(data) {
    if (data.access_token) localStorage.setItem(TOKEN_KEY, data.access_token);
    if (data.refresh_token) localStorage.setItem(REFRESH_KEY, data.refresh_token);
    if (data.user) localStorage.setItem(USER_KEY, JSON.stringify(data.user));
  }

  function clearSession() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USER_KEY);
  }

  async function tryRefresh() {
    const refresh = getRefreshToken();
    if (!refresh) return false;
    try {
      const resp = await fetch("/api/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (!resp.ok) return false;
      const data = await resp.json();
      if (data.access_token) {
        localStorage.setItem(TOKEN_KEY, data.access_token);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  async function request(method, url, body = null, extraHeaders = {}, allowRetry = true) {
    const headers = { ...extraHeaders };
    if (body !== null) {
      headers["Content-Type"] = "application/json";
    }
    const token = getAccessToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const resp = await fetch(url, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });

    if (resp.status === 401 && allowRetry && getRefreshToken()) {
      const refreshed = await tryRefresh();
      if (refreshed) {
        return request(method, url, body, extraHeaders, false);
      }
      clearSession();
    }

    let payload = {};
    try {
      payload = await resp.json();
    } catch {
      payload = { error: "Некорректный ответ сервера" };
    }

    if (!resp.ok) {
      const err = new Error(payload.error || `Ошибка HTTP ${resp.status}`);
      err.status = resp.status;
      err.fields = payload.fields || null;
      throw err;
    }
    return payload;
  }

  return {
    getCurrentUser,
    setSession,
    clearSession,
    get: (url) => request("GET", url),
    post: (url, body, headers = {}) => request("POST", url, body, headers),
    patch: (url, body) => request("PATCH", url, body),
    del: (url) => request("DELETE", url),
  };
})();
