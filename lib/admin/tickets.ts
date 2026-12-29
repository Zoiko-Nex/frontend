/** Support tickets, as customer-account answers them. */

import { customerName } from "./envelope";

export type TicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING_CUSTOMER" | "SOLVED" | "CLOSED";

export interface Ticket {
  ticket_id: string;
  ticket_number: string;
  brand_id: string;
  customer_id?: string;
  masked_name?: string;
  order_id?: string;
  line_id?: string;
  line_label?: string;
  channel: string;
  category: string;
  priority: string;
  queue?: string;
  subject: string;
  status: TicketStatus;
  assignee?: string;
  /** Missing until the customer got an answer. An email that failed is not one. */
  answered_at?: string;
  answer_due_at?: string;
  solve_due_at?: string;
  answer_late: boolean;
  solve_late: boolean;
  waiting_since?: string;
  escalated_at?: string;
  created_by: string;
  created_at: string;
}

export interface TicketEntry {
  entry_id: string;
  kind: "CUSTOMER" | "NOTE" | "REPLY" | "ANSWER" | "CHANGE" | "ESCALATED";
  channel?: string;
  change?: string;
  body?: string;
  protected: boolean;
  /** Protected, and the identity check is not open: the words were not sent. */
  hidden: boolean;
  message_status?: string;
  message_reason?: string;
  removed_by?: string;
  removed_at?: string;
  created_by: string;
  created_at: string;
}

export interface TicketDetail extends Ticket {
  entries: TicketEntry[];
  checked_until?: string;
  can_manage: boolean;
  /** The person signed in has it. */
  mine: boolean;
}

export interface TicketSettings {
  queues: string[];
  targets: Record<string, { answer_minutes: number; solve_minutes: number }>;
  updated_by?: string;
  reason?: string;
  version: number;
}

export const CATEGORIES: Record<string, string> = {
  BILL: "Bill",
  PAYMENT: "Payment",
  SERVICE_PROBLEM: "Service does not work",
  SIM_OR_DEVICE: "SIM or phone",
  PLAN: "Plan",
  NUMBER_TRANSFER: "Moving a number",
  ORDER: "Order",
  FRAUD: "Fraud",
  PRIVACY: "Privacy",
  COMPLAINT: "Complaint",
  OTHER: "Something else",
};

export const CHANNELS: Record<string, string> = { PHONE: "Phone", EMAIL: "Email", CHAT: "Chat", WEBSITE: "Website", STORE: "Store", SOCIAL: "Social media", LETTER: "Letter" };

export const PRIORITIES: Record<string, string> = { URGENT: "Urgent", HIGH: "High", NORMAL: "Normal", LOW: "Low" };

export const STATUSES: Record<TicketStatus, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  WAITING_CUSTOMER: "Waiting for customer",
  SOLVED: "Solved",
  CLOSED: "Closed",
};

export const finished = (t: Ticket) => t.status === "SOLVED" || t.status === "CLOSED";

export const when = (v: string) => new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** The next target staff must meet, and whether it has passed. */
export function nextTarget(t: Ticket): { text: string; late: boolean } | null {
  if (finished(t)) return null;
  const answer = !t.answered_at && t.answer_due_at;
  if (!answer && t.waiting_since) return null; // the time stands still
  const due = answer || t.solve_due_at;
  return due ? { text: `${answer ? "Answer" : "Solve"} by ${when(due)}`, late: new Date(due).getTime() < Date.now() } : null;
}

export const customerOf = (t: Ticket) => (t.customer_id ? customerName({ id: t.customer_id, masked_name: t.masked_name }) : "Not linked");
