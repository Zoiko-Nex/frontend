"use client";

/** The plan each line is billed for every month: start, change, pause, end, and offers. */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ENVELOPE, customerName, errMessage, listOf } from "@/lib/admin/envelope";
import { formatBps, formatMoney } from "@/lib/admin/money";
import type { LinePlan, SignupQuote } from "@/lib/admin/revenue";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { report, useRevenue } from "./context";
import { Cell, DataTable, Notice, PAGE, ReasonDialog, card, day, lightBtn, newKey, primaryBtn } from "./shared";
import { useOffers } from "./Offers";
import { useBillingSettings } from "./BillRuns";
import { usePlans } from "./plans";

interface Price { id: string; amount_minor_units: number; currency_code: string; charge_structure?: string; billing_period?: string }

/** Chooses a plan and one of its monthly prices. Billing checks both again. */
function PlanAndPrice({ value, onChange }: { value: { product: string; price: string }; onChange: (v: { product: string; price: string }) => void }) {
  const { client, tenant } = useRevenue();
  const plans = usePlans();
  const prices = useQuery({
    queryKey: ["revenue", tenant, "prices", value.product],
    enabled: !!value.product,
    queryFn: async () =>
      listOf<Price>(await client.get("catalogue", `/v1/products/${value.product}/price-rules`), "price_rules")
        .filter((p) => p.charge_structure === "RECURRING" && p.billing_period === "MONTHLY"),
  });
  const list = prices.data ?? [];
  return (
    <>
      <Field label="Plan">
        <select aria-label="Plan" value={value.product} onChange={(e) => onChange({ product: e.target.value, price: "" })} className={inputClass}>
          <option value="">Choose</option>
          {(plans.data ?? []).filter((p) => p.status === "ACTIVE").map((p) => <option key={p.id} value={p.id}>{p.product_name}</option>)}
        </select>
        {plans.isError && <p className="text-rose-600">The plans could not be read.</p>}
      </Field>
      <Field label="Monthly price">
        <select aria-label="Monthly price" value={value.price} disabled={!list.length} onChange={(e) => onChange({ ...value, price: e.target.value })} className={inputClass}>
          <option value="">Choose</option>
          {list.map((p) => <option key={p.id} value={p.id}>{formatMoney(p.amount_minor_units, p.currency_code)}</option>)}
        </select>
        {prices.isError && <p className="text-rose-600">The prices could not be read.</p>}
        {prices.isSuccess && !list.length && <p className="text-slate-500">This plan has no monthly price in your catalogue.</p>}
      </Field>
    </>
  );
}

export default function LinePlans({ brand }: { brand: string }) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const settings = useBillingSettings(brand);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState("");
  const [starting, setStarting] = useState(false);
  const key = ["revenue", tenant, "line-plans"];
  const q = useQuery({
    queryKey: [...key, page],
    queryFn: async () => listOf<LinePlan>(await client.get("billing", `/v1/subscriptions?limit=${PAGE}&offset=${page * PAGE}`), "data"),
  });
  const again = () => void qc.invalidateQueries({ queryKey: key });

  if (open) return <OnePlan id={open} onBack={() => { setOpen(""); again(); }} />;
  if (starting) return <StartPlan brand={brand} onClose={() => setStarting(false)} onStarted={(id) => { setStarting(false); again(); setOpen(id); }} />;
  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      {settings.data === null && <Notice>Monthly billing is not set up for this brand. Set it up under Monthly bills before you start a plan.</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto max-w-[640px] leading-5">Each line has one plan. It is billed on the 1st, for the month ahead. The list shows all your brands.</p>
        <button className={primaryBtn} disabled={!settings.data} onClick={() => setStarting(true)}>Start a plan</button>
      </div>
      <DataTable
        heads={["Line", "Plan", "Monthly", "Started", "Next bill", "Status", ""]}
        rows={q.data ?? []}
        loading={q.isLoading}
        error={q.error}
        empty="No line has a plan yet."
        page={page}
        onPage={setPage}
        render={(p) => (
          <tr key={p.subscription_id}>
            <Cell className="font-bold text-slate-800">{p.line_reference}</Cell>
            <Cell>{p.plan_name}</Cell>
            <Cell>{formatMoney(p.amount_minor_units, p.currency_code)}</Cell>
            <Cell>{day(p.started_on)}</Cell>
            <Cell>{p.status === "ACTIVE" ? day(p.next_bill_on) : "—"}</Cell>
            <Cell><StatusPill status={p.status} /></Cell>
            <Cell><button className={lightBtn} onClick={() => setOpen(p.subscription_id)}>Open</button></Cell>
          </tr>
        )}
      />
    </div>
  );
}

