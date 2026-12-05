export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init, headers: init.body ? { "Content-Type": "application/json" } : undefined });
  const data = await response.json().catch(() => null);
  if (response.status === 401) window.location.assign("/login");
  if (!response.ok) {
    const message = response.status === 429 ? "Too many requests. Wait a minute, then try again." : data?.error ?? "Something went wrong. Try again.";
    throw new ApiError(message, response.status);
  }
  return data as T;
}
