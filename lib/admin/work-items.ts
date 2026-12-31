/**
 * What waits for the person signed in, read from the queues that own it. An
 * item is gone when its work is done, so nothing here can be out of date.
 *
 * Safe Connections is left out on purpose: those cases may not appear in a
 * general list. This does not replace on-call paging either.
 */

import { api } from "./client";
import { listOf } from "./envelope";
import { today } from "./dates";
import type { BrandSetupView } from "./brand-setup";
import type { MessageSender, MessageWording } from "./messages";
import type { Incident } from "./oncall";
import { canAccessDomain, mayDo, RECORD_WORK, type Me } from "./permissions";
import { KINDS, type PrivacyRequest } from "./privacy";
import type { BillRefund, BillRun, FeeRule, Offer, WriteOff } from "./revenue";
import { CATEGORIES, nextTarget, type Ticket } from "./tickets";

export type Urgency = "urgent" | "soon" | "normal";

export interface WorkItem {
  /** `kind:id` or `kind:id:state`. A new state is a new item, so it is unread again. No personal details. */
  key: string;
  urgency: Urgency;
  title: string;
  detail?: string;
  since?: string;
  /** The screen that shows it. */
  tab: string;
  /** Someone else wrote or asked for it, and it waits for a yes or no. */
  approval?: boolean;
}

export interface WorkSource {
  id: string;
  /** Named when it could not be read. */
  label: string;
  everySeconds: number;
  read: () => Promise<WorkItem[]>;
}