function StartPlan({ brand, onClose, onStarted }: { brand: string; onClose: () => void; onStarted: (id: string) => void }) {
  const { client, tenant } = useRevenue();
  const [key] = useState(newKey);
  const [customer, setCustomer] = useState("");
  const [account, setAccount] = useState("");
  const [line, setLine] = useState("");
  const [plan, setPlan] = useState({ product: "", price: "" });
  const customers = useQuery({
    queryKey: ["revenue", tenant, "customers"],
    queryFn: async () => listOf<{ id: string; masked_name?: string; customer_type: string; created_at: string }>(await client.get("customer", "/v1/customers"), ENVELOPE.customers),
  });
  const accounts = useQuery({
    queryKey: ["revenue", tenant, "accounts", customer],
    enabled: !!customer,
    queryFn: async () => listOf<{ id: string; account_number: string; currency_code: string }>(await client.get("customer", `/v1/customers/${customer}/accounts`), ENVELOPE.accounts),
  });
  // Lines live at the carrier, offered while typing. Without them the number is typed.
  const lines = useQuery({
    queryKey: ["revenue", tenant, "live-lines"],
    queryFn: async () => listOf<{ brand_id: string; msisdn: string }>(await client.get("order", "/v1/order-activations/active?page_size=500").catch(() => ({})), "data"),
  });
  const quote = useQuery({
    queryKey: ["revenue", tenant, "signup-quote", brand, plan.product, plan.price],
    enabled: !!plan.price,
    queryFn: () => client.get<SignupQuote>("billing", `/v1/signup-quotes?brand_id=${brand}&product_id=${plan.product}&price_rule_id=${plan.price}`),
  });
  const start = useMutation({
    mutationFn: () =>
      client.post<LinePlan>("billing", "/v1/subscriptions", { brand_id: brand, account_id: account, customer_id: customer, line_reference: line.trim(), product_id: plan.product, price_rule_id: plan.price }, { idempotencyKey: key }),
    onSuccess: (p) => { toast.success("The plan has started"); onStarted(p.subscription_id); },
    onError: report("The plan could not be started."),
  });

  const c = quote.data;
  return (
    <section className={card}>
      <div className="flex items-center justify-between">
        <h3 className="text-slate-800 text-sm font-bold">Start a plan</h3>
        <button className={lightBtn} onClick={onClose}>Close</button>
      </div>
      <Notice tone="slate">For a line that already works at the carrier. This only starts the billing; it does not switch a SIM on.</Notice>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Customer">
          <select aria-label="Customer" value={customer} onChange={(e) => { setCustomer(e.target.value); setAccount(""); }} className={inputClass}>
            <option value="">Choose</option>
            {(customers.data ?? []).map((x) => <option key={x.id} value={x.id}>{customerName(x)}, {x.customer_type.toLowerCase()}, since {day(x.created_at)}</option>)}
          </select>
          {customers.isError && <p className="text-rose-600">The customers could not be read.</p>}
        </Field>
        <Field label="Account">
          <select aria-label="Account" value={account} disabled={!accounts.data?.length} onChange={(e) => setAccount(e.target.value)} className={inputClass}>
            <option value="">Choose</option>
            {(accounts.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.account_number} ({x.currency_code})</option>)}
          </select>
          {accounts.isError && <p className="text-rose-600">The accounts could not be read.</p>}
          {accounts.isSuccess && !accounts.data.length && <p className="text-slate-500">This customer has no account yet.</p>}
        </Field>
        <Field label="Line" hint="The phone number.">
          <input aria-label="Line" list="live-lines" value={line} onChange={(e) => setLine(e.target.value)} className={inputClass} />
          <datalist id="live-lines">{(lines.data ?? []).filter((l) => l.brand_id === brand).map((l) => <option key={l.msisdn} value={l.msisdn} />)}</datalist>
        </Field>
        <PlanAndPrice value={plan} onChange={setPlan} />
      </div>
      {quote.isError && <p role="alert" className="text-rose-600">{errMessage(quote.error, "The price could not be worked out.")}</p>}
      {c && (
        <Notice tone="slate">
          {formatMoney(c.monthly_minor_units, c.currency_code)} a month. For the rest of this month the customer owes <b>{formatMoney(c.due_now_minor_units, c.currency_code)}</b> ({c.days_charged} of {c.days_in_month} days), before any discount and tax. This screen does not collect it. The first monthly bill is on {day(c.next_bill_on.slice(0, 10))}.
        </Notice>
      )}
      <button className={`${primaryBtn} w-fit`} disabled={!account || !line.trim() || !c || start.isPending} onClick={() => start.mutate()}>{start.isPending ? "Working…" : "Start the plan"}</button>
    </section>
  );
}

