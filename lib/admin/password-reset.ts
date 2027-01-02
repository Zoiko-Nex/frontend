import { signInPost as post } from "./sign-in-api";

/** identity-tenancy's rule for a password a person chooses. */
export const MIN_PASSWORD = 12;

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
