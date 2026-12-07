const API = import.meta.env.VITE_API_URL || "/api";

export async function request(path, options = {}) {
  const apikey = sessionStorage.getItem("aegis-api-key") || "";
  const token = sessionStorage.getItem("aegis-session-token") || "";
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(apikey ? { "X-API-Key": apikey } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || `Request failed (${response.status})`);
  }
  return response.json();
}
