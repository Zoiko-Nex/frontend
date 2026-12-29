/** Messages to customers, as customer-account answers them. */

export interface MessageKind {
  kind: string;
  when: string;
  /** The facts the wording must give, each written {{field}}. */
  fields: string[];
  /** BILL_PDF: the bill goes with the email. */
  attachment?: string;
}

export interface MessageSender {
  brand_id: string;
  sender_name: string;
  reply_address: string;
  send_from_reply_address: boolean;
  locale: string;
  second_person_required: boolean;
  /** Missing until a code sent to the reply address was entered. */
  verified_at?: string;
  verified_by?: string;
  updated_by: string;
  reason: string;
  version: number;
}

export interface MessageText {
  subject: string;
  body: string;
}

export interface MessageWording extends MessageText {
  template_id: string;
  kind: string;
  locale: string;
  template_version: number;
  status: "DRAFT" | "APPROVED" | "REPLACED" | "REJECTED" | "WITHDRAWN";
  created_by: string;
  created_at: string;
  tested_by?: string;
  tested_at?: string;
  decided_by?: string;
  decided_at?: string;
  decision_note?: string;
}

export interface CustomerMessage {
  message_id: string;
  account_id: string;
  kind: string;
  /** ACCEPTED: the mail server took it. Nothing says it reached the customer. */
  status: "QUEUED" | "SENDING" | "ACCEPTED" | "FAILED" | "UNKNOWN" | "NOT_SENT";
  reason?: string;
  masked_recipient?: string;
  created_at: string;
  accepted_at?: string;
}

export interface CustomerMessageDetail extends CustomerMessage {
  text?: MessageText;
  tries: { outcome: string; reason?: string; masked_recipient?: string; resent_by?: string; resend_reason?: string; at: string }[] | null;
}
