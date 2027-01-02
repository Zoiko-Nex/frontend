"use client";

/**
 * Changes to a customer's line: suspend, resume, new SIM, new plan, new number, turn off.
 * The server takes them only on this member of staff's open identity check, and
 * a change counts as done only when the carrier's own record shows it.
 */

import React, { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { formatMoney } from "@/lib/admin/money";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { Notice, ReasonDialog, day, lightBtn, newKey } from "@/components/admin/revenue/shared";
import { usePrices, type Plan } from "./catalog/shared";

export interface Line {
  sim_id: string;
  msisdn: string;
  masked_iccid: string;
  sim_type: string;
  status: string;
  created_at: string;
}

export interface LineAction {
  line_action_id: string;
  sim_id: string;
  kind: Kind;
  reason: string;
  msisdn: string;
  new_masked_iccid?: string;
  plan_name?: string;
  new_msisdn?: string;
  status: "REQUESTED" | "SENT" | "NEEDS_ATTENTION" | "DONE" | "REFUSED";
  note?: string;
  requested_at: string;
}

type Kind = "SUSPEND" | "RESUME" | "CHANGE_SIM" | "CHANGE_PLAN" | "CHANGE_NUMBER" | "TURN_OFF";

interface Quote {
  plan: { plan_name: string; amount_minor_units: number; currency_code: string } | null;
  new_plan: { plan_name: string; monthly_minor_units: number; currency_code: string; from: string; offers_that_end: string[] } | null;
  suspended_for_missed_payment: boolean;
}

/** Sends one step of the customer page and shows the page it answers. */
export type Send = (step: string, body: object) => Promise<unknown>;

const NAMES: Record<Kind, string> = { SUSPEND: "Suspend", RESUME: "Resume", CHANGE_SIM: "New SIM", CHANGE_PLAN: "New plan", CHANGE_NUMBER: "New number", TURN_OFF: "Turn off" };
const PILL: Record<LineAction["status"], string> = { REQUESTED: "IN_PROGRESS", SENT: "IN_PROGRESS", NEEDS_ATTENTION: "NEEDS_ATTENTION", DONE: "COMPLETED", REFUSED: "REJECTED" };

export const changeStatus = (a: LineAction) => PILL[a.status];
export const changeName = (a: LineAction) => `${NAMES[a.kind]}${a.plan_name ? ` (${a.plan_name})` : a.new_masked_iccid ? ` (${a.new_masked_iccid})` : a.new_msisdn ? ` (${a.new_msisdn})` : ""}`;

/** Changes that need the customer, not only a reason. The server checks it too. */
const NEEDS_CUSTOMER: Kind[] = ["CHANGE_SIM", "CHANGE_PLAN", "CHANGE_NUMBER"];

const kindsFor = (status: string): Kind[] =>
  status === "ACTIVATED" ? ["SUSPEND", "CHANGE_SIM", "CHANGE_PLAN", "CHANGE_NUMBER", "TURN_OFF"] : status === "SUSPENDED" ? ["RESUME", "CHANGE_SIM", "TURN_OFF"] : [];

export function LineRow({ line, actions, canChange, withCustomer, send, onRefresh, refreshing }: {
  line: Line;
  actions: LineAction[];
  canChange: boolean;
  withCustomer: boolean;
  send: Send;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [closing, setClosing] = useState(false);
  const [usage, setUsage] = useState(false);
  const [code, setCode] = useState(false);
  const inService = !!line.msisdn && (line.status === "ACTIVATED" || line.status === "SUSPENDED");
  const last = actions.find((a) => a.sim_id === line.sim_id);
  const open = last && last.status !== "DONE" && last.status !== "REFUSED" ? last : undefined;
  const kinds = canChange && line.msisdn && !open ? kindsFor(line.status) : [];
  return (
    <li className="py-3 flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-slate-800 break-words">{line.msisdn || "No number yet"}</div>
          <div className="text-slate-500">{line.sim_type === "ESIM" ? "eSIM" : "SIM"} {line.masked_iccid}</div>
        </div>
        <StatusPill status={line.status} size="xs" />
      </div>
      {last && (
        <div className="flex flex-wrap items-center gap-2 bg-slate-50 rounded-lg px-3 py-2">
          <span className="basis-full">
            {changeName(last)}, {day(last.requested_at)}
            {last.status === "SENT" && ": waiting for the carrier"}
            {last.status === "REQUESTED" && ": being sent to the carrier"}
            {last.status === "NEEDS_ATTENTION" && ": the carrier gave no clear answer. Look at the line there."}
            {last.status === "REFUSED" && `: did not happen${last.note ? `, ${last.note}` : ""}`}
          </span>
          <StatusPill status={changeStatus(last)} size="xs" />
          {open && <button type="button" disabled={refreshing} onClick={onRefresh} className={lightBtn}>Check again</button>}
          {open?.status === "NEEDS_ATTENTION" && canChange && <button type="button" onClick={() => setClosing(true)} className={lightBtn}>It did not happen</button>}
        </div>
      )}
      {(kinds.length > 0 || inService) && (
        <div className="flex flex-wrap gap-2">
          {inService && <button type="button" aria-expanded={usage} onClick={() => setUsage(!usage)} className={lightBtn}>{usage ? "Hide usage" : "Usage"}</button>}
          {inService && canChange && line.sim_type === "ESIM" && (
            <button type="button" aria-expanded={code} disabled={!withCustomer} title={withCustomer ? undefined : "Check the customer's identity first"} onClick={() => setCode(!code)} className={lightBtn}>{code ? "Hide eSIM code" : "eSIM code"}</button>
          )}
          {kinds.map((k) => {
            const needs = !withCustomer && NEEDS_CUSTOMER.includes(k);
            return <button key={k} type="button" disabled={needs} title={needs ? "Check the customer's identity first" : undefined} onClick={() => setKind(k)} className={lightBtn}>{NAMES[k]}</button>;
          })}
        </div>
      )}
      {usage && inService && <LineUsage simId={line.sim_id} />}
      {code && inService && withCustomer && <ESIMCode simId={line.sim_id} />}
      {kind && <ChangeDialog line={line} kind={kind} send={send} onClose={() => setKind(null)} />}
      {closing && open && <CloseDialog action={open} send={send} onClose={() => setClosing(false)} />}
    </li>
  );
}

interface Quantity { amount: string; unit: string }
interface Usage {
  read_at: string;
  buckets: { category: string; scope: string; limit: Quantity; used: Quantity; remaining: Quantity; blocked: boolean; expires_at?: string }[] | null;
}

const SERVICES: Record<string, string> = { DATA: "Data", VOICE: "Calls", SMS: "Texts" };
const PLACES: Record<string, string> = { HOME: "", HOME_AND_DOMESTIC_ROAMING: "", INTERNATIONAL_ROAMING: " abroad" };
const UNITS: Record<string, string> = { MINUTE: "minutes", SECOND: "seconds", MESSAGE: "texts", UNMAPPED: "(unit not known)" };
const amount = (q: Quantity) => `${q.amount} ${UNITS[q.unit] ?? q.unit}`;

/** What the carrier counts on the line now. Asked for only when staff open it. */
function LineUsage({ simId }: { simId: string }) {
  const { customerId } = React.useContext(CustomerContext);
  const q = useQuery({
    queryKey: ["customers", "line-usage", customerId, simId],
    queryFn: () => api.post<Usage>("customer", `/v1/customers/${customerId}/record/line-usage`, { sim_id: simId }),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const u = q.data;
  return (
    <div className="bg-slate-50 rounded-lg px-3 py-2 flex flex-col gap-2">
      {q.isFetching && <p role="status" className="text-slate-500">Asking the carrier...</p>}
      {q.isError && !q.isFetching && <p role="alert" className="text-rose-600">{errMessage(q.error, "The usage could not be read")}</p>}
      {u && (
        <>
          {!u.buckets?.length && <p>The carrier counts nothing on this line.</p>}
          <ul className="flex flex-col gap-1.5">
            {u.buckets?.map((b, n) => (
              <li key={n}>
                <span className="font-semibold text-slate-800">{SERVICES[b.category] ?? b.category}{PLACES[b.scope] ?? " (kind not known)"}</span>: {amount(b.used)} used, {amount(b.remaining)} left of {amount(b.limit)}
                {b.expires_at && <span className="text-slate-500">, until {day(b.expires_at)}</span>}
                {b.blocked && <span className="text-rose-600 font-semibold">, blocked</span>}
              </li>
            ))}
          </ul>
          <p className="text-slate-500">The carrier&apos;s count at {new Date(u.read_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}. It can lag behind.</p>
        </>
      )}
      <button type="button" disabled={q.isFetching} onClick={() => void q.refetch()} className={`${lightBtn} self-start`}>Read again</button>
    </div>
  );
}

/** The code the customer's phone scans. Whoever has it can take the line, so it is asked for each time and never kept. */
function ESIMCode({ simId }: { simId: string }) {
  const { customerId } = React.useContext(CustomerContext);
  const show = useMutation({
    gcTime: 0,
    mutationFn: () => api.post<{ media_type: string; image_base64: string }>("customer", `/v1/customers/${customerId}/record/esim-code`, { sim_id: simId }),
  });
  return (
    <div className="bg-slate-50 rounded-lg px-3 py-2 flex flex-col gap-2 items-start">
      <p>Only for the customer in front of you or on the line. Anyone who scans it can take over the number. Each showing is recorded with your name.</p>
      {show.data ? (
        // eslint-disable-next-line @next/next/no-img-element -- the picture comes with the answer and must not be cached
        <img alt="eSIM code to scan with the customer's phone" width={220} height={220} src={`data:${show.data.media_type};base64,${show.data.image_base64}`} />
      ) : (
        <button type="button" disabled={show.isPending} onClick={() => show.mutate()} className={lightBtn}>{show.isPending ? "Asking the carrier..." : "Show the code"}</button>
      )}
      {show.isError && <p role="alert" className="text-rose-600">{errMessage(show.error, "The code could not be read")}</p>}
    </div>
  );
}

const INTRO: Record<Kind, string> = {
  SUSPEND: "Calls, texts and data stop until the line is resumed. The monthly plan is not billed while the line is suspended.",
  RESUME: "The line works again and its monthly plan is billed again.",
  CHANGE_SIM: "The number moves to the new SIM and the old SIM stops working.",
  CHANGE_PLAN: "The carrier changes the plan at once and starts its data, calls and texts afresh.",
  CHANGE_NUMBER: "The carrier picks a new number in the area you give. The old number is lost and cannot be asked back. Plan, SIM and locks stay.",
  TURN_OFF: "The line ends for good, its number may be lost, and its monthly plan stops. This cannot be undone.",
};

function ChangeDialog({ line, kind, send, onClose }: { line: Line; kind: Kind; send: Send; onClose: () => void }) {
  const [key] = useState(newKey);
  const [simType, setSimType] = useState("PHYSICAL");
  const [iccid, setIccid] = useState("");
  const [planId, setPlanId] = useState("");
  const [zip, setZip] = useState("");
  const [sure, setSure] = useState(false);
  const withPlan = kind === "CHANGE_PLAN";
  const quote = useNewPlan(line.sim_id, planId, withPlan);
  const now = useQuote(line.sim_id, undefined, !withPlan);
  const next = quote.data?.new_plan;
  const save = useMutation({
    mutationFn: (reason: string) =>
      send("line-actions", {
        request_key: key,
        sim_id: line.sim_id,
        kind,
        reason,
        ...(kind === "CHANGE_SIM" && { new_sim_type: simType, new_iccid: simType === "PHYSICAL" ? iccid.replace(/\D/g, "") : "" }),
        ...(kind === "CHANGE_NUMBER" && { postal_code: zip }),
        ...(withPlan && next && { product_id: planId, price_rule_id: quote.priceId, told_monthly_minor_units: next.monthly_minor_units, told_currency_code: next.currency_code }),
      }),
    onSuccess: onClose,
  });
  const unpaid = kind === "RESUME" && now.data?.suspended_for_missed_payment;
  const ready = kind === "CHANGE_SIM" ? simType === "ESIM" || iccid.replace(/\D/g, "").length >= 18 : withPlan ? !!next : kind === "CHANGE_NUMBER" ? sure && /^\d{5}$/.test(zip) : kind === "TURN_OFF" ? sure : !unpaid;
  return (
    <ReasonDialog
      title={`${NAMES[kind]}: ${line.msisdn}`}
      subtitle={INTRO[kind]}
      label="Why"
      confirmLabel={withPlan && next ? `Change to ${formatMoney(next.monthly_minor_units, next.currency_code)} a month` : NAMES[kind]}
      destructive={kind === "TURN_OFF" || kind === "CHANGE_NUMBER"}
      pending={save.isPending}
      disabled={!ready}
      onConfirm={(reason) => save.mutate(reason)}
      onClose={onClose}
    >
      {kind === "CHANGE_SIM" && (
        <>
          <Field label="New SIM">
            <select aria-label="New SIM" value={simType} onChange={(e) => setSimType(e.target.value)} className={inputClass}>
              <option value="PHYSICAL">SIM card</option>
              <option value="ESIM">eSIM</option>
            </select>
          </Field>
          {simType === "PHYSICAL" ? (
            <Field label="Number printed on the new SIM card">
              <input aria-label="New SIM number" inputMode="numeric" autoComplete="off" value={iccid} onChange={(e) => setIccid(e.target.value)} className={inputClass} />
            </Field>
          ) : (
            <Notice>The next free eSIM is taken from stock. When the change is done, &quot;eSIM code&quot; on this line shows the code for the customer&apos;s phone.</Notice>
          )}
        </>
      )}
      {withPlan && <PlanChoice planId={planId} onPlan={setPlanId} quote={quote} />}
      {!withPlan && now.isError && <p role="alert" className="text-rose-600">{errMessage(now.error, "The plan of this line could not be read")}</p>}
      {!withPlan && now.data && !now.data.plan && <Notice>Billing has no monthly plan for this line, so nothing changes on its bills.</Notice>}
      {unpaid && <Notice>This line is suspended for a missed payment. Take the payment first; see Missed payments.</Notice>}
      {kind === "CHANGE_NUMBER" && (
        <Field label="ZIP code of the area for the new number">
          <input aria-label="ZIP code" inputMode="numeric" autoComplete="off" maxLength={5} value={zip} onChange={(e) => setZip(e.target.value.replace(/\D/g, ""))} className={inputClass} />
        </Field>
      )}
      {(kind === "TURN_OFF" || kind === "CHANGE_NUMBER") && (
        <label className="flex items-center gap-2">
          <input type="checkbox" aria-label="The customer knows this cannot be undone" checked={sure} onChange={(e) => setSure(e.target.checked)} />
          The customer knows this cannot be undone
        </label>
      )}
      {save.isError && <p role="alert" className="text-rose-600">{errMessage(save.error, "The change was not made")}</p>}
    </ReasonDialog>
  );
}

function useQuote(simId: string, plan: { id: string; priceId: string } | undefined, enabled: boolean) {
  const { customerId } = React.useContext(CustomerContext);
  return useQuery({
    queryKey: ["customers", "line-quote", customerId, simId, plan?.id, plan?.priceId],
    queryFn: () => api.post<Quote>("customer", `/v1/customers/${customerId}/record/line-quote`, { sim_id: simId, ...(plan && { product_id: plan.id, price_rule_id: plan.priceId }) }),
    enabled,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export const CustomerContext = React.createContext({ customerId: "" });

/** The price of the line on another plan, from the plan's one monthly price. */
function useNewPlan(simId: string, planId: string, enabled: boolean) {
  const prices = usePrices(planId, enabled && !!planId);
  const monthly = (prices.data ?? []).filter((p) => p.billing_period === "MONTHLY" && p.charge_structure === "RECURRING");
  const priceId = monthly.length === 1 ? monthly[0].id : "";
  const quote = useQuote(simId, { id: planId, priceId }, enabled && !!priceId);
  const problem = prices.isError
    ? errMessage(prices.error, "The price could not be read")
    : prices.data && !priceId
      ? `This plan has ${monthly.length ? "more than one monthly price" : "no monthly price"}, so it cannot be chosen here.`
      : quote.isError
        ? errMessage(quote.error, "The new price could not be worked out")
        : quote.data && !quote.data.plan
          ? "Billing has no monthly plan for this line, so the new price could not be charged. Start its plan in Billing first."
          : "";
  return { data: priceId ? quote.data : undefined, priceId, problem, loading: !!planId && !problem && !quote.data };
}

function PlanChoice({ planId, onPlan, quote }: { planId: string; onPlan: (id: string) => void; quote: ReturnType<typeof useNewPlan> }) {
  const plans = useQuery({
    queryKey: ["catalog", "plans-for-lines"],
    queryFn: async () => ((await api.get<{ products?: Plan[] }>("catalogue", "/v1/products")).products ?? []).filter((p) => p.status === "ACTIVE" && p.sellable && p.product_type !== "ADDON"),
  });
  const { plan, new_plan: next } = quote.data ?? {};
  return (
    <>
      <Field label="New plan">
        <select aria-label="New plan" value={planId} onChange={(e) => onPlan(e.target.value)} className={inputClass}>
          <option value="">{plans.isLoading ? "Loading..." : "Choose a plan"}</option>
          {(plans.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.product_name}</option>)}
        </select>
      </Field>
      {plans.isError && <p role="alert" className="text-rose-600">{errMessage(plans.error, "The plans could not be read")}</p>}
      {plans.data?.length === 0 && <p className="text-slate-500">No plan is ready to sell.</p>}
      {quote.loading && <p className="text-slate-500">Working out the price...</p>}
      {quote.problem && <p role="alert" className="text-rose-600">{quote.problem}</p>}
      {plan && next && (
        <div className="bg-slate-50 rounded-lg px-3 py-2 flex flex-col gap-1">
          <p>Now: {plan.plan_name}, {formatMoney(plan.amount_minor_units, plan.currency_code)} a month.</p>
          <p className="font-bold">New: {next.plan_name}, {formatMoney(next.monthly_minor_units, next.currency_code)} a month from the bill of {day(next.from)}.</p>
          {next.offers_that_end.length > 0 && <p>Ends: {next.offers_that_end.join(", ")}.</p>}
          <p className="text-slate-500">Before taxes and fees. Nothing extra is charged for the rest of this month. Tell the customer this price.</p>
        </div>
      )}
    </>
  );
}

function CloseDialog({ action, send, onClose }: { action: LineAction; send: Send; onClose: () => void }) {
  const save = useMutation({ mutationFn: (reason: string) => send(`line-actions/${action.line_action_id}/close`, { reason }), onSuccess: onClose });
  return (
    <ReasonDialog
      title={`${NAMES[action.kind]} did not happen`}
      subtitle="Only after you looked at the line at the carrier. If the carrier did make the change, it is recorded as done instead."
      label="What did you see at the carrier"
      confirmLabel="Close it"
      pending={save.isPending}
      onConfirm={(reason) => save.mutate(reason)}
      onClose={onClose}
    >
      {save.isError && <p role="alert" className="text-rose-600">{errMessage(save.error, "It was not closed")}</p>}
    </ReasonDialog>
  );
}
