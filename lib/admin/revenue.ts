/**
 * Write-offs, refunds, bank reversals, refund terms and fees, as billing-invoice
 * answers them (services/billing-invoice/API.INTEGRATION.md). Amounts are integer
 * minor units.
 */

export interface BillBalance {
  invoice_id: string;
  invoice_number: string;
  brand_id: string;
  currency_code: string;
  due_minor_units: number;
  paid_minor_units: number;
  written_off_minor_units: number;
  owed_minor_units: number;
  payment_status: string;
  /** null: disputes could not be checked. */
  disputed: boolean | null;
}

export interface WriteOff {
  write_off_id: string;
  invoice_id: string;
  invoice_number: string;
  amount_minor_units: number;
  currency_code: string;
  reason: string;
  accounting_date: string;
  corrects_write_off_id?: string;
  status: "PENDING" | "POSTED" | "REJECTED";
  approval_mode: string;
  requested_by: string;
  decided_by?: string;
  decided_at?: string;
  decision_note?: string;
  evidence_id?: string;
  created_at: string;
}

export interface WriteOffSettings {
  /** Empty until the tenant chooses: nobody may write off a bill. */
  approval_mode: "" | "SINGLE_AUTHORIZED" | "DUAL_CONTROL";
  super_admin_allowed: boolean;
  super_admin_until?: string;
}

export interface BillRefund {
  bill_refund_id: string;
  invoice_id: string;
  invoice_number: string;
  payment_id: string;
  case: string;
  allowed_minor_units: number;
  amount_minor_units: number;
  currency_code: string;
  reason: string;
  proof?: string;
  exception_reason?: string;
  status: "PENDING" | "APPROVED" | "PAID" | "FAILED" | "REJECTED";
  status_note?: string;
  requested_by: string;
  decided_by?: string;
  decision_note?: string;
  created_at: string;
}

export interface RefundQuote {
  allowed_minor_units: number;
  currency_code: string;
  proof_required: boolean;
  policy_version?: number;
  disclosure?: string;
  payments: { payment_id: string; amount_minor_units: number; refundable_minor_units: number; paid_at: string }[];
}

export interface Reversal {
  reversal_id: string;
  invoice_number: string;
  reference: string;
  amount_minor_units: number;
  currency_code: string;
  reported_at: string;
  status: string;
  bill?: string;
  discount_month?: string;
  reason?: string;
  decided_by?: string;
}

export interface RefundRule {
  case: string;
  product_ids?: string[];
  pays: string;
  percent_bps?: number;
  within_days?: number;
  proof_required?: boolean;
}

export interface RefundPolicy {
  policy_id: string;
  policy_version: number;
  effective_from: string;
  rules: RefundRule[];
  disclosure: string;
  terms_reference: string;
  second_person_required: boolean;
  published_by: string;
  reason: string;
  withdrawn_at?: string;
  withdrawn_reason?: string;
  created_at: string;
}

export interface SignOff {
  by: string;
  on: string;
  reference: string;
}

export interface LegalReview {
  jurisdiction_code: string;
  by: string;
  on: string;
  source: string;
  valid_until: string;
  max_minor_units?: number;
}

export interface FeeTerms {
  product_ids?: string[];
  amount_minor_units?: number;
  percent_bps?: number;
  max_minor_units?: number;
  currency_code?: string;
  grace_days?: number;
  refundable?: boolean;
  label: string;
  disclosure: string;
  terms_reference: string;
  seller_legal_name?: string;
  tax_category?: string;
  commercial_sign_off: SignOff;
  finance_sign_off: SignOff;
  legal_reviews?: LegalReview[];
}

export interface FeeRule extends FeeTerms {
  fee_rule_id: string;
  fee_type: string;
  rule_version: number;
  kind: "CHARGE" | "PROMISED_FREE";
  effective_from: string;
  status: "DRAFT" | "REVIEW" | "PUBLISHED" | "SUSPENDED" | "RETIRED";
  created_by: string;
  published_by?: string;
  status_reason?: string;
}

export interface FeeCharge {
  fee_charge_id: string;
  fee_type: string;
  account_id: string;
  label: string;
  amount_minor_units: number;
  tax_minor_units: number;
  currency_code: string;
  status: "PENDING" | "BILLED" | "WAIVED";
  occurred_at: string;
  waived_reason?: string;
}

/** Each refund case in the words staff use. The keys are billing's own. */
export const REFUND_CASES: Record<string, string> = {
  NO_SERVICE: "Service was never provided",
  PART_SERVICE: "Service stopped part way",
  ACTIVATION_FAILED: "Activation failed",
  CANCELLED: "Customer cancelled",
  GUARANTEE: "Money-back guarantee",
  OTHER: "Another reason",
};