type Action = "suspend" | "resume" | "cancel";
const ACTIONS: Record<Action, { title: string; button: string; what: string }> = {
  suspend: { title: "Pause billing", button: "Pause", what: "No new bill until you resume it. The line itself keeps working until it is suspended at the carrier." },
  resume: { title: "Resume billing", button: "Resume", what: "Billing starts again on the next 1st. The months it was paused are not billed." },
  cancel: { title: "End the plan", button: "End", what: "This cannot be undone. Bills already made stay. The line itself keeps working until it is cancelled at the carrier." },
};

function OnePlan({ id, onBack }: { id: string; onBack: () => void }) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const offers = useOffers();
  const [action, setAction] = useState<{ to: Action; key: string } | null>(null);
  const [changing, setChanging] = useState("");
  const [next, setNext] = useState({ product: "", price: "" });
  const [offer, setOffer] = useState("");
  const key = ["revenue", tenant, "line-plan", id];
  const q = useQuery({ queryKey: key, queryFn: () => client.get<LinePlan>("billing", `/v1/subscriptions/${id}`) });
  const done = (text: string) => () => { toast.success(text); setAction(null); setChanging(""); setOffer(""); void qc.invalidateQueries({ queryKey: key }); };

  const status = useMutation({
    mutationFn: (v: { to: Action; key: string; reason: string }) => client.post("billing", `/v1/subscriptions/${id}/${v.to}`, { reason: v.reason }, { idempotencyKey: v.key }),
    onSuccess: done("Saved"),
    onError: report("The plan could not be changed."),
  });
  const change = useMutation({
    mutationFn: () => client.post("billing", `/v1/subscriptions/${id}/change-plan`, { product_id: next.product, price_rule_id: next.price }, { idempotencyKey: changing }),
    onSuccess: done("Changed from the next bill on"),
    onError: report("The plan could not be changed."),
  });
  const join = useMutation({
    mutationFn: () => client.post("billing", `/v1/subscriptions/${id}/promotions`, { promotion_id: offer }, { idempotencyKey: newKey() }),
    onSuccess: done("The offer is added"),
    onError: report("The offer could not be added."),
  });

  const p = q.data;
  if (!p) {
    return (
      <div className="self-stretch flex flex-col gap-3 text-xs">
        <button className={`${lightBtn} w-fit`} onClick={onBack}>Back</button>
        {q.isError ? <Notice>{errMessage(q.error, "The plan could not be read.")}</Notice> : <p className="text-slate-500">Loading…</p>}
      </div>
    );
  }
  const joined = p.offers ?? [];
  const now = new Date().toISOString();
  const open = (offers.data ?? []).filter(
    (o) => o.status === "ACTIVE" && o.brand_id === p.brand_id && o.product_ids.includes(p.product_id) && Date.parse(o.enrol_from) <= Date.parse(now) && Date.parse(o.enrol_until) >= Date.parse(now) && !joined.some((j) => j.promotion.promotion_id === o.promotion_id),
  );
  const ask = (to: Action) => setAction({ to, key: newKey() });

  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-slate-800 text-sm font-bold">{p.line_reference}</h3>
          <StatusPill status={p.status} />
          <button className={`${lightBtn} ml-auto`} onClick={onBack}>Back</button>
        </div>
        <p className="leading-5">
          <b>{p.plan_name}</b>, {formatMoney(p.amount_minor_units, p.currency_code)} a month since {day(p.started_on)}. {p.status === "ACTIVE" && `Next bill on ${day(p.next_bill_on)}.`}{p.status === "CANCELLED" && `Ended on ${day(p.cancelled_at)}.`}
          {p.status_reason && <><br /><span className="text-slate-500">Reason: {p.status_reason}</span></>}
        </p>
        {p.status !== "CANCELLED" && (
          <div className="flex flex-wrap gap-2">
            <button className={lightBtn} onClick={() => setChanging(newKey())}>Change plan</button>
            {p.status === "ACTIVE" ? <button className={lightBtn} onClick={() => ask("suspend")}>Pause billing</button> : <button className={lightBtn} onClick={() => ask("resume")}>Resume billing</button>}
            <button className={lightBtn} onClick={() => ask("cancel")}>End the plan</button>
          </div>
        )}
      </section>
      {changing && (
        <section className={card}>
          <h3 className="text-slate-800 text-sm font-bold">Change plan</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><PlanAndPrice value={next} onChange={setNext} /></div>
          <Notice tone="slate">Billed from the next bill on. Bills already made do not change. Change the plan at the carrier too: this does not do it. An offer that does not cover the new plan gives no discount while the line is on it.</Notice>
          <div className="flex gap-2">
            <button className={lightBtn} onClick={() => setChanging("")}>Back</button>
            <button className={primaryBtn} disabled={!next.price || change.isPending} onClick={() => change.mutate()}>{change.isPending ? "Working…" : "Change the plan"}</button>
          </div>
        </section>
      )}
      <section className={card}>
        <h3 className="text-slate-800 text-sm font-bold">Discount offers</h3>
        {joined.length === 0 && <p className="text-slate-500">None.</p>}
        {joined.map((j) => (
          <p key={j.enrolment_id} className="flex flex-wrap items-center gap-2">
            <b>{j.promotion.name}</b> {formatBps(j.promotion.percent_bps)} off, {j.paid_cycles} of {j.promotion.max_paid_cycles} paid bills used <StatusPill status={j.status} />
            {j.unpaid_cycles > 0 && <span className="text-amber-700">A discounted bill is unpaid: no more discount until it is paid.</span>}
          </p>
        ))}
        {p.status === "ACTIVE" && open.length > 0 && (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Add an offer">
              <select aria-label="Add an offer" value={offer} onChange={(e) => setOffer(e.target.value)} className={inputClass}>
                <option value="">Choose</option>
                {open.map((o) => <option key={o.promotion_id} value={o.promotion_id}>{o.name} ({formatBps(o.percent_bps)} off, {o.max_paid_cycles} paid bills)</option>)}
              </select>
            </Field>
            <button className={primaryBtn} disabled={!offer || join.isPending} onClick={() => join.mutate()}>Add</button>
          </div>
        )}
      </section>
      {action && (
        <ReasonDialog title={ACTIONS[action.to].title} subtitle={ACTIONS[action.to].what} confirmLabel={ACTIONS[action.to].button} destructive={action.to === "cancel"} pending={status.isPending} onClose={() => setAction(null)} onConfirm={(reason) => status.mutate({ ...action, reason })} />
      )}
    </div>
  );
}
