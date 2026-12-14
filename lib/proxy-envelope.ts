/**
 * `/api/proxy` answers with the upstream service's HTTP status and a JSON
 * envelope `{ status, ok, data }`. A non-2xx HTTP status therefore usually means
 * "the backend said no" (401, 404, 422 ...), not "the proxy is broken", so callers
 * must read the envelope instead of treating `!res.ok` as a transport failure.
 *
 * readProxyEnvelope parses that envelope whatever the HTTP status is, and throws
 * only when the response is not an envelope at all (the proxy route itself
 * crashed, a gateway in front of it answered, or the body is not JSON).
 */
export interface ProxyEnvelope<T = any> {
  status: number;
  ok: boolean;
  data: T;
}

export async function readProxyEnvelope<T = any>(res: Response): Promise<ProxyEnvelope<T>> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error(`Proxy returned a non-JSON response (HTTP ${res.status}).`);
  }
  if (
    body !== null &&
    typeof body === "object" &&
    typeof (body as ProxyEnvelope).status === "number" &&
    typeof (body as ProxyEnvelope).ok === "boolean"
  ) {
    return body as ProxyEnvelope<T>;
  }
  throw new Error(`Proxy returned an unexpected response (HTTP ${res.status}).`);
}
