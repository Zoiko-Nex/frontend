import { ApiException } from "./client";
import { readProxyEnvelope } from "@/lib/proxy-envelope";

/** identity-tenancy's rule for a password a person chooses. */
export const MIN_PASSWORD = 12;

/** The sign-in pages have no session, so these calls carry no token. */
async function post<T>(path: string, body: unknown, tenantId?: string): Promise<T> {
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

/** Asks for a link. The answer never says whether the account exists. */
export const requestPasswordLink = (tenantId: string, email: string) =>
  post<{ status: string }>("/v1/password-resets", { email: email.trim() }, tenantId);

export interface PasswordLink {
  email: string;
  needs_code: boolean;
  /** The person signs in at the super-admin console, not a workspace. */
  platform: boolean;
}

export const checkPasswordLink = (token: string) => post<PasswordLink>("/v1/password-resets/check", { token });

export const setPassword = (token: string, password: string, code: string) =>
  post<{ status: string; platform: boolean }>("/v1/password-resets/confirm", { token, password, mfa_code: code.trim() });

/** Shown after asking, whatever the outcome. */
export const LINK_ON_ITS_WAY =
  "If there is an account with this email, a link to choose a new password is on its way. It works once, for 30 minutes. Check your spam folder too.";
