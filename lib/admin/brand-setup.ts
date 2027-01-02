/** The companies, contacts and terms behind a brand, as identity-tenancy keeps them. */

export interface Company { legal_name: string; address: string; registration: string; proof: string }
export interface Contact { phone: string; email: string }
export interface Terms { version: string; url: string; effective_from: string }

export interface SetupContent {
  companies: Record<string, Company>;
  contacts: Record<string, Contact>;
  documents: Record<string, Terms>;
}

export interface SetupVersion {
  setup_id: string;
  version: number;
  status: "PROPOSED" | "APPROVED" | "REPLACED" | "REJECTED";
  content: SetupContent;
  reason: string;
  proposed_by: string;
  proposed_at: string;
  decided_by?: string;
  decided_at?: string;
  decision_note?: string;
}

export interface BrandSetupView {
  in_force: SetupVersion | null;
  proposed: SetupVersion | null;
  earlier: SetupVersion[];
  /** What the setup in force still lacks, as "company:SELLER". */
  missing: string[];
  rule: { second_person_required: boolean; reason?: string; updated_by?: string };
  /** Whether new sales wait for the setup, and what is not ready today. Left out by a backend without the switch. */
  selling?: { setup_required: boolean; not_ready: string[] };
}

export const ROLES: Record<string, { label: string; hint: string }> = {
  SELLER: { label: "Sells to the customer", hint: "The company in your customer terms and on the bill." },
  PROVIDER: { label: "Provides the phone service", hint: "The company registered with the telecom regulator." },
  MERCHANT: { label: "Takes the payments", hint: "The company that owns the card payment account." },
  CARRIER_CONTRACT: { label: "Signed with the carrier", hint: "It is not automatically the seller." },
  DATA_CONTROLLER: { label: "Responsible for personal data", hint: "The company named in the privacy notice." },
};

export const CONTACTS: Record<string, string> = { SUPPORT: "Customer support", BILLING: "Billing questions", LEGAL_NOTICES: "Legal notices", PRIVACY: "Privacy requests" };
export const DOCUMENTS: Record<string, string> = { TERMS: "Customer terms", PRIVACY_NOTICE: "Privacy notice", REFUND_POLICY: "Refund policy", ACCEPTABLE_USE: "Acceptable use" };

export const COMPANY_FIELDS: { key: keyof Company; label: string }[] = [
  { key: "legal_name", label: "Legal name" }, { key: "address", label: "Address" },
  { key: "registration", label: "Registration number (optional)" }, { key: "proof", label: "Signed document or register entry" },
];
export const CONTACT_FIELDS: { key: keyof Contact; label: string }[] = [{ key: "phone", label: "Phone" }, { key: "email", label: "Email" }];
export const TERMS_FIELDS: { key: keyof Terms; label: string; type?: string }[] = [
  { key: "version", label: "Version" }, { key: "url", label: "Web address (https)" }, { key: "effective_from", label: "Applies from", type: "date" },
];

export function missingName(item: string): string {
  const [group, key] = item.split(":");
  if (group === "company") return ROLES[key]?.label.toLowerCase() ?? key;
  return (group === "contact" ? CONTACTS : DOCUMENTS)[key]?.toLowerCase() ?? key;
}

/** One line per value, to show a version or what a change alters. */
export function lines(c: SetupContent): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (title: string, values: object) => { const text = Object.values(values).filter(Boolean).join(", "); if (text) out[title] = text; };
  for (const [k, v] of Object.entries(ROLES)) add(v.label, c.companies[k] ?? {});
  for (const [k, v] of Object.entries(CONTACTS)) add(v, c.contacts[k] ?? {});
  for (const [k, v] of Object.entries(DOCUMENTS)) add(v, c.documents[k] ?? {});
  return out;
}
