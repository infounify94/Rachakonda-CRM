export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let refreshInFlight: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!refreshInFlight) {
    refreshInFlight = fetch("/api/v1/auth/refresh", {
      method: "POST",
      credentials: "include",
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

function isPublicPath(pathname: string): boolean {
  return pathname.startsWith("/login") || pathname.startsWith("/enquiry");
}

export async function apiFetch<T>(url: string, init?: RequestInit, _retried = false): Promise<T> {
  const isFormData = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const headers = new Headers(init?.headers);
  if (!isFormData && !headers.has("Content-Type") && init?.body) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: "include",
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const canTryRefresh =
      res.status === 401 &&
      !_retried &&
      typeof window !== "undefined" &&
      !url.includes("/api/v1/auth/") &&
      !isPublicPath(window.location.pathname);

    if (canTryRefresh) {
      const refreshed = await tryRefreshSession();
      if (refreshed) {
        return apiFetch<T>(url, init, true);
      }
    }

    if (
      res.status === 401 &&
      typeof window !== "undefined" &&
      !url.includes("/api/v1/auth/") &&
      !isPublicPath(window.location.pathname)
    ) {
      window.location.href = "/login";
    }
    if (
      res.status === 403 &&
      data?.error === "PASSWORD_CHANGE_REQUIRED" &&
      typeof window !== "undefined" &&
      !window.location.pathname.startsWith("/change-password")
    ) {
      window.location.href = "/change-password";
    }
    throw new ApiError(
      res.status,
      data?.error ?? "API_ERROR",
      data?.message ?? `Request failed (${res.status})`,
    );
  }

  return data as T;
}
