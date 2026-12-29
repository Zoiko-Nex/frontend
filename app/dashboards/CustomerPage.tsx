"use client";

/**
 * One customer on one page. The server answers the lines, bills, payments and
 * orders only after this member of staff checked the customer's identity, and
 * only for 30 minutes.
 */

import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { formatMoney } from "@/lib/admin/money";
import { StatusPill, inputClass } from "@/components/admin/primitives";
import { Notice, day, lightBtn, primaryBtn } from "@/components/admin/revenue/shared";
import { CustomerContext, LineRow, changeName, changeStatus, type Line, type LineAction, type Send } from "./LineChanges";

interface Bill {
  invoice_id: string;
  invoice_number: string;
  status: string;
  payment_status: string;
  total_minor_units: number;
  outstanding_minor_units: number;
  currency_code: string;
  issued_at?: string;
  due_date?: string;
  created_at: string;
}

interface CustomerRecord {
  name: string;
  lines: Line[];
  line_actions: LineAction[];
  orders: { id: string; order_type: string; status: string; created_at: string }[];
  bills: Bill[];
  plans: { subscription_id: string; line_reference: string; plan_name: string; amount_minor_units: number; currency_code: string; status: string; next_bill_on: string }[];
  payments: { payment_intent_id: string; status: string; simulated: boolean; amount_minor_units: number; currency_code: string; created_at: string }[];
  requests: { request_id: string; request_type: string; msisdn: string; answered_code: string; review_status: string; created_at: string }[];
  messages: { message_id: string; kind: string; channel: string; status: string; created_at: string }[];
  fraud_cases: { id: string; case_type: string; status: string; detected_at: string }[];
  fraud_hidden: boolean;
  missing: string[];
}

interface Page {
  check: { method: string; status: string; open_until?: string } | null;
  masked_email: string;
  email_problem?: string;
  has_line_pin: boolean;
  record: CustomerRecord | null;
  can_change_lines: boolean;
}

const PARTS: Record<string, string> = { name: "the name", lines: "the lines", "line changes": "the changes to lines", orders: "the orders", bills: "the bills and plans", payments: "the payments", fraud: "the fraud cases" };

/** SIM_SWAP_FRAUD as "Sim swap fraud". */
const words = (code: string) => code.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

const recordKey = (id: string | null) => ["customers", "record", id];