const MINUTE = 60;
const NEWEST = 100;
const words = (v: string) => { const s = v.replace(/_/g, " ").toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

function ticketItem(t: Ticket, whose: "mine" | "nobody" | "escalated"): WorkItem {
  const target = nextTarget(t);
  const late = !!t.escalated_at || !!target?.late;
  const standing = { mine: "It is yours", nobody: "Nobody has it", escalated: "Escalated" }[whose];
  return {
    key: `ticket:${t.ticket_id}:${late ? "late" : whose}`,
    urgency: late ? "urgent" : t.priority === "URGENT" || t.priority === "HIGH" ? "soon" : "normal",
    title: `Ticket ${t.ticket_number}: ${CATEGORIES[t.category] ?? words(t.category)}`,
    detail: [standing, target && `${target.text}${target.late ? ", late" : ""}`].filter(Boolean).join(". "),
    since: t.created_at,
    tab: "SupportTickets",
  };
}

function privacyItem(r: PrivacyRequest): WorkItem {
  const late = r.due_on < today();
  const soon = r.due_on <= inDays(7);
  return {
    key: `privacy:${r.request_id}:${late ? "late" : soon ? "due" : "new"}`,
    urgency: late ? "urgent" : soon ? "soon" : "normal",
    title: `Privacy request: ${KINDS[r.kind].toLowerCase()}`,
    detail: `${late ? "Late, was due" : "Due"} ${r.due_on}`,
    since: r.received_on,
    tab: "CustomerManagement",
    approval: r.kind === "ERASE" && r.status === "OPEN" && r.verified,
  };
}

interface FraudCase { id: string; case_type: string; status: string; risk_level: string; detected_at: string }
interface Held { request_id: string; request_type: string; created_at: string }
interface KycCase { case_id: string; status: string; created_at: string }
interface Dispute { id: string; created_at: string }
interface Batch { batch_id: string; status: string; accepted_rows: number; created_at: string }
interface PlanInReview { id: string; product_name: string; status: string; created_at: string }

/** The queues this person works in. `brands` are the tenant's, for the queues kept per brand. */
export function workSources(me: Me, brands: string[]): WorkSource[] {
  const tickets = async (query: string, whose: "mine" | "nobody" | "escalated") =>
    listOf<Ticket>(await api.get("customer", `/v1/trouble-tickets?status=OPEN_ONLY&${query}&limit=${NEWEST}`), "trouble_tickets").map((t) => ticketItem(t, whose));
  const perBrand = async (read: (brand: string) => Promise<WorkItem[]>) => (await Promise.all(brands.map(read))).flat();
  const records = mayDo(me, RECORD_WORK);
  const all: (WorkSource & { show: boolean })[] = [
    {
      id: "incidents", label: "Incidents", everySeconds: MINUTE, show: canAccessDomain("integration", me),
      read: async () => listOf<Incident>(await api.get("integration", `/v1/incidents?status=OPEN&limit=${NEWEST}`), "incidents").map((i) => ({
        key: `incident:${i.incident_id}`, urgency: i.severity === "P1" || i.severity === "P2" ? "urgent" : "soon",
        title: `Incident ${i.severity}: ${i.title}`, detail: "Nobody has it", since: i.created_at, tab: "Incidents",
      })),
    },
    {
      id: "held", label: "Held number transfers and SIM changes", everySeconds: MINUTE, show: mayDo(me, "customer:line-protection:manage"),
      read: async () => listOf<Held>(await api.get("customer", `/v1/protection-requests?review_status=OPEN&page_size=${NEWEST}`), "data").map((h) => ({
        key: `held:${h.request_id}`, urgency: "urgent", title: `${words(h.request_type)} is held`, detail: "Release or refuse it", since: h.created_at, tab: "CustomerManagement",
      })),
    },
    { id: "tickets-mine", label: "Your tickets", everySeconds: 2 * MINUTE, show: mayDo(me, "customer:ticket:write"), read: () => tickets("assignee=me", "mine") },
    { id: "tickets-nobody", label: "Tickets nobody has", everySeconds: 2 * MINUTE, show: mayDo(me, "customer:ticket:write"), read: () => tickets("unassigned=true", "nobody") },
    { id: "tickets-escalated", label: "Escalated tickets", everySeconds: 2 * MINUTE, show: mayDo(me, "customer:ticket:manage"), read: () => tickets("escalated=true", "escalated") },
    {
      id: "fraud", label: "Fraud cases", everySeconds: 2 * MINUTE, show: mayDo(me, "fraud:write"),
      read: async () => (await Promise.all(["OPEN", "ESCALATED"].map(async (status) =>
        listOf<FraudCase>(await api.get("fraud", `/v1/fraud-cases?status=${status}&page_size=${NEWEST}`), "data")))).flat().map((c) => ({
        key: `fraud:${c.id}:${c.status.toLowerCase()}`,
        urgency: c.status === "ESCALATED" || c.risk_level === "CRITICAL" || c.risk_level === "HIGH" ? "urgent" : "soon",
        title: `Fraud case: ${words(c.case_type)}`, detail: c.status === "ESCALATED" ? "Escalated" : "Nobody has started on it", since: c.detected_at, tab: "FraudRisk",
      })),
    },
    {
      id: "privacy", label: "Privacy requests", everySeconds: 5 * MINUTE, show: mayDo(me, "customer:privacy:manage"),
      read: async () => listOf<PrivacyRequest>(await api.get("customer", "/v1/privacy-requests"), "requests").map(privacyItem),
    },
    {
      id: "refunds", label: "Refunds", everySeconds: 5 * MINUTE, show: records && canAccessDomain("billing", me),
      read: async () => (await Promise.all(["PENDING", "FAILED"].map(async (status) =>
        listOf<BillRefund>(await api.get("billing", `/v1/bill-refunds?status=${status}&limit=${NEWEST}`), "data")))).flat()
        // Whoever asked for it cannot approve it.
        .filter((r) => r.status === "FAILED" || r.requested_by !== me.user_id)
        .map((r) => ({
          key: `refund:${r.bill_refund_id}:${r.status.toLowerCase()}`, urgency: r.status === "FAILED" ? "soon" : "normal",
          title: r.status === "FAILED" ? `Refund failed on bill ${r.invoice_number}` : `Approve a refund on bill ${r.invoice_number}`, since: r.created_at, tab: "RefundsWriteOffs", approval: r.status === "PENDING",
        })),
    },
    {
      id: "write-offs", label: "Write-offs", everySeconds: 5 * MINUTE, show: records && canAccessDomain("billing", me),
      read: async () => listOf<WriteOff>(await api.get("billing", `/v1/write-offs?status=PENDING&limit=${NEWEST}`), "data")
        .filter((w) => w.requested_by !== me.user_id)
        .map((w) => ({ key: `write-off:${w.write_off_id}`, urgency: "normal", title: `Approve a write-off on bill ${w.invoice_number}`, since: w.created_at, tab: "RefundsWriteOffs", approval: true })),
    },
    {
      id: "bill-runs", label: "Monthly bills", everySeconds: 5 * MINUTE, show: records && canAccessDomain("billing", me),
      read: () => perBrand(async (brand) => listOf<BillRun>(await api.get("billing", `/v1/bill-runs?brand_id=${brand}`), "data")
        .filter((r) => !r.approved_by && (r.status === "NEEDS_ATTENTION" || (r.status === "READY" && r.invoices > 0)))
        .map((r) => ({
          key: `bill-run:${r.bill_run_id}:${r.status === "READY" ? "ready" : "problems"}`, urgency: r.status === "READY" ? "normal" : "soon",
          title: `Monthly bills from ${r.period_start.slice(0, 10)}`, detail: r.status === "READY" ? `${r.invoices} to approve` : `${r.failed} with a problem`, tab: "MonthlyBilling", approval: r.status === "READY",
        }))),
    },
    {
      id: "brand-setup", label: "Brand setup", everySeconds: 5 * MINUTE, show: mayDo(me, "tenant:brand:approve"),
      read: () => perBrand(async (brand) => {
        const { proposed: p, rule } = await api.get<BrandSetupView>("identity", `/v1/brands/${brand}/setup`);
        if (!p || (rule.second_person_required && p.proposed_by === me.user_id)) return [];
        return [{ key: `brand-setup:${p.setup_id}`, urgency: "normal", title: "Approve a brand setup change", since: p.proposed_at, tab: "BrandSetup", approval: true }];
      }),
    },
    {
      id: "offers", label: "Discount offers", everySeconds: 5 * MINUTE, show: canAccessDomain("billing", me),
      read: async () => listOf<Offer>(await api.get("billing", "/v1/promotions"), "data")
        .filter((o) => o.status === "DRAFT" && o.created_by !== me.user_id)
        .map((o) => ({ key: `offer:${o.promotion_id}`, urgency: "normal", title: `Approve the offer ${o.name}`, tab: "MoneyPolicies", approval: true })),
    },
    {
      id: "fee-rules", label: "Fees", everySeconds: 5 * MINUTE, show: mayDo(me, "billing:fee-rule:manage"),
      read: () => perBrand(async (brand) => listOf<FeeRule>(await api.get("billing", `/v1/fee-rules?brand_id=${brand}`), "data")
        .filter((f) => f.status === "REVIEW")
        .map((f) => ({ key: `fee:${f.fee_rule_id}`, urgency: "normal", title: `Fee in review: ${words(f.fee_type)}`, detail: `Starts ${f.effective_from.slice(0, 10)}`, tab: "MoneyPolicies", approval: true }))),
    },
    {
      id: "wordings", label: "Email wording", everySeconds: 5 * MINUTE, show: mayDo(me, "customer:message-template:approve"),
      read: () => perBrand(async (brand) => {
        const drafts = listOf<MessageWording>(await api.get("customer", `/v1/message-templates?brand_id=${brand}&status=DRAFT&limit=${NEWEST}`), "message_templates")
          // Its writer tests it first.
          .filter((t) => t.tested_at);
        if (!drafts.length) return [];
        const { second_person_required: second } = await api.get<MessageSender>("customer", `/v1/message-settings?brand_id=${brand}`);
        return drafts.filter((t) => !second || t.created_by !== me.user_id)
          .map((t) => ({ key: `wording:${t.template_id}`, urgency: "normal", title: `Approve email wording: ${words(t.kind)}`, since: t.created_at, tab: "CustomerMessages", approval: true }));
      }),
    },
    {
      id: "sim-files", label: "SIM files", everySeconds: 5 * MINUTE, show: mayDo(me, "order:sim-inventory"),
      read: async () => listOf<Batch>(await api.get("order", `/v1/sim-inventory/batches?page_size=${NEWEST}`), "data")
        .filter((b) => b.status === "STAGED")
        .map((b) => ({ key: `sim-file:${b.batch_id}`, urgency: "normal", title: `Approve a SIM file: ${b.accepted_rows.toLocaleString()} SIMs`, since: b.created_at, tab: "SimInventory", approval: true })),
    },
    {
      id: "plans", label: "Plans in review", everySeconds: 5 * MINUTE, show: mayDo(me, "catalogue:write"),
      read: async () => listOf<PlanInReview>(await api.get("catalogue", "/v1/products"), "products")
        .filter((p) => p.status === "REVIEW")
        .map((p) => ({ key: `plan:${p.id}`, urgency: "normal", title: `Plan in review: ${p.product_name}`, since: p.created_at, tab: "CatalogManagement", approval: true })),
    },
    {
      id: "kyc", label: "Identity cases", everySeconds: 5 * MINUTE, show: canAccessDomain("kyc", me),
      read: async () => listOf<KycCase>(await api.get("kyc", `/v1/kyc/cases?limit=${NEWEST}`), "items")
        .filter((c) => c.status === "SUBMITTED" || c.status === "IN_REVIEW")
        .map((c) => ({ key: `kyc:${c.case_id}`, urgency: "normal", title: "Identity case to decide", since: c.created_at, tab: "CustomerLifecycleKyc", approval: true })),
    },
    {
      id: "disputes", label: "Disputes", everySeconds: 5 * MINUTE, show: records && canAccessDomain("dunning", me),
      read: async () => listOf<Dispute>(await api.get("dunning", `/v1/disputes?status=OPEN&limit=${NEWEST}`), "disputes")
        .map((d) => ({ key: `dispute:${d.id}`, urgency: "soon", title: "A customer disputes a bill", detail: "Nobody has started on it", since: d.created_at, tab: "DunningDisputes" })),
    },
  ];
  return all.filter((s) => s.show);
}

const ORDER: Record<Urgency, number> = { urgent: 0, soon: 1, normal: 2 };

/** One entry per piece of work, most urgent first, then the longest waiting. */
export function arrange(items: WorkItem[]): WorkItem[] {
  const byWork = new Map<string, WorkItem>();
  for (const i of items) {
    const work = i.key.split(":").slice(0, 2).join(":");
    const known = byWork.get(work);
    if (!known || ORDER[i.urgency] < ORDER[known.urgency]) byWork.set(work, i);
  }
  return [...byWork.values()].sort((a, b) => ORDER[a.urgency] - ORDER[b.urgency] || (a.since ?? "").localeCompare(b.since ?? ""));
}
