/** What a customer agreed to, as customer-account keeps it. */

import { DOCUMENTS, type Terms } from "./brand-setup";

export interface ConsentTerms { seller: string; documents: Record<string, Terms> }

export interface ConsentRecord {
  consent_id: string;
  topic: string;
  action: "AGREED" | "GIVEN" | "REFUSED";
  document_version?: string;
  document_url?: string;
  seller?: string;
  how: string;
  proof?: string;
  recorded_by: string;
  recorded_at: string;
}

export interface ConsentView {
  /** null: they could not be read. */
  terms: ConsentTerms | null;
  outstanding: string[];
  records: ConsentRecord[];
  /** What the customer asked to be written to in; "" is the brand's own. */
  language: string;
}

export const MARKETING: Record<string, string> = { MARKETING_EMAIL: "Offers by email", MARKETING_TEXT: "Offers by text", MARKETING_CALL: "Offers by phone call" };
export const TOPICS: Record<string, string> = { ...DOCUMENTS, ...MARKETING };
export const WAYS: Record<string, string> = { IN_PERSON: "In person", PHONE: "By phone", PAPER: "On paper", EMAIL: "By email" };
export const ANSWERS: Record<ConsentRecord["action"], string> = { AGREED: "Agreed", GIVEN: "Given", REFUSED: "Said no" };

/** What is typed about one conversation. `said`: topic to yes or no; a topic left out was not asked. */
export interface Said { how: string; proof: string; said: Record<string, boolean> }

export const nothingSaid: Said = { how: "IN_PERSON", proof: "", said: {} };

/** The server applies the same rule. */
export const needsProof = (s: Said) =>
  Object.entries(s.said).some(([topic, yes]) => yes && topic !== "PRIVACY_NOTICE" && (s.how !== "IN_PERSON" || topic === "MARKETING_TEXT" || topic === "MARKETING_CALL"));

export const proofMissing = (s: Said) => needsProof(s) && !s.proof.trim();

/** The body for the server, or null when there is nothing to record. */
export function consentBody(s: Said, terms: ConsentTerms | null | undefined) {
  const choices = Object.entries(s.said).flatMap(([topic, yes]) => {
    if (topic in MARKETING) return [{ topic, action: yes ? "AGREED" : "REFUSED" }];
    const version = terms?.documents[topic]?.version;
    return yes && version ? [{ topic, action: topic === "PRIVACY_NOTICE" ? "GIVEN" : "AGREED", version }] : [];
  });
  return choices.length ? { how: s.how, proof: s.proof.trim(), choices } : null;
}
