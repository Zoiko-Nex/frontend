"use client";

/**
 * One customer on one page. The server answers the lines, bills, payments and
 * orders only after this member of staff checked the customer's identity, and
 * only for 30 minutes.
 */

import React, { useEffect, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { errMessage } from "@/lib/admin/envelope";
import { formatMoney } from "@/lib/admin/money";
import { CHANNELS, type Ticket } from "@/lib/admin/tickets";
import { StatusPill } from "@/components/admin/primitives";
import { Notice, day, lightBtn } from "@/components/admin/revenue/shared";
import { CustomerContext, LineRow, changeName, changeStatus, type Send } from "./LineChanges";
import { IdentityCheck, useCustomerRecord, useRecordSteps, type Bill, type CustomerRecord } from "./IdentityCheck";
import { SendSim, ShipmentRow, shipmentStatus } from "./SendSim";
import { TicketPage } from "./TicketPage";
import { CustomerTickets, useCustomerTickets } from "./Tickets";

const PARTS: Record<string, string> = { name: "the name", lines: "the lines", "line changes": "the changes to lines", orders: "the orders", bills: "the bills and plans", payments: "the payments", fraud: "the fraud cases", shipments: "the SIM cards sent" };

/** SIM_SWAP_FRAUD as "Sim swap fraud". */
const words = (code: string) => code.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

export function CustomerPage({ customerId, name, status, onBack }: { customerId: string; name: string; status: string | undefined; onBack: () => void }) {
  const q = useCustomerRecord(customerId);
  const act = useRecordSteps(customerId);
  const tickets = useCustomerTickets(customerId);
  const [ticket, setTicket] = useState("");
  const page = q.data;
  const until = page?.record ? page.check?.open_until : undefined;
  const { refetch } = q;
  useEffect(() => {
    if (!until) return;
    const t = setTimeout(() => void refetch(), Math.max(1000, new Date(until).getTime() - Date.now() + 1000));
    return () => clearTimeout(t);
  }, [until, refetch]);

  if (ticket) return <div className="lg:col-span-2 flex flex-col gap-5 min-w-0"><TicketPage id={ticket} onBack={() => setTicket("")} /></div>;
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
      <CustomerTickets customerId={customerId} onOpen={setTicket} />
      {page?.record && (
        <CustomerContext.Provider value={{ customerId }}>
          <Sections
            r={page.record}
            tickets={tickets}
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

function Section({ title, top, count, missing, empty, children }: { title: string; top?: React.ReactNode; count: number; missing: boolean; empty: string; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col gap-3 min-w-0">
      <h4 className="text-slate-800 text-sm font-bold">{title}</h4>
      {top}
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

type Topic = "contact" | "money" | "lines" | "fraud";
const TOPICS: Record<Topic, string> = { contact: "Contact", money: "Money", lines: "Lines and orders", fraud: "Fraud" };

/** Everything that happened, newest first. A call or a letter is kept as a ticket. */
function events(r: CustomerRecord, tickets: Ticket[]): { id: string; topic: Topic; at: string; what: string; status: string }[] {
  const all: [Topic, { id: string; at: string; what: string; status: string }[]][] = [
    ["lines", r.orders.map((o) => ({ id: `o${o.id}`, at: o.created_at, what: `Order: ${words(o.order_type)}`, status: o.status }))],
    ["money", r.bills.map((b) => ({ id: `b${b.invoice_id}`, at: b.issued_at ?? b.created_at, what: `Bill ${b.invoice_number}, ${formatMoney(b.total_minor_units, b.currency_code)}`, status: b.status }))],
    ["money", r.payments.map((p) => ({ id: `p${p.payment_intent_id}`, at: p.created_at, what: `Payment, ${formatMoney(p.amount_minor_units, p.currency_code)}${p.simulated ? " (test, no real money)" : ""}`, status: p.status }))],
    ["lines", r.line_actions.map((a) => ({ id: `l${a.line_action_id}`, at: a.requested_at, what: `Line ${a.msisdn}: ${changeName(a)}. ${a.reason}`, status: changeStatus(a) }))],
    ["lines", (r.shipments ?? []).map((s) => ({ id: `s${s.shipment_id}`, at: s.requested_at, what: `SIM card to send to ${s.area}. ${s.reason}`, status: shipmentStatus(s) }))],
    ["lines", r.requests.map((x) => ({ id: `r${x.request_id}`, at: x.created_at, what: `${x.request_type === "PORT_OUT" ? "Request to move the number away" : words(x.request_type)}, ${x.msisdn}`, status: x.review_status === "OPEN" ? "OPEN" : x.answered_code }))],
    ["contact", r.messages.map((m) => ({ id: `m${m.message_id}`, at: m.created_at, what: `${words(m.channel)} to the customer: ${words(m.kind)}`, status: m.status }))],
    ["fraud", r.fraud_cases.map((f) => ({ id: `f${f.id}`, at: f.detected_at, what: `Fraud case: ${words(f.case_type)}`, status: f.status }))],
    ["contact", tickets.map((t) => ({ id: `t${t.ticket_id}`, at: t.created_at, what: `Ticket ${t.ticket_number} (${CHANNELS[t.channel] ?? t.channel}): ${t.subject}`, status: t.status }))],
  ];
  return all.flatMap(([topic, list]) => list.map((e) => ({ ...e, topic }))).sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

function Sections({ r, tickets, lines }: { r: CustomerRecord; tickets: UseQueryResult<Ticket[]>; lines: { canChange: boolean; withCustomer: boolean; send: Send; onRefresh: () => void; refreshing: boolean } }) {
  const missing = (part: string) => r.missing.includes(part);
  const due = owed(r.bills);
  const [topic, setTopic] = useState<Topic | "">("");
  const happened = events(r, tickets.data ?? []);
  const timeline = topic ? happened.filter((e) => e.topic === topic) : happened;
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
        {r.shipments && <Section title="SIM cards sent" count={r.shipments.length} missing={missing("shipments")} empty="None sent yet."
          top={<SendSim addresses={r.addresses ?? []} canChange={lines.canChange} withCustomer={lines.withCustomer} send={lines.send} />}>
          {r.shipments.map((s) => <ShipmentRow key={s.shipment_id} s={s} />)}
        </Section>}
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
      <Section
        title="What happened" count={timeline.length} missing={false} empty={topic ? "Nothing of this kind yet." : "Nothing yet."}
        top={
          <div className="flex flex-wrap gap-1.5">
            {(["", ...(Object.keys(TOPICS) as Topic[]).filter((t) => t !== "fraud" || !r.fraud_hidden)] as const).map((t) => (
              <button key={t} type="button" aria-pressed={topic === t} onClick={() => setTopic(t)} className={`${lightBtn} ${topic === t ? "ring-2 ring-sky-500" : ""}`}>{t ? TOPICS[t] : "Everything"}</button>
            ))}
            {tickets.isError && <p className="text-rose-600">The tickets could not be read, so they are not in this list.</p>}
          </div>
        }
      >
        {timeline.map((e) => <Row key={e.id} main={e.what} sub={day(e.at)} status={e.status} />)}
      </Section>
      {r.fraud_hidden && <p className="text-slate-500">You do not have permission to see fraud cases, so this page does not say if there are any.</p>}
    </>
  );
}
