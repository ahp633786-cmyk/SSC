import type { AuthTokens, ProblemDetails } from "@srp/contracts";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";

/**
 * The access token lives only in memory (never localStorage), so an XSS bug cannot
 * read a long-lived credential. The refresh token is an httpOnly cookie the browser
 * sends to /auth/refresh only.
 */
let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
let currentUser: AuthTokens["user"] | null = null;

export const session = {
  set(t: AuthTokens) { accessToken = t.accessToken; currentUser = t.user; },
  clear() { accessToken = null; currentUser = null; },
  get user() { return currentUser; },
};

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly problem: ProblemDetails) { super(problem.code); }
}

export const readCookie = (name: string) =>
  typeof document === "undefined" ? undefined : document.cookie.split("; ").find((c) => c.startsWith(`${name}=`))?.split("=")[1];

async function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const csrf = readCookie("__Host-srp_csrf") ?? readCookie("srp_csrf");
    const res = await fetch(`${API_URL}/auth/refresh`, { method: "POST", credentials: "include", headers: csrf ? { "X-CSRF-Token": csrf } : {} });
    if (!res.ok) { session.clear(); return false; }
    session.set((await res.json()) as AuthTokens);
    return true;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

/** Session ended (expired, logged out elsewhere, or suspended): go to login and come back afterwards. */
function sendToLogin() {
  if (typeof window === "undefined" || /\/login$/.test(window.location.pathname)) return;
  const prefix = window.location.pathname.startsWith("/hi/") ? "/hi" : "";
  window.location.assign(`${prefix}/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown; lang?: string } = {}, retry = true): Promise<T> {
  // After a page reload the access token is gone; get a new one first instead of failing once with 401.
  if (!accessToken && retry && !path.startsWith("/auth/") && (readCookie("__Host-srp_csrf") ?? readCookie("srp_csrf"))) await refresh();
  const headers = new Headers(init.headers);
  if (init.json !== undefined) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (init.lang) headers.set("Accept-Language", init.lang);
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
    credentials: "include",
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
  });
  if (res.status === 401 && retry && (await refresh())) return api<T>(path, init, false);
  if (res.status === 401 && !path.startsWith("/auth/")) sendToLogin();
  if (!res.ok) {
    const problem = (await res.json().catch(() => ({ code: "NETWORK", status: res.status, title: "Error", type: "about:blank" }))) as ProblemDetails;
    throw new ApiError(res.status, problem);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const formatINR = (paise: number, locale = "en") =>
  new Intl.NumberFormat(locale === "hi" ? "hi-IN" : "en-IN", { style: "currency", currency: "INR", maximumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100);
