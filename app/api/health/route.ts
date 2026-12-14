import { NextResponse } from "next/server";
import { SERVICES, serviceBaseUrl, type ServiceDef, type ServiceKey } from "@/lib/admin/services";
import { HEALTH_CACHE_MS, type HealthSnapshot, type HealthState } from "@/lib/admin/health";

/**
 * One shared health snapshot for every open console.
 *
 * The consoles used to probe each service's /health from every browser tab on
 * every page load and again on a timer. This route probes them once, keeps the
 * result for HEALTH_CACHE_MS, and lets concurrent requests wait on the same
 * probe instead of starting their own. The cache is per server instance.
 */

const PROBE_TIMEOUT_MS = 4_000;

let cached: { at: number; snapshot: HealthSnapshot } | null = null;
let inflight: Promise<HealthSnapshot> | null = null;

async function probe(svc: ServiceDef): Promise<HealthState> {
  try {
    const res = await fetch(`${serviceBaseUrl(svc)}/health`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return res.ok ? "live" : "degraded";
  } catch {
    return "down";
  }
}

async function probeAll(): Promise<HealthSnapshot> {
  const entries = await Promise.all(
    (Object.entries(SERVICES) as [ServiceKey, ServiceDef][]).map(
      async ([key, svc]) => [key, await probe(svc)] as const,
    ),
  );
  return {
    checked_at: new Date().toISOString(),
    services: Object.fromEntries(entries) as Record<ServiceKey, HealthState>,
  };
}

export async function GET() {
  if (!cached || Date.now() - cached.at >= HEALTH_CACHE_MS) {
    if (!inflight) {
      inflight = probeAll()
        .then((snapshot) => {
          cached = { at: Date.now(), snapshot };
          return snapshot;
        })
        .finally(() => {
          inflight = null;
        });
    }
    await inflight;
  }

  return NextResponse.json(cached!.snapshot, { headers: { "cache-control": "no-store" } });
}