export function useCustomerRecord(customerId: string | null) {
  return useQuery({
    queryKey: recordKey(customerId),
    queryFn: () => api.get<Page>("customer", `/v1/customers/${customerId}/record`),
    enabled: !!customerId,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

export function CustomerPage({ customerId, name, status, onBack }: { customerId: string; name: string; status: string | undefined; onBack: () => void }) {
  const qc = useQueryClient();
  const q = useCustomerRecord(customerId);
  const act = useMutation({
    mutationFn: ({ step, body }: { step: string; body?: object }) => api.post<Page>("customer", `/v1/customers/${customerId}/record/${step}`, body ?? {}),
    onSuccess: (p) => qc.setQueryData(recordKey(customerId), p),
  });
  const page = q.data;
  const until = page?.record ? page.check?.open_until : undefined;
  const { refetch } = q;
  useEffect(() => {
    if (!until) return;
    const t = setTimeout(() => void refetch(), Math.max(1000, new Date(until).getTime() - Date.now() + 1000));
    return () => clearTimeout(t);
  }, [until, refetch]);

  return (
    <div className="lg:col-span-2 flex flex-col gap-5 min-w-0 text-xs text-slate-700">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className={lightBtn}>All customers</button>
        <h3 className="text-slate-800 text-base font-bold">{page?.record?.name || name}</h3>
        <StatusPill status={status} />
        {until && (
          <div className="ml-auto flex items-center gap-3">
            <span className="text-slate-500">{page?.check?.method === "WITHOUT_CUSTOMER" ? "Opened without the customer" : "Identity checked"}, open until {new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
            <button type="button" disabled={act.isPending} onClick={() => act.mutate({ step: "close" })} className={lightBtn}>Close</button>
          </div>
        )}
      </div>
      {q.isLoading && <p className="text-slate-500">Loading...</p>}
      {q.isError && <p className="text-rose-600">{errMessage(q.error, "The customer page could not be read")}</p>}
      {page && !page.record && <IdentityCheck page={page} pending={act.isPending} error={act.error} onStep={(step, body) => act.mutate({ step, body })} />}
      {page?.record && (
        <CustomerContext.Provider value={{ customerId }}>
          <Sections
            r={page.record}
            lines={{
              // Without the list of changes, an unfinished one could not be seen.
              canChange: page.can_change_lines && !page.record.missing.includes("line changes"),
              withCustomer: page.check?.method !== "WITHOUT_CUSTOMER",
              send: (step, body) => act.mutateAsync({ step, body }),
              onRefresh: () => void refetch(),
              refreshing: q.isFetching,
            }}
          />
        </CustomerContext.Provider>
      )}
    </div>
  );
}

function IdentityCheck({ page, pending, error, onStep }: { page: Page; pending: boolean; error: unknown; onStep: (step: string, body?: object) => void }) {
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [reason, setReason] = useState("");
  const [without, setWithout] = useState(false);
  const sent = page.check?.status === "SENT";
  const box = "border border-slate-200 rounded-xl p-4 flex flex-col gap-2.5";
  const submit = (step: string, body: object) => (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending) onStep(step, body);
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col gap-4">
      <div>
        <h4 className="text-slate-800 text-sm font-bold">Check who you are speaking with</h4>
        <p className="text-slate-500 mt-1">Lines, bills, payments and orders show after the check. Do not accept a name, address or date of birth as proof.</p>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className={box}>
          <span className="font-bold">Code by email</span>
          {page.masked_email ? (
            <>
              <p>{sent ? `A code was emailed to ${page.masked_email}. Ask the customer to read it out.` : `Emails a code to ${page.masked_email}.`}</p>
              {sent && (
                <form onSubmit={submit("confirm-code", { code: code.replace(/\D/g, "") })} className="flex gap-2">
                  <input aria-label="Emailed code" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} className={inputClass} />
                  <button type="submit" disabled={pending || !code.trim()} className={primaryBtn}>Check code</button>
                </form>
              )}
              <button type="button" disabled={pending} onClick={() => onStep("send-code")} className={`${lightBtn} self-start`}>{sent ? "Email a new code" : "Email the code"}</button>
            </>
          ) : (
            <p className="text-slate-500">Not possible: {page.email_problem}.</p>
          )}
        </div>
        <div className={box}>
          <span className="font-bold">Line PIN</span>
          {page.has_line_pin ? (
            <form onSubmit={submit("confirm-pin", { pin: pin.trim() })} className="flex flex-col gap-2.5">
              <p>Ask for the PIN of any of their lines.</p>
              <div className="flex gap-2">
                <input aria-label="Line PIN" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} className={inputClass} />
                <button type="submit" disabled={pending || !pin.trim()} className={primaryBtn}>Check PIN</button>
              </div>
            </form>
          ) : (
            <p className="text-slate-500">No line of this customer has a PIN that you can check.</p>
          )}
        </div>
      </div>
      {!!error && <p role="alert" className="text-rose-600">{errMessage(error, "The check failed")}</p>}
      {without ? (
        <form onSubmit={submit("open-without-check", { reason: reason.trim() })} className={box}>
          <label className="font-bold" htmlFor="without-reason">Why do you need the page without the customer?</label>
          <input id="without-reason" aria-label="Reason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
          <p className="text-slate-500">The reason is kept with your name. Leave out personal details.</p>
          <div className="flex gap-2">
            <button type="submit" disabled={pending || reason.trim().length < 5} className={primaryBtn}>Open the page</button>
            <button type="button" onClick={() => setWithout(false)} className={lightBtn}>Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setWithout(true)} className={`${lightBtn} self-start`}>The customer is not here</button>
      )}
    </div>
  );
}

function Section({ title, count, missing, empty, children }: { title: string; count: number; missing: boolean; empty: string; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col gap-3 min-w-0">
      <h4 className="text-slate-800 text-sm font-bold">{title}</h4>
      {missing ? <p className="text-rose-600">Could not be read. Try again.</p> : count === 0 ? <p className="text-slate-500">{empty}</p> : <ul className="divide-y divide-slate-100 max-h-72 overflow-y-auto">{children}</ul>}
    </section>
  );
}

function Row({ main, sub, right, status }: { main: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; status?: string }) {
  return (
    <li className="py-2 flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-slate-800 break-words">{main}</div>
        {sub && <div className="text-slate-500">{sub}</div>}
      </div>
      {right && <span className="font-semibold text-slate-800 shrink-0">{right}</span>}
      {status && <StatusPill status={status} size="xs" />}
    </li>
  );
}

/** What is owed, one figure per currency. */
function owed(bills: Bill[]): [string, number][] {
  const sum = new Map<string, number>();
  for (const b of bills) if (b.outstanding_minor_units > 0) sum.set(b.currency_code, (sum.get(b.currency_code) ?? 0) + b.outstanding_minor_units);
  return [...sum];
}

