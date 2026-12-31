/** The public fraud report form, and the reports made with it. */

import { ApiException } from "./client";
import { SERVICES, serviceBaseUrl } from "./services";

export const KINDS: Record<string, string> = {
  SIM_CHANGE: "My number was moved to another SIM card",
  PORT_OUT: "My number was moved to another company",
  ACCOUNT_ACCESS: "Somebody got into my account",
  PAYMENT: "There is a payment I did not make",
  IDENTITY: "Somebody opened an account in my name",
};

/** Kinds that need the number they are about. */
export const needsLine = (kind: string) => kind === "SIM_CHANGE" || kind === "PORT_OUT";

export interface PublicForm {
  brand_name: string;
  help_phone?: string;
  help_email?: string;
  accepting: boolean;
}

export interface Submission {
  submission_id: string;
  kind: string;
  name: string;
  phone: string;
  email: string;
  line: string;
  happened_on: string;
  details: string;
  documents_wanted: boolean;
}

export interface ReportForm {
  form_id: string;
  brand_id: string;
  brand_name: string;
  help_phone: string;
  help_email: string;
  enabled: boolean;
}

export interface FraudReport {
  reference: string;
  brand_name: string;
  kind: string;
  happened_on?: string;
  documents_wanted: boolean;
  documents_given_at?: string;
  created_at: string;
}

export interface ReportContact { name: string; phone?: string; email?: string; line?: string }

/**
 * Called from the browser itself, not through /api/proxy: the service limits
 * reports by the sender's address, and through the proxy all would share one.
 */
async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${serviceBaseUrl(SERVICES.fraud)}/v1/public/fraud-report-forms/${path}`, body === undefined
      ? { cache: "no-store" }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new ApiException(502, { code: "SERVICE_UNREACHABLE", message: "We could not be reached. Check your connection and try again.", retryable: true });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiException(res.status, data?.error ?? data ?? { message: "Something went wrong. Please try again." });
  return data as T;
}

export const readPublicForm = (form: string) => call<PublicForm>(encodeURIComponent(form));
export const sendReport = (form: string, s: Submission) => call<{ reference: string }>(`${encodeURIComponent(form)}/reports`, s);
