"use client";

/**
 * A brand's fees (ZN-CLO-61-DEC-001). Every fee is off until the tenant publishes
 * a rule for it, and nothing is filled in for them: amounts, wording, sign-offs
 * and legal reviews are typed. Billing lists whatever is missing on publish.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf } from "@/lib/admin/envelope";
import { today } from "@/lib/admin/dates";
import { decimalText, formatBps, formatMoney, minorUnitExponent, parseDecimal, parseMoney } from "@/lib/admin/money";
import { FEE_TYPES, type FeeCharge, type FeeRule, type LegalReview, type SignOff } from "@/lib/admin/revenue";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { CurrencySelect } from "@/app/dashboards/CodeFields";
import { report, usePeople, useRevenue } from "./context";
import { Cell, DataTable, Notice, PAGE, ReasonDialog, card, day, lightBtn, newKey, primaryBtn } from "./shared";
import { PlanPicker, tomorrow, usePlanName } from "./plans";

type Step = "submit" | "publish" | "suspend" | "retire";
const STEP_LABEL: Record<Step, string> = { submit: "Send for review", publish: "Publish", suspend: "Stop for now", retire: "End for good" };

/** The steps billing allows from each status (usecase/recurring/fee.go feeSteps). */
function steps(r: FeeRule): Step[] {
  switch (r.status) {
    case "DRAFT": return ["submit", "publish", "retire"];
    case "REVIEW": return ["publish", "retire"];
    case "PUBLISHED": return r.kind === "CHARGE" ? ["suspend", "retire"] : ["retire"];
    case "SUSPENDED": return ["publish", "retire"];
    default: return [];
  }
}

const state = (r: FeeRule) => (r.status !== "PUBLISHED" ? r.status : r.effective_from > today() ? "SCHEDULED" : "ACTIVE");

function price(r: FeeRule): string {
  if (r.kind === "PROMISED_FREE") return "Promised free";
  if (r.percent_bps) return `${formatBps(r.percent_bps)} of what is late, at most ${formatMoney(r.max_minor_units, r.currency_code)}`;
  return r.amount_minor_units ? formatMoney(r.amount_minor_units, r.currency_code) : "No amount yet";
}

export default function Fees({ brand }: { brand: string }) {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const planName = usePlanName();
  const qc = useQueryClient();
  const [form, setForm] = useState<{ type: string; from?: FeeRule } | null>(null);
  const [move, setMove] = useState<{ step: Step; of: FeeRule; key: string } | null>(null);

  const key = ["revenue", tenant, "fee-rules", brand];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => listOf<FeeRule>(await client.get("billing", `/v1/fee-rules?brand_id=${brand}`), "data"),
  });
  const step = useMutation({
    mutationFn: ({ reason, m }: { reason: string; m: NonNullable<typeof move> }) =>
      client.post("billing", `/v1/fee-rules/${m.of.fee_rule_id}/${m.step}`, { reason }, { idempotencyKey: m.key }),
    onSuccess: () => { toast.success("Saved"); setMove(null); void qc.invalidateQueries({ queryKey: key }); },
    onError: report("That could not be saved."),
  });

  if (form) {
    return <FeeForm brand={brand} type={form.type} from={form.from} onClose={() => setForm(null)} onSaved={() => { setForm(null); void qc.invalidateQueries({ queryKey: key }); }} />;
  }

  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      <Notice tone="slate">
        Every fee is off until you publish a rule for it. A charge needs sign-offs and a legal review for each state; customers in other states are not charged. A new fee reaches only customers who join on or after its start.
      </Notice>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <Notice>The fees could not be read.</Notice>}
      {q.isSuccess && Object.entries(FEE_TYPES).map(([type, name]) => {
        const rules = q.data.filter((r) => r.fee_type === type);
        const on = rules.find((r) => state(r) === "ACTIVE");
        return (
          <section key={type} className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-slate-800 text-sm font-bold">{name}</h3>
              {on ? <StatusPill status="ACTIVE" /> : <span className="text-slate-500">Off: nobody is charged</span>}
              <button className={`${lightBtn} ml-auto`} onClick={() => setForm({ type, from: rules[0] })}>{rules.length ? "Write a new version" : "Set up"}</button>
            </div>
            {rules.map((r) => (
              <div key={r.fee_rule_id} className="border border-slate-200 rounded-xl p-3 flex flex-wrap items-start gap-3">
                <div className="flex-1 min-w-[220px] leading-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-slate-800">Version {r.rule_version}: {price(r)}</b>
                    <StatusPill status={state(r)} />
                  </div>
                  <div>From {day(r.effective_from)}, {r.product_ids?.length ? r.product_ids.map(planName).join(", ") : "every plan"}{r.grace_days !== undefined && `, ${r.grace_days} days after the due date`}{r.refundable && ", can be refunded"}</div>
                  {r.legal_reviews?.length ? <div>States: {r.legal_reviews.map((l) => `${l.jurisdiction_code} until ${day(l.valid_until)}`).join(", ")}</div> : null}
                  {r.disclosure && <div>“{r.disclosure}”</div>}
                  <div className="text-slate-500">Written by {who(r.created_by)}{r.published_by && `, published by ${who(r.published_by)}`}{r.status_reason && `. ${r.status_reason}`}</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {steps(r).map((s) => <button key={s} className={lightBtn} onClick={() => setMove({ step: s, of: r, key: newKey() })}>{r.status === "SUSPENDED" && s === "publish" ? "Start again" : STEP_LABEL[s]}</button>)}
                </div>
              </div>
            ))}
          </section>
        );
      })}
      <Charged />
      {move && (
        <ReasonDialog
          title={`${STEP_LABEL[move.step]}: ${FEE_TYPES[move.of.fee_type]} fee`}
          subtitle={`Version ${move.of.rule_version}, ${price(move.of)}, from ${day(move.of.effective_from)}`}
          confirmLabel={STEP_LABEL[move.step]}
          destructive={move.step === "suspend" || move.step === "retire"}
          pending={step.isPending}
          onClose={() => setMove(null)}
          onConfirm={(reason) => step.mutate({ reason, m: move })}
        >
          {move.step === "publish" && move.of.kind === "PROMISED_FREE" && <Notice>Customers who join under this promise keep it, even after you end it.</Notice>}
          {move.step === "suspend" && <Notice tone="slate">It stops at once, also for fees that are waiting for the next bill.</Notice>}
        </ReasonDialog>
      )}
    </div>
  );
}

