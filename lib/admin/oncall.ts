/** Incidents and the on-call rota, as integration-ecosystem answers them. */

export interface Incident {
  incident_id: string;
  partner_name: string;
  severity: string;
  title: string;
  description: string;
  status: "OPEN" | "INVESTIGATING" | "RESOLVED" | "CLOSED";
  created_at: string;
  owner?: string;
  resolution_note?: string;
  resolved_by?: string;
  resolved_at?: string;
}

export interface OnCallMessage {
  step: number;
  name: string;
  channel: Channel;
  status: string;
  detail?: string;
  created_at: string;
  sent_at?: string;
}

export interface IncidentPage {
  status: "PAGING" | "ACKNOWLEDGED";
  step: number;
  next_at?: string;
  messages: OnCallMessage[];
}

export type Channel = "SMS" | "EMAIL";

export interface Person {
  contact_id: string;
  name: string;
  phone?: string;
  email?: string;
  phone_confirmed_at?: string;
  email_confirmed_at?: string;
  version: number;
}

export interface Shift {
  shift_id: string;
  level: number;
  contact_id: string;
  starts_at: string;
  ends_at: string;
}

export interface OnCallSettings {
  enabled: boolean;
  team_name: string;
  page_severities: string[];
  ack_minutes: number;
  recovery_contact_id?: string;
  reason: string;
  version: number;
  updated_by?: string;
}

export interface OnCall {
  settings: OnCallSettings | null;
  contacts: Person[];
  shifts: Shift[];
  /** The next seven days without anybody at level 1. */
  gaps: { from: string; to: string }[];
  /** What can be sent on now. */
  channels: Channel[];
  last_run_at?: string;
  running: boolean;
}

export const CHANNEL_NAMES: Record<Channel, string> = { SMS: "Text", EMAIL: "Email" };

export const LEVELS: Record<string, string> = { "1": "1, told first", "2": "2, told next", "3": "3, told last" };

export const SEVERITIES: Record<string, string> = { P1: "P1, critical", P2: "P2, high", P3: "P3, medium", P4: "P4, low" };

export const INCIDENT_STATUS: Record<Incident["status"], string> = { OPEN: "Nobody has it", INVESTIGATING: "Being worked on", RESOLVED: "Resolved", CLOSED: "Closed" };

const MESSAGE_STATUS: Record<string, string> = {
  PENDING: "about to be sent",
  SENDING: "being sent",
  SENT: "sent",
  FAILED: "not sent",
  UNKNOWN: "not known whether it was sent",
};

/** "Sent" means it was taken: neither the carrier nor a mail server says it arrived. */
export const messageStatus = (m: OnCallMessage) => MESSAGE_STATUS[m.status] ?? m.status;

/**
 * One shift, repeated every `every` weeks, `times` more times. Repeats keep the
 * clock time, so a shift from 9:00 still starts at 9:00 after the clocks change.
 */
export function repeated(from: string, to: string, every: number, times: number): { starts_at: string; ends_at: string }[] {
  const later = (v: string, weeks: number) => {
    const d = new Date(v);
    d.setDate(d.getDate() + weeks * 7);
    return d.toISOString();
  };
  return Array.from({ length: times + 1 }, (_, i) => ({ starts_at: later(from, i * every), ends_at: later(to, i * every) }));
}

/** A date as a datetime-local field takes it, in the reader's own time. */
export function localInput(d: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}
