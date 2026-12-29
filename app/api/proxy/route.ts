import { NextRequest, NextResponse } from "next/server";
import { PORT_TO_LIVE_URL, SERVICES, type ServiceDef } from "@/lib/admin/services";

// Only the known backend services can be reached through this proxy. The port →
// env var / deployed host mapping comes from lib/admin/services.ts so the browser
// client and this proxy cannot disagree about which host serves a port.
const SERVICES_BY_PORT = new Map<number, ServiceDef>(
  Object.values(SERVICES as Record<string, ServiceDef>).map((svc) => [svc.port, svc]),
);

const BLOCKED_HEADERS = new Set(["connection", "content-length", "cookie", "host", "origin", "referer"]);

// Statuses that cannot carry a body (the envelope is always sent) become 200;
// the real code is still in the envelope.
function httpStatusFor(upstreamStatus: number): number {
  if ([101, 204, 205, 304].includes(upstreamStatus)) return 200;
  if (upstreamStatus < 200 || upstreamStatus > 599) return 502;
  return upstreamStatus;
}

function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url);
}

export async function POST(req: NextRequest) {
  let method = "UNKNOWN";
  let baseUrl = "UNKNOWN";
  let path = "UNKNOWN";
  try {
    const payload = await req.json();
    let port = Number(payload.port);
    method = String(payload.method || "GET").toUpperCase();
    path = String(payload.path || "/");

    // Auto-route based on path to perfectly integrate all APIs using the deployed links
    if (port === 8080 || !port) {
      if (path.startsWith('/v1/customers')) port = 8081;
      else if (path.startsWith('/v1/products') || path.startsWith('/v1/offers') || path.startsWith('/v1/catalog')) port = 8082;
      else if (path.startsWith('/v1/orders')) port = 8083;
      else if (path.startsWith('/v1/finance')) port = 8084;
      else if (path.startsWith('/v1/rating')) port = 8085;
      else if (path.startsWith('/v1/settlement')) port = 8086;
      else if (path.startsWith('/v1/assurance')) port = 8087;
      else if (path.startsWith('/v1/jurisdiction') || path.startsWith('/v1/tax')) port = 8089;
      else if (path.startsWith('/v1/fraud')) port = 8090;
      else if (path.startsWith('/v1/kyc')) port = 8091;
      else if (path.startsWith('/v1/billing') || path.startsWith('/v1/bill-cycles')) port = 8092;
      else if (path.startsWith('/v1/evidence')) port = 8093;
      else if (path.startsWith('/v1/usage')) port = 8094;
      else if (path.startsWith('/v1/dunning')) port = 8095;
      else if (path.startsWith('/v1/payments') || path.startsWith('/v1/payment-intents')) port = 8096;
      else if (path.startsWith('/v1/integration') || path.startsWith('/v1/connectors') || path.startsWith('/v1/activations') || path.startsWith('/v1/mappings') || path.startsWith('/v1/operations') || path.startsWith('/v1/doc-proposals') || path.startsWith('/v1/invocations') || path.startsWith('/v1/mft') || path.startsWith('/v1/quarantine') || path.startsWith('/v1/reconciliation') || path.startsWith('/v1/egress')) port = 8097;
      else if (path.startsWith('/v1/reporting')) port = 8098;
      else if (path.startsWith('/v1/demo-requests') || path.startsWith('/v1/contact-us') || path.startsWith('/v1/careers') || path.startsWith('/v1/press-media') || path.startsWith('/v1/terms-and-services')) port = 8099;
      else port = 8080;
    }

    // Unknown ports are refused; there is no fallback host.
    const svc = SERVICES_BY_PORT.get(port);
    const liveUrl = svc ? PORT_TO_LIVE_URL[svc.port] : undefined;
    baseUrl = (svc && process.env[svc.envVar]) || liveUrl || "";

    // A caller-supplied path is concatenated onto the resolved host below, so it is
    // constrained here. `//host` would otherwise read as protocol-relative and `..`
    // segments let a caller walk to endpoints the UI never intended to reach — the
    // host itself stays inside the allow-list either way, but neither is a shape any
    // legitimate caller sends.
    if (!baseUrl || !path.startsWith("/") || path.startsWith("//") || path.includes("..")) {
      return NextResponse.json(
        { status: 400, ok: false, data: { message: "Unknown service port or invalid path." } },
        { status: 400 },
      );
    }

    const headers = new Headers();
    Object.entries((payload.headers || {}) as Record<string, string>).forEach(([key, value]) => {
      if (value != null && !BLOCKED_HEADERS.has(key.toLowerCase())) headers.set(key, String(value));
    });

    const hasBody = payload.body !== undefined && method !== "GET" && method !== "HEAD";
    if (hasBody && !headers.has("content-type")) headers.set("content-type", "application/json");

    const serializedBody = hasBody ? JSON.stringify(payload.body) : undefined;

    let upstream: Response;
    try {
      upstream = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: serializedBody,
        cache: "no-store",
      });
    } catch (primaryErr) {
      // If .env.local points to localhost:<port> but the local Go service is not
      // running, automatically fall back to the deployed live URL for that port.
      if (liveUrl && baseUrl !== liveUrl && isLocalhostUrl(baseUrl)) {
        baseUrl = liveUrl;
        upstream = await fetch(`${baseUrl}${path}`, {
          method,
          headers,
          body: serializedBody,
          cache: "no-store",
        });
      } else {
        throw primaryErr;
      }
    }

    let data: unknown;
    if (upstream.ok && upstream.headers.get("content-type")?.startsWith("application/pdf")) {
      // A file cannot travel as text in the JSON envelope without being damaged.
      data = { content_base64: Buffer.from(await upstream.arrayBuffer()).toString("base64") };
    } else {
      const text = await upstream.text();
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = text;
      }
    }

    if (!upstream.ok) {
      console.error(`[Proxy Error] Upstream returned non-OK status: ${upstream.status} for ${method} ${baseUrl}${path}. Response:`, data);
    }

    // The HTTP status is the upstream one, so browser tools, monitoring and tests
    // see backend failures. The body keeps the { status, ok, data } envelope;
    // callers read it with readProxyEnvelope (lib/proxy-envelope.ts).
    return NextResponse.json({ status: upstream.status, ok: upstream.ok, data }, { status: httpStatusFor(upstream.status) });
  } catch (error) {
    console.error(`[Proxy Exception] Failed to fetch upstream ${method} ${baseUrl}${path}:`, error);
    return NextResponse.json({
      status: 502,
      ok: false,
      data: { message: error instanceof Error ? error.message : "Proxy request failed." },
    }, { status: 502 });
  }
}