/** Fees customers were charged. One that is not on a bill yet can be waived. */
function Charged() {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const [page, setPage] = useState(0);
  const [waiving, setWaiving] = useState<{ of: FeeCharge; key: string } | null>(null);
  const q = useQuery({
    queryKey: ["revenue", tenant, "fees", page],
    queryFn: async () => listOf<FeeCharge>(await client.get("billing", `/v1/fees?limit=${PAGE}&offset=${page * PAGE}`), "data"),
  });
  const waive = useMutation({
    mutationFn: ({ id, k, reason }: { id: string; k: string; reason: string }) => client.post("billing", `/v1/fees/${id}/waive`, { reason }, { idempotencyKey: k }),
    onSuccess: () => { toast.success("Waived. It will not be on the next bill."); setWaiving(null); void qc.invalidateQueries({ queryKey: ["revenue", tenant, "fees"] }); },
    onError: report("The fee could not be waived."),
  });
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-slate-800 text-sm font-bold">Fees charged, all brands</h3>
      <DataTable
        heads={["Fee", "Amount", "Tax", "Happened", "Account", "Status", ""]}
        rows={q.data ?? []}
        loading={q.isLoading}
        error={q.error}
        empty="No customer has been charged a fee."
        page={page}
        onPage={setPage}
        render={(c) => (
          <tr key={c.fee_charge_id}>
            <Cell>{c.label}<div className="text-slate-500">{FEE_TYPES[c.fee_type] ?? c.fee_type}</div></Cell>
            <Cell>{formatMoney(c.amount_minor_units, c.currency_code)}</Cell>
            <Cell>{formatMoney(c.tax_minor_units, c.currency_code)}</Cell>
            <Cell>{day(c.occurred_at)}</Cell>
            <Cell className="font-mono">{c.account_id.slice(0, 8)}</Cell>
            <Cell><StatusPill status={c.status} />{c.waived_reason && <div className="text-slate-500 mt-1">{c.waived_reason}</div>}</Cell>
            <Cell>{c.status === "PENDING" && <button className={lightBtn} onClick={() => setWaiving({ of: c, key: newKey() })}>Waive</button>}</Cell>
          </tr>
        )}
      />
      {waiving && (
        <ReasonDialog title="Waive this fee" subtitle={`${waiving.of.label}, ${formatMoney(waiving.of.amount_minor_units, waiving.of.currency_code)}`} confirmLabel="Waive" pending={waive.isPending} onClose={() => setWaiving(null)} onConfirm={(reason) => waive.mutate({ id: waiving.of.fee_charge_id, k: waiving.key, reason })} />
      )}
    </section>
  );
}

