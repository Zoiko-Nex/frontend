/** Why an email to a customer has not gone. Any other reason shows as it is. */
const REASONS: Record<string, string> = {
  NO_VERIFIED_EMAIL: "the customer has no confirmed email address",
  NO_APPROVED_WORDING: "the brand has no approved wording",
  SENDER_NOT_READY: "the brand's sender is not set up",
  MAIL_SERVER_NOT_SET: "no mail server is set up",
  MAIL_SERVER_UNREACHABLE: "the mail server did not answer",
  NO_ANSWER_FROM_MAIL_SERVER: "the mail server stopped answering at the end",
  INTERRUPTED_WHILE_SENDING: "sending was interrupted",
  CONTACT_DETAILS_UNAVAILABLE: "the customer's contact details could not be read",
  CUSTOMER_ERASED: "the customer's details were erased",
  BILL_NOT_AVAILABLE: "the bill was cancelled",
  BILL_PDF_UNAVAILABLE: "the bill's PDF could not be read",
  UNDER_REVIEW: "the account is under review",
};

/** Queued or being sent. */
export const onItsWay = (status: string | undefined) => status === "QUEUED" || status === "SENDING";

export const mailReason = (reason: string | undefined) =>
  reason ? (REASONS[reason] ?? reason.toLowerCase().replace(/_/g, " ")) : "no reason was given";