export const REFUND_PAYS: Record<string, string> = {
  FULL: "All of it",
  UNUSED_DAYS: "The unused days",
  PERCENT: "A percentage",
  NONE: "Nothing",
};

export const FEE_TYPES: Record<string, string> = {
  ACTIVATION: "Activation",
  SIM_CARD: "SIM card",
  STANDARD_DELIVERY: "Standard delivery",
  EXPRESS_DELIVERY: "Express delivery",
  LATE_PAYMENT: "Late payment",
  REACTIVATION: "Reactivation",
  SIM_REPLACEMENT: "SIM replacement",
  RESTOCKING: "Restocking",
};

/** Who a brand's bills come from. */
export interface BillDetailsVersion {
  details_id: string;
  details_version: number;
  brand_name: string;
  legal_name: string;
  address: string;
  support_phone: string;
  support_email: string;
  website: string;
  note: string;
  /** A PNG in base64, or null. */
  logo: string | null;
  published_by: string;
  reason: string;
  created_at: string;
}

/** How a brand is billed monthly. */
export interface BillingSettings {
  brand_id: string;
  timezone: string;
  enabled: boolean;
  auto_issue: boolean;
  approved_by: string;
  reason: string;
}

export interface SignupQuote {
  plan_name: string;
  currency_code: string;
  monthly_minor_units: number;
  due_now_minor_units: number;
  days_charged: number;
  days_in_month: number;
  next_bill_on: string;
}

export interface Offer {
  promotion_id: string;
  brand_id: string;
  code: string;
  promotion_version: number;
  name: string;
  percent_bps: number;
  max_paid_cycles: number;
  product_ids: string[];
  combinable: boolean;
  enrol_from: string;
  enrol_until: string;
  terms_reference: string;
  status: "DRAFT" | "ACTIVE" | "CLOSED";
  approved_by?: string;
  created_by: string;
}

/** One line's running plan. `offers` comes only when the plan is read alone. */
export interface LinePlan {
  subscription_id: string;
  brand_id: string;
  account_id: string;
  line_reference: string;
  product_id: string;
  plan_name: string;
  amount_minor_units: number;
  currency_code: string;
  status: "ACTIVE" | "SUSPENDED" | "CANCELLED";
  status_reason?: string;
  started_on: string;
  next_bill_on: string;
  cancelled_at?: string;
  offers?: { enrolment_id: string; promotion: Offer; status: string; end_reason?: string; paid_cycles: number; unpaid_cycles: number }[];
}

export interface BillRun {
  bill_run_id: string;
  period_start: string;
  status: "PREPARING" | "NEEDS_ATTENTION" | "READY" | "ISSUED";
  approved_by?: string;
  approved_at?: string;
  invoices: number;
  failed: number;
  items?: { account_id: string; currency_code: string; invoice_id?: string; invoice_number?: string; invoice_status?: string; total_minor_units: number; error?: string; email_status?: string; email_reason?: string }[];
}

/** How a brand follows an unpaid bill. Days count from the day it became late. */
export interface MissedPaymentSettings {
  brand_id: string;
  timezone: string;
  enabled: boolean;
  starts_on?: string;
  warn_day: number;
  retry_days: number[];
  suspend_day: number;
  cancel_day: number;
  approved_by: string;
  reason: string;
  /** false: the server lacks what the schedule needs, so it cannot run. */
  ready: boolean;
}

export interface MissedPaymentStep {
  step_id: string;
  kind: "RETRY" | "SUSPEND" | "CANCEL" | "RESTORE";
  due_on: string;
  status: "TO_DO" | "STARTED" | "DONE" | "NOT_MADE" | "DROPPED";
  note?: string;
  carrier_reference?: string;
  started_by?: string;
  done_by?: string;
  done_at?: string;
  notice?: { status: string; reason?: string };
}

export interface MissedPayment {
  missed_payment_id: string;
  invoice_number: string;
  account_id: string;
  outstanding_minor_units: number;
  currency_code: string;
  plans: { subscription_id: string; line_reference: string; plan_name: string; status: string }[] | null;
  day_zero: string;
  warn_day: number;
  status: "OPEN" | "SUSPENDED" | "CANCELLED" | "CLOSED";
  hold: "" | "DISPUTE" | "UNDER_REVIEW" | "CHECK_FAILED";
  warning: { status: string; reason?: string; warned_on?: string; warned_by?: string; warned_how?: string };
  late_fee: { reason?: string; fee_charge_id?: string; amount_minor_units?: number };
  suspend_on?: string;
  suspended_on?: string;
  cancel_on?: string;
  paid_at?: string;
  closed_at?: string;
  steps: MissedPaymentStep[];
}