interface LegalDraft { state: string; by: string; on: string; source: string; until: string; max: string }
const NO_ONE: SignOff = { by: "", on: "", reference: "" };

function FeeForm({ brand, type, from, onClose, onSaved }: { brand: string; type: string; from?: FeeRule; onClose: () => void; onSaved: () => void }) {
  const { client } = useRevenue();
  const late = type === "LATE_PAYMENT";
  const places = minorUnitExponent(from?.currency_code ?? "USD");
  const money = (n?: number) => (n ? decimalText(n, places) : "");
  const [key] = useState(newKey);
  // A new version starts from the last one's terms, never from its sign-offs:
  // those were given for the old terms.
  const [f, setF] = useState({
    kind: from?.kind ?? "CHARGE",
    start: "",
    products: from?.product_ids ?? [],
    by: from?.percent_bps ? "PERCENT" : "AMOUNT",
    amount: money(from?.amount_minor_units),
    percent: from?.percent_bps ? decimalText(from.percent_bps, 2) : "",
    max: money(from?.max_minor_units),
    currency: from?.currency_code ?? "",
    grace: from?.grace_days !== undefined ? String(from.grace_days) : "",
    refundable: from?.refundable ?? false,
    label: from?.label ?? "",
    disclosure: from?.disclosure ?? "",
    terms: from?.terms_reference ?? "",
    seller: from?.seller_legal_name ?? "",
    tax: from?.tax_category ?? "",
    commercial: NO_ONE,
    finance: NO_ONE,
  });
  const [legal, setLegal] = useState<LegalDraft[]>([]);
  const set = (c: Partial<typeof f>) => setF({ ...f, ...c });
  const charge = f.kind === "CHARGE";
  const percent = late && f.by === "PERCENT";

  const amount = parseMoney(f.amount, f.currency);
  const bps = parseDecimal(f.percent, 2);
  const max = parseMoney(f.max, f.currency);
  const grace = parseDecimal(f.grace, 0);
  let problem = "";
  if (charge) {
    if (!percent && f.amount && !amount) problem = "Type the amount as 12.50.";
    if (percent && f.percent && (!bps || bps > 10000)) problem = "Type a percentage from 0.01 to 100.";
    if (percent && f.max && !max) problem = "Type the most it can be as 12.50.";
    if (late && f.grace && grace === null) problem = "Type the days after the due date as a whole number.";
    if ((f.amount || f.max) && !f.currency) problem = "Choose the currency.";
    if (legal.some((l) => l.max && !parseMoney(l.max, f.currency))) problem = "Type each legal limit as 12.50, or leave it empty.";
  }

  const save = useMutation({
    mutationFn: () => {
      const reviews: LegalReview[] = legal.map((l) => ({
        jurisdiction_code: l.state.trim().toUpperCase(), by: l.by.trim(), on: l.on, source: l.source.trim(), valid_until: l.until,
        ...(l.max && { max_minor_units: parseMoney(l.max, f.currency) ?? 0 }),
      }));
      return client.post(
        "billing",
        "/v1/fee-rules",
        {
          brand_id: brand, fee_type: type, kind: f.kind, effective_from: f.start, label: f.label.trim(), disclosure: f.disclosure.trim(),
          terms_reference: f.terms.trim(), commercial_sign_off: f.commercial, finance_sign_off: f.finance,
          ...(f.products.length > 0 && { product_ids: f.products }),
          ...(charge && {
            ...(percent ? { percent_bps: bps ?? 0, max_minor_units: max ?? 0 } : { amount_minor_units: amount ?? 0 }),
            currency_code: f.currency, refundable: f.refundable, seller_legal_name: f.seller.trim(), tax_category: f.tax.trim(), legal_reviews: reviews,
            ...(late && grace !== null && f.grace && { grace_days: grace }),
          }),
        },
        { idempotencyKey: key },
      );
    },
    onSuccess: () => { toast.success("Saved as a draft. Nobody is charged until you publish it."); onSaved(); },
    onError: report("The fee could not be saved."),
  });

  const text = (label: string, value: string, onChange: (v: string) => void, extra: { hint?: string; type?: string; min?: string; max?: string } = {}) => (
    <Field label={label} hint={extra.hint}>
      <input aria-label={label} type={extra.type ?? "text"} min={extra.min} max={extra.max} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} />
    </Field>
  );
  const sign = (label: string, k: "commercial" | "finance") => (
    <fieldset className="border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
      <legend className="font-semibold px-1">{label}</legend>
      {text("Who agreed", f[k].by, (by) => set({ [k]: { ...f[k], by } }))}
      {text("When", f[k].on, (on) => set({ [k]: { ...f[k], on } }), { type: "date", max: today() })}
      {text("Where it is recorded", f[k].reference, (reference) => set({ [k]: { ...f[k], reference } }))}
    </fieldset>
  );
  const review = (i: number, c: Partial<LegalDraft>) => setLegal(legal.map((l, n) => (n === i ? { ...l, ...c } : l)));

  return (
    <section className={card}>
      <div className="flex items-center justify-between">
        <h3 className="text-slate-800 text-sm font-bold">{FEE_TYPES[type]} fee: new version</h3>
        <button className={lightBtn} onClick={onClose}>Close</button>
      </div>
      <fieldset className="flex flex-wrap gap-4">
        <legend className="font-semibold mb-1">What it does</legend>
        <label className="flex items-center gap-2"><input type="radio" name="kind" checked={charge} onChange={() => set({ kind: "CHARGE" })} /> Charges customers</label>
        <label className="flex items-center gap-2"><input type="radio" name="kind" checked={!charge} onChange={() => set({ kind: "PROMISED_FREE" })} /> Promises that it is free</label>
      </fieldset>
      {charge && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {late && (
            <Field label="Worked out as">
              <select aria-label="Worked out as" value={f.by} onChange={(e) => set({ by: e.target.value })} className={inputClass}>
                <option value="AMOUNT">A fixed amount</option>
                <option value="PERCENT">A percentage of what is late</option>
              </select>
            </Field>
          )}
          {percent ? text("Percentage", f.percent, (v) => set({ percent: v })) : text("Amount", f.amount, (v) => set({ amount: v }), { hint: "Before tax." })}
          {percent && text("At most", f.max, (v) => set({ max: v }))}
          <Field label="Currency"><CurrencySelect aria-label="Currency" value={f.currency} onChange={(currency) => set({ currency })} className={inputClass} /></Field>
          {late && text("Days after the due date", f.grace, (v) => set({ grace: v }))}
        </div>
      )}
      <PlanPicker value={f.products} onChange={(products) => set({ products })} required={late && charge} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {text("Starts on", f.start, (v) => set({ start: v }), { type: "date", min: tomorrow() })}
        {text("Words on the bill", f.label, (v) => set({ label: v }))}
        {text("Terms reference", f.terms, (v) => set({ terms: v }), { hint: "The version or address of your published terms." })}
        {charge && text("Company that sells to the customer", f.seller, (v) => set({ seller: v }), { hint: "Its full legal name." })}
        {charge && text("Tax category", f.tax, (v) => set({ tax: v }))}
      </div>
      <Field label="What customers are told before they pay"><textarea aria-label="What customers are told before they pay" rows={3} value={f.disclosure} onChange={(e) => set({ disclosure: e.target.value })} className={inputClass} /></Field>
      {charge && <label className="flex items-center gap-2"><input type="checkbox" checked={f.refundable} onChange={(e) => set({ refundable: e.target.checked })} /> Given back when the bill is refunded</label>}
      {sign("Commercial sign-off", "commercial")}
      {charge && sign("Finance sign-off", "finance")}
      {charge && (
        <>
          {legal.map((l, i) => (
            <fieldset key={i} className="border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <legend className="font-semibold px-1">Legal review {i + 1}</legend>
              {text("State", l.state, (v) => review(i, { state: v }), { hint: "Such as US-NY." })}
              {text("Reviewed by", l.by, (v) => review(i, { by: v }))}
              {text("Reviewed on", l.on, (v) => review(i, { on: v }), { type: "date", max: today() })}
              {text("Law or opinion it rests on", l.source, (v) => review(i, { source: v }))}
              {text("Valid until", l.until, (v) => review(i, { until: v }), { type: "date" })}
              {text("Legal limit", l.max, (v) => review(i, { max: v }), { hint: "Leave empty if there is none." })}
              <button className={`${lightBtn} w-fit`} onClick={() => setLegal(legal.filter((_, n) => n !== i))}>Remove</button>
            </fieldset>
          ))}
          <button className={`${lightBtn} w-fit`} onClick={() => setLegal([...legal, { state: "", by: "", on: "", source: "", until: "", max: "" }])}>Add a legal review for a state</button>
        </>
      )}
      {problem && <p role="alert" className="text-rose-600">{problem}</p>}
      <p className="text-slate-500">You can save it before everything is filled in. Publishing tells you what is still missing. A saved version cannot be edited; write a new one instead.</p>
      <button className={`${primaryBtn} w-fit`} disabled={!f.start || f.start < tomorrow() || !!problem || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save as a draft"}</button>
    </section>
  );
}
