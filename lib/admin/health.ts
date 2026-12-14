import type { ServiceKey } from "./services";

/**
 * Backend health as the consoles show it.
 *
 * live:     /health answered 2xx.
 * degraded: the service (or the gateway in front of it) answered, but not 2xx.
 * down:     no answer at all (timeout, DNS, connection refused).
 *
 * The probing itself happens once, server-side, in app/api/health/route.ts and
 * is shared by every open console, so a page load no longer sends one request
 * per service.
 */
export type HealthState = "live" | "degraded" | "down";

export interface HealthSnapshot {
  /** When the server last probed the services (ISO 8601). */
  checked_at: string;
  services: Record<ServiceKey, HealthState>;
}

/** Browser-side: read the shared snapshot. Throws if the route itself fails. */
export async function fetchHealthSnapshot(signal?: AbortSignal): Promise<HealthSnapshot> {
  const res = await fetch("/api/health", { cache: "no-store", signal });
  if (!res.ok) throw new Error(`Health snapshot unavailable (HTTP ${res.status}).`);
  return (await res.json()) as HealthSnapshot;
}

/** How often consoles should ask for a fresh snapshot. The server caches for HEALTH_CACHE_MS. */
export const HEALTH_REFRESH_MS = 60_000;
export const HEALTH_CACHE_MS = 30_000;