function events(r: CustomerRecord) {
  return [
    ...r.orders.map((o) => ({ id: `o${o.id}`, at: o.created_at, what: `Order: ${words(o.order_type)}`, status: o.status })),
    ...r.bills.map((b) => ({ id: `b${b.invoice_id}`, at: b.issued_at ?? b.created_at, what: `Bill ${b.invoice_number}, ${formatMoney(b.total_minor_units, b.currency_code)}`, status: b.status })),
    ...r.payments.map((p) => ({ id: `p${p.payment_intent_id}`, at: p.created_at, what: `Payment, ${formatMoney(p.amount_minor_units, p.currency_code)}${p.simulated ? " (test, no real money)" : ""}`, status: p.status })),
    ...r.line_actions.map((a) => ({ id: `l${a.line_action_id}`, at: a.requested_at, what: `Line ${a.msisdn}: ${changeName(a)}. ${a.reason}`, status: changeStatus(a) })),
    ...r.requests.map((x) => ({ id: `r${x.request_id}`, at: x.created_at, what: `${x.request_type === "PORT_OUT" ? "Request to move the number away" : words(x.request_type)}, ${x.msisdn}`, status: x.review_status === "OPEN" ? "OPEN" : x.answered_code })),
    ...r.messages.map((m) => ({ id: `m${m.message_id}`, at: m.created_at, what: `${words(m.channel)} to the customer: ${words(m.kind)}`, status: m.status })),
    ...r.fraud_cases.map((f) => ({ id: `f${f.id}`, at: f.detected_at, what: `Fraud case: ${words(f.case_type)}`, status: f.status })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

function Sections({ r, lines }: { r: CustomerRecord; lines: { canChange: boolean; withCustomer: boolean; send: Send; onRefresh: () => void; refreshing: boolean } }) {
  const missing = (part: string) => r.missing.includes(part);
  const due = owed(r.bills);
  const timeline = events(r);
  const openCases = r.fraud_cases.filter((f) => ["OPEN", "INVESTIGATING", "ESCALATED"].includes(f.status)).length;
  return (
    <>
      {r.missing.length > 0 && <Notice>Could not read {r.missing.map((m) => PARTS[m] ?? m).join(", ")}. The rest is shown.</Notice>}
      {openCases > 0 && <Notice>This customer has {openCases === 1 ? "an open fraud case" : `${openCases} open fraud cases`}. Speak with the fraud team before you change a line. Do not tell the customer.</Notice>}
      {!missing("bills") && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <span className="text-slate-500">Owed now</span>
          <span className="text-lg font-bold text-slate-800">{due.length ? due.map(([c, n]) => formatMoney(n, c)).join(" and ") : "Nothing"}</span>
        </div>
      )}
      <div className="grid md:grid-cols-2 gap-5">
        <Section title="Lines" count={r.lines.length} missing={missing("lines")} empty="No line yet.">
          {r.lines.map((l) => <LineRow key={l.sim_id} line={l} actions={r.line_actions} {...lines} />)}
        </Section>
        <Section title="Plans" count={r.plans.length} missing={missing("bills")} empty="No monthly plan yet.">
          {r.plans.map((p) => <Row key={p.subscription_id} main={p.plan_name} sub={`${p.line_reference}, next bill ${day(p.next_bill_on.slice(0, 10))}`} right={formatMoney(p.amount_minor_units, p.currency_code)} status={p.status} />)}
        </Section>
        <Section title="Bills" count={r.bills.length} missing={missing("bills")} empty="No bill yet.">
          {r.bills.map((b) => <Row key={b.invoice_id} main={b.invoice_number} sub={b.outstanding_minor_units > 0 ? `${formatMoney(b.outstanding_minor_units, b.currency_code)} still owed${b.due_date ? `, due ${day(b.due_date.slice(0, 10))}` : ""}` : b.status === "ISSUED" ? words(b.payment_status) : undefined} right={formatMoney(b.total_minor_units, b.currency_code)} status={b.status} />)}
        </Section>
        <Section title="Payments" count={r.payments.length} missing={missing("payments")} empty="No payment yet.">
          {r.payments.map((p) => <Row key={p.payment_intent_id} main={formatMoney(p.amount_minor_units, p.currency_code)} sub={`${day(p.created_at)}${p.simulated ? ", test, no real money" : ""}`} status={p.status} />)}
        </Section>
      </div>
      <Section title="What happened" count={timeline.length} missing={false} empty="Nothing yet.">
        {timeline.map((e) => <Row key={e.id} main={e.what} sub={day(e.at)} status={e.status} />)}
      </Section>
      {r.fraud_hidden && <p className="text-slate-500">You do not have permission to see fraud cases, so this page does not say if there are any.</p>}
    </>
  );
}
