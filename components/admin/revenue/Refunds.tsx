"use client";

/**
 * Refunds of paid bills. The tenant's own refund terms say how much a customer
 * gets back; more than that needs a reason. A refund changes the bill only once
 * the payment company has confirmed the money.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { errMessage, listOf } from "@/lib/admin/envelope";
import { formatMoney, parseMoney } from "@/lib/admin/money";
import { REFUND_CASES, type BillRefund, type RefundQuote } from "@/lib/admin/revenue";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { report, usePeople, useRevenue } from "./context";
import { BillFinder, BillSummary, Cell, DataTable, Notice, PAGE, ReasonDialog, card, day, lightBtn, newKey, primaryBtn, useBalance, type Bill } from "./shared";

const EXPLAIN: Record<BillRefund["status"], string> = {
  PENDING: "Sent. Someone else must approve it.",
  APPROVED: "Approved. The bill changes once the payment company confirms the money.",
  PAID: "The money has been sent back.",
  FAILED: "The payment company could not send the money.",
  REJECTED: "Rejected.",
};

export default function Refunds() {
  return (
    <div className="self-stretch flex flex-col gap-5">
      <NewRefund />
      <History />
    </div>
  );
}

interface Line { subscription_id?: string; description: string }

const EMPTY = { refundCase: "CANCELLED", payment: "", plan: "", ended: "", amount: "", reason: "", proof: "", exception: "", unavailable: false };

function NewRefund() {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const [bill, setBill] = useState<Bill | null>(null);
  const balance = useBalance(bill);
  const [f, setF] = useState(EMPTY);
  const [reviewKey, setReviewKey] = useState("");
  const [result, setResult] = useState<BillRefund | null>(null);
  const set = (change: Partial<typeof EMPTY>) => setF((old) => ({ ...old, ...change }));

  const lines = useQuery({
    queryKey: ["revenue", tenant, "bill-lines", bill?.id],
    enabled: !!bill,
    queryFn: async () => listOf<Line>(await client.get("billing", `/v1/invoices/${bill!.id}`), "line_items"),
  });
  // One entry per plan on the bill; its discount and fee lines name it too.
  const plans = [...new Map((lines.data ?? []).filter((l) => l.subscription_id).reverse().map((l) => [l.subscription_id!, l.description])).entries()];

  const about = { payment_id: f.payment, subscription_id: f.plan, service_ended_on: f.ended };
  const given = Object.fromEntries(Object.entries(about).filter(([, v]) => v));
  const quote = useQuery({
    queryKey: ["revenue", tenant, "refund-quote", bill?.id, f.refundCase, about],
    enabled: !!bill,
    queryFn: () => client.get<RefundQuote>("billing", `/v1/invoices/${bill!.id}/refund-quote?${new URLSearchParams({ case: f.refundCase, ...given })}`),
  });
  const qd = quote.data;
  const currency = bill?.currency_code ?? "";
  const typed = parseMoney(f.amount, currency);
  const amount = f.amount.trim() ? typed : (qd?.allowed_minor_units ?? null);
  const beyond = !!qd && amount !== null && amount > qd.allowed_minor_units;
  const badAmount = !!f.amount.trim() && (typed === null || typed <= 0);
  const ready =
    !!qd && !!amount && amount > 0 && !badAmount && !!f.reason.trim() &&
    (!beyond || !!f.exception.trim()) && (!qd.proof_required || !!f.proof.trim()) &&
    (f.refundCase !== "NO_SERVICE" || f.unavailable) && (qd.payments.length < 2 || !!f.payment);

  const send = useMutation({
    mutationFn: () =>
      client.post<BillRefund>(
        "billing",
        `/v1/invoices/${bill!.id}/refunds`,
        {
          case: f.refundCase, ...given, amount_minor_units: amount, reason: f.reason.trim(),
          ...(f.proof.trim() && { proof: f.proof.trim() }),
          ...(beyond && { exception_reason: f.exception.trim() }),
          ...(f.refundCase === "NO_SERVICE" && { service_not_available: f.unavailable }),
        },
        { idempotencyKey: reviewKey },
      ),
    onSuccess: (r) => {
      setResult(r);
      setReviewKey("");
      setBill(null);
      setF(EMPTY);
      void qc.invalidateQueries({ queryKey: ["revenue", tenant] });
    },
    onError: report("The refund could not be made."),
  });

  if (result) {
    return (
      <section className={card} aria-live="polite">
        <Notice tone="green">
          <b>{formatMoney(result.amount_minor_units, result.currency_code)} of bill {result.invoice_number}.</b> {EXPLAIN[result.status]}
          {result.status_note && <> {result.status_note}</>}
          <br />Reference: <span className="font-mono break-all">{result.bill_refund_id}</span>
        </Notice>
        <button className={`${lightBtn} w-fit`} onClick={() => setResult(null)}>Refund another bill</button>
      </section>
    );
  }

  if (reviewKey && bill && qd && amount) {
    const rows: [string, string][] = [
      ["Bill", bill.invoice_number],
      ["Why", REFUND_CASES[f.refundCase]],
      ["Refund", formatMoney(amount, currency)],
      ["Your refund terms allow", formatMoney(qd.allowed_minor_units, currency)],
      ...(beyond ? ([["Reason for giving more", f.exception.trim()]] as [string, string][]) : []),
      ["What happened", f.reason.trim()],
    ];
    return (
      <section className={card}>
        <h3 className="text-slate-800 text-sm font-bold">Check before you refund</h3>
        <dl className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-x-4 gap-y-2">
          {rows.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-slate-500">{k}</dt>
              <dd className="text-slate-800 font-semibold break-words">{v}</dd>
            </React.Fragment>
          ))}
        </dl>
        <div className="flex gap-2">
          <button className={lightBtn} disabled={send.isPending} onClick={() => setReviewKey("")}>Back</button>
          <button className={primaryBtn} disabled={send.isPending} onClick={() => send.mutate()}>{send.isPending ? "Working…" : "Refund"}</button>
        </div>
      </section>
    );
  }

  return (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">Refund a bill</h3>
      {!bill ? (
        <BillFinder onFound={setBill} />
      ) : (
        <>
          <BillSummary bill={bill} balance={balance} onClear={() => { setBill(null); setF(EMPTY); }} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Why">
              <select aria-label="Why" value={f.refundCase} onChange={(e) => set({ refundCase: e.target.value })} className={inputClass}>
                {Object.entries(REFUND_CASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            {["PART_SERVICE", "CANCELLED", "OTHER"].includes(f.refundCase) && (
              <Field label="Last day with service" hint="Needed when your terms give back unused days.">
                <input aria-label="Last day with service" type="date" value={f.ended} onChange={(e) => set({ ended: e.target.value })} className={inputClass} />
              </Field>
            )}
            {plans.length > 1 && (
              <Field label="Plan">
                <select aria-label="Plan" value={f.plan} onChange={(e) => set({ plan: e.target.value })} className={inputClass}>
                  <option value="">The whole bill</option>
                  {plans.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </Field>
            )}
            {(qd?.payments.length ?? 0) > 1 && (
              <Field label="Payment to give back">
                <select aria-label="Payment to give back" value={f.payment} onChange={(e) => set({ payment: e.target.value })} className={inputClass}>
                  <option value="">Choose one</option>
                  {qd!.payments.map((p) => <option key={p.payment_id} value={p.payment_id}>{day(p.paid_at)}, {formatMoney(p.refundable_minor_units, currency)} left</option>)}
                </select>
              </Field>
            )}
          </div>

          {quote.isLoading && <p className="text-slate-500">Checking your refund terms…</p>}
          {quote.isError && <Notice>{errMessage(quote.error, "Your refund terms could not be checked.")}</Notice>}
          {qd && (
            <Notice tone="slate">
              {qd.policy_version ? `Your refund terms, version ${qd.policy_version}, allow ` : "No refund terms were in force for this bill, so they allow "}
              <b>{formatMoney(qd.allowed_minor_units, currency)}</b>.{qd.disclosure && <> The customer was told: “{qd.disclosure}”</>}
            </Notice>
          )}

          {qd && (
            <>
              {f.refundCase === "NO_SERVICE" && (
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={f.unavailable} onChange={(e) => set({ unavailable: e.target.checked })} className="mt-0.5" />
                  The service was not available to the customer. (Available but not used is a different case.)
                </label>
              )}
              <Field label={`Amount in ${currency}`} hint="Leave empty for all your terms allow.">
                <input aria-label="Amount" inputMode="decimal" placeholder={qd.allowed_minor_units > 0 ? formatMoney(qd.allowed_minor_units, currency) : ""} value={f.amount} onChange={(e) => set({ amount: e.target.value })} className={`${inputClass} max-w-[180px]`} />
              </Field>
              {badAmount && <p role="alert" className="text-rose-600">Type an amount such as 12.50.</p>}
              {beyond && (
                <Field label="Why give more than your terms allow">
                  <textarea aria-label="Why give more than your terms allow" rows={2} value={f.exception} onChange={(e) => set({ exception: e.target.value })} className={inputClass} />
                </Field>
              )}
              {qd.proof_required && (
                <Field label="Proof" hint="Where it is kept, such as a ticket number.">
                  <input aria-label="Proof" value={f.proof} onChange={(e) => set({ proof: e.target.value })} className={inputClass} />
                </Field>
              )}
              <Field label="What happened">
                <textarea aria-label="What happened" rows={3} value={f.reason} onChange={(e) => set({ reason: e.target.value })} className={inputClass} />
              </Field>
              <button className={`${primaryBtn} w-fit`} disabled={!ready} onClick={() => setReviewKey(newKey())}>Review</button>
            </>
          )}
        </>
      )}
    </section>
  );
}

function History() {
  const { client, tenant, userId, superAdmin } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [decision, setDecision] = useState<{ kind: "approve" | "reject" | "send"; of: BillRefund; key: string } | null>(null);

  const q = useQuery({
    queryKey: ["revenue", tenant, "refunds", status, page],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: String(PAGE), offset: String(page * PAGE), ...(status && { status }) });
      return listOf<BillRefund>(await client.get("billing", `/v1/bill-refunds?${params}`), "data");
    },
  });

  const act = useMutation({
    mutationFn: ({ d, note }: { d: NonNullable<typeof decision>; note?: string }) =>
      client.post<BillRefund>("billing", `/v1/bill-refunds/${d.of.bill_refund_id}/${d.kind}`, d.kind === "send" ? {} : { note }, { idempotencyKey: d.key }),
    onSuccess: (r) => {
      toast.success(r.status_note ? `${EXPLAIN[r.status]} ${r.status_note}` : EXPLAIN[r.status]);
      setDecision(null);
      void qc.invalidateQueries({ queryKey: ["revenue", tenant] });
    },
    onError: report("That could not be saved."),
  });

  return (
    <section className="self-stretch flex flex-col gap-3 text-xs text-slate-700">
      <div className="flex flex-wrap items-end gap-3">
        <h3 className="text-slate-800 text-sm font-bold mr-auto">History</h3>
        <label className="flex flex-col gap-1">Status
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} className={inputClass}>
            <option value="">All</option>
            <option value="PENDING">Waiting for approval</option>
            <option value="APPROVED">Approved, not paid yet</option>
            <option value="PAID">Paid</option>
            <option value="FAILED">Failed</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </label>
      </div>
      <DataTable
        heads={["Bill", "Refund", "Terms allow", "Why", "Asked by", "Decided by", "Status", ""]}
        rows={q.data ?? []}
        loading={q.isLoading}
        error={q.error}
        empty="No refunds match."
        page={page}
        onPage={setPage}
        render={(r) => (
          <tr key={r.bill_refund_id}>
            <Cell className="font-bold text-slate-800 whitespace-nowrap">{r.invoice_number}</Cell>
            <Cell className="whitespace-nowrap">{formatMoney(r.amount_minor_units, r.currency_code)}</Cell>
            <Cell className="whitespace-nowrap">{formatMoney(r.allowed_minor_units, r.currency_code)}</Cell>
            <Cell className="min-w-[180px] max-w-[320px] break-words">
              {REFUND_CASES[r.case] ?? r.case}: {r.reason}
              {r.exception_reason && <div className="text-slate-500">More than the terms allow: {r.exception_reason}</div>}
              {r.decision_note && <div className="text-slate-500">Decision: {r.decision_note}</div>}
            </Cell>
            <Cell>{who(r.requested_by)}<div className="text-slate-500">{day(r.created_at)}</div></Cell>
            <Cell>{who(r.decided_by)}</Cell>
            <Cell><StatusPill status={r.status} />{r.status_note && <div className="text-slate-500 mt-1 max-w-[200px]">{r.status_note}</div>}</Cell>
            <Cell>
              <div className="flex flex-wrap gap-1.5 justify-end">
                {r.status === "PENDING" && (r.requested_by === userId && !superAdmin
                  ? <span className="text-slate-500">Someone else must approve</span>
                  : <button className={lightBtn} onClick={() => setDecision({ kind: "approve", of: r, key: newKey() })}>Approve</button>)}
                {r.status === "PENDING" && <button className={lightBtn} onClick={() => setDecision({ kind: "reject", of: r, key: newKey() })}>Reject</button>}
                {r.status === "APPROVED" && <button className={lightBtn} disabled={act.isPending} onClick={() => act.mutate({ d: { kind: "send", of: r, key: newKey() } })}>Send again</button>}
              </div>
            </Cell>
          </tr>
        )}
      />
      {decision && (
        <ReasonDialog
          title={decision.kind === "approve" ? "Approve this refund" : "Reject this refund"}
          subtitle={`${formatMoney(decision.of.amount_minor_units, decision.of.currency_code)} of bill ${decision.of.invoice_number}`}
          label="Note"
          optional={decision.kind === "approve"}
          confirmLabel={decision.kind === "approve" ? "Approve" : "Reject"}
          destructive={decision.kind === "reject"}
          pending={act.isPending}
          onClose={() => setDecision(null)}
          onConfirm={(note) => act.mutate({ d: decision, note })}
        />
      )}
    </section>
  );
}
