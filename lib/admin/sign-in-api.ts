import { ApiException } from "./client";
import { readProxyEnvelope } from "@/lib/proxy-envelope";

/** The sign-in pages have no session, so these calls carry no token. */
export async function signInPost<T>(path: string, body: unknown, tenantId?: string): Promise<T> {
  let payload: { status: number; ok: boolean; data: unknown };
  try {
    const res = await fetch("/api/proxy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ port: 8080, method: "POST", path, body, headers: tenantId ? { "x-tenant-id": tenantId } : {} }),
    });
    payload = await readProxyEnvelope(res);
  } catch {
    throw new ApiException(502, { code: "SERVICE_UNREACHABLE", message: "ZoikoNex could not be reached. Please try again.", retryable: true });
  }
  if (!payload.ok) throw new ApiException(payload.status, (payload.data ?? {}) as { code?: string; message?: string });
  return payload.data as T;
}

/** What an authenticator app needs: a QR code link, and the same key in text. */
export interface Enrolment {
  secret: string;
  provisioning_uri: string;
  issuer: string;
  account: string;
}

export interface SignedIn {
  session_id: string;
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

/** Setting up a second factor before the first session. The token comes with 403 MFA_ENROLMENT_REQUIRED. */
export const beginSignInSetup = (token: string) =>
  signInPost<Enrolment>("/v1/sessions/mfa/enrol", { step_up_token: token });

export const confirmSignInSetup = (token: string, code: string) =>
  signInPost<SignedIn & { recovery_codes: string[] }>("/v1/sessions/mfa/activate", { step_up_token: token, code: code.trim() });
