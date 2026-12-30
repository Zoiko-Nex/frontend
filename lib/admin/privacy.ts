/** A customer's requests for a copy of their data or its erasure, as customer-account keeps them. */

export interface PrivacyRequest {
  request_id: string;
  customer_id: string;
  masked_name?: string;
  kind: "EXPORT" | "ERASE";
  status: "OPEN" | "CARRIER" | "DONE" | "REFUSED" | "WITHDRAWN";
  received_on: string;
  due_on: string;
  verified: boolean;
  exported_at?: string;
  export_missing?: string;
  erased_at?: string;
  refusal?: string;
  note?: string;
  closed_at?: string;
  closed_by?: string;
  created_by: string;
}

export interface LegalHold { hold_id: string; reason: string; placed_by: string; placed_at: string; lifted_at?: string; lifted_by?: string; lift_reason?: string }

export interface PrivacyView {
  requests: PrivacyRequest[];
  legal_holds: LegalHold[];
  second_person_required: boolean;
  /** This member of staff has just checked the customer's identity. */
  identity_checked: boolean;
  may_approve: boolean;
}

export interface DataCopy {
  request_id: string;
  made_at: string;
  sections: { title: string; columns: string[]; rows: string[][] }[];
  not_included: string[];
  missing: string[];
  newest_only: string[];
}

export const KINDS: Record<PrivacyRequest["kind"], string> = { EXPORT: "Copy of their data", ERASE: "Erase their details" };
export const REFUSALS: Record<string, string> = {
  NOT_VERIFIED: "We could not confirm who is asking",
  MUST_KEEP: "The law or an unpaid bill means we must keep the details",
  OTHER: "Another reason",
};

export const isWaiting = (r: PrivacyRequest) => r.status === "OPEN" || r.status === "CARRIER";

/** What the request waits for, or how it ended. */
export function standing(r: PrivacyRequest): string {
  if (r.status === "REFUSED") return `Refused. ${REFUSALS[r.refusal ?? ""] ?? ""}`;
  if (r.status === "WITHDRAWN") return "The customer took it back";
  if (r.status === "DONE") return r.kind === "EXPORT" ? "The customer has the copy" : "Erased";
  if (r.status === "CARRIER") return "Erased here. Now ask the carrier to erase its copy";
  if (!r.verified) return "Check the customer's identity first";
  if (r.kind === "ERASE") return "Ready to be approved and erased";
  if (!r.exported_at) return "Ready to make the copy";
  return r.export_missing ? `The last copy lacks: ${r.export_missing}. Make it again` : "The copy is made. Give it to the customer";
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const list = (title: string, items: string[]) => (items.length ? `<h2>${esc(title)}</h2><ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : "");

/** The copy as one page that opens in any browser and prints. Every value is escaped. */
export function copyPage(c: DataCopy): string {
  const tables = c.sections.map((s) => `<h2>${esc(s.title)}</h2>${s.rows.length === 0 ? "<p>Nothing.</p>"
    : `<table><tr>${s.columns.map((x) => `<th>${esc(x)}</th>`).join("")}</tr>${s.rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</table>`}`);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Your data</title><style>body{font:14px sans-serif;margin:2em;color:#1e293b}table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:4px 8px;text-align:left;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}h2{font-size:16px;margin-top:1.5em}</style></head><body><h1>Your data</h1><p>Made on ${esc(new Date(c.made_at).toUTCString())}. Reference ${esc(c.request_id)}.</p>${tables.join("")}${list("Could not be read", c.missing)}${list("Only the newest entries are shown for", c.newest_only)}${list("Not in this copy", c.not_included)}</body></html>`;
}
