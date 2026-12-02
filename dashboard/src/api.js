const API = import.meta.env.VITE_API_URL || "/api";

export async function request(path, options = {}) {
  const apikey = sessionStorage.getItem("aegis-api-key") || "";
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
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
