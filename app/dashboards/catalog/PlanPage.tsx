"use client";

/**
 * One plan and the steps before it can be sold. The catalogue works out whether
 * it may be sold; nothing here can set that.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { decimalText, minorUnitExponent, parseMoney } from "@/lib/admin/money";
import { PRODUCT_TRANSITIONS } from "@/lib/admin/transitions";
import { Field, Modal, ModalActions, StatusPill, TransitionButtons, inputClass, inputMonoClass } from "@/components/admin/primitives";
import { Notice, card, day, lightBtn, primaryBtn } from "@/components/admin/revenue/shared";
import { usePeople } from "@/components/admin/revenue/context";
import { CountrySelect } from "../CodeFields";
import { AllowanceFields, allowanceForm, allowanceList } from "./AllowanceFields";
import { SERVICES, TYPES, allowanceText, homeOf, priceBody, priceText, usePrices, type Allowance, type Plan, type Price } from "./shared";

interface Mapping {
  internal_sku?: string;
  carrier_code?: string;
  billing_code?: string;
  carrier_mapping_state: string;
  sellable: boolean;
  missing_conditions: string[];
  carrier_proof: { reference?: string; recorded_at?: string; recorded_by?: string };
  mapping_verification: { verified_at?: string; verified_by?: string };
  end_to_end_test: { result: string; reference?: string; recorded_at?: string; recorded_by?: string };
  commercial_approval: { reference?: string; approved_at?: string; approved_by?: string };
}

type Dialog = { kind: "price"; price?: Price } | { kind: "allowances" | "codes" | "proof" | "test" | "approval" };

export function PlanPage({ plan, onBack }: { plan: Plan; onBack: () => void }) {
  const qc = useQueryClient();
  const who = usePeople();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const base = `/v1/products/${plan.id}`;
  const prices = usePrices(plan.id);
  const allowances = useQuery({
    queryKey: ["catalog", "allowances", plan.id],
    queryFn: () => api.get<{ allowances: Allowance[]; recorded_at?: string; recorded_by?: string }>("catalogue", `${base}/allowances`),
  });
  const mapping = useQuery({ queryKey: ["catalog", "mapping", plan.id], queryFn: () => api.get<Mapping>("catalogue", `${base}/carrier-mapping`) });
  const send = useMutation({
    mutationFn: (r: { method: "post" | "put" | "patch"; path: string; body: object; done: string }) => api[r.method]("catalogue", r.path, r.body),
    onSuccess: (_, r) => {
      toast.success(r.done);
      setDialog(null);
      qc.invalidateQueries({ queryKey: ["catalog"] });
      qc.invalidateQueries({ queryKey: ["revenue"] });
    },
    onError: (e) => toast.error(errMessage(e, "It could not be saved")),
  });

  const m = mapping.data;
  const list = allowances.data?.allowances ?? [];
  const older = m?.carrier_mapping_state === "EXEMPT_LEGACY";
  const codes = !!m?.carrier_code && !!m.billing_code;
  const verified = m?.carrier_mapping_state === "VERIFIED";
  const test = m?.end_to_end_test;
  const priced = (prices.data ?? []).length > 0;
  const retired = plan.status === "RETIRED";
  const canChangeContents = !retired && (["DRAFT", "REVIEW"].includes(plan.status) || (allowances.isSuccess && list.length === 0));
  const stamp = (at?: string, by?: string) => (at ? `${day(at)}, ${who(by)}` : "");
  const error = prices.error ?? allowances.error ?? mapping.error;

  return (
    <div className="self-stretch flex flex-col gap-5 text-xs text-slate-700">
      <div className={card}>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={onBack} className={lightBtn}>All plans</button>
          <h3 className="text-slate-800 text-base font-bold">{plan.product_name}</h3>
          <span className="text-slate-500">{TYPES[plan.product_type] ?? plan.product_type}</span>
          <StatusPill status={plan.status} />
          <div className="ml-auto">
            <TransitionButtons table={PRODUCT_TRANSITIONS} status={plan.status} pending={send.isPending}
              onAction={(action) => send.mutate({ method: "patch", path: base, body: { action }, done: "Status changed" })} />
          </div>
        </div>
        {m && (m.sellable && plan.status === "ACTIVE" ? <Notice tone="green">This plan can be sold.</Notice>
          : retired ? <Notice tone="slate">This plan is retired.</Notice>
          : <Notice>Not for sale yet. {m.sellable ? "Every step is done. Submit and activate the plan to sell it." : "Finish the steps below."}</Notice>)}
        {older && !retired && <p className="text-slate-500">This plan was on sale before the carrier steps existed, so it can be sold without them.</p>}
      </div>
      {error && <p className="text-rose-600">{errMessage(error, "The plan could not be read")}</p>}

      <ol className={card}>
        <Step n={1} title="Price" done={priced} loading={prices.isLoading}
          text={priced ? prices.data!.map((p) => (
            <span key={p.id} className="flex items-center gap-2">{priceText(p)}
              {!retired && p.charge_structure !== "USAGE_BASED" && <button type="button" aria-label={`Change ${priceText(p)}`} onClick={() => setDialog({ kind: "price", price: p })} className="text-sky-700 font-semibold cursor-pointer">Change</button>}
            </span>)) : "No price yet. The plan cannot be ordered without one."}
          action={!priced && !retired && <button type="button" onClick={() => setDialog({ kind: "price" })} className={primaryBtn}>Add price</button>} />
        <Step n={2} title="What it includes" done={list.length > 0} loading={allowances.isLoading} stamp={stamp(allowances.data?.recorded_at, allowances.data?.recorded_by)}
          text={list.length ? list.map((a) => <span key={a.service}>{SERVICES[a.service]}: {allowanceText(a)}</span>) : "Nothing recorded yet."}
          action={canChangeContents && <button type="button" onClick={() => setDialog({ kind: "allowances" })} className={list.length ? lightBtn : primaryBtn}>{list.length ? "Change" : "Add"}</button>} />
        <Step n={3} title="Carrier codes" done={codes} loading={mapping.isLoading}
          text={codes ? [<span key="c">Carrier plan code: <b className="font-mono">{m!.carrier_code}</b></span>, <span key="b">Billing code: <b className="font-mono">{m!.billing_code}</b></span>,
            m!.internal_sku && <span key="s">Our own code: <b className="font-mono">{m!.internal_sku}</b></span>] : older ? "Not needed for this plan." : "Copy them from the carrier's list. Never guess or number them yourself."}
          action={!retired && m && <button type="button" onClick={() => setDialog({ kind: "codes" })} className={codes || older ? lightBtn : primaryBtn}>{codes ? "Change" : "Add codes"}</button>} />
        {!older && (
          <>
            <Step n={4} title="Carrier proof" done={!!m?.carrier_proof.reference} loading={mapping.isLoading} stamp={stamp(m?.carrier_proof.recorded_at, m?.carrier_proof.recorded_by)}
              text={m?.carrier_proof.reference ?? "Where the carrier confirmed these codes: an email, a document or a ticket."}
              action={codes && !retired && <button type="button" onClick={() => setDialog({ kind: "proof" })} className={m?.carrier_proof.reference ? lightBtn : primaryBtn}>{m?.carrier_proof.reference ? "Replace" : "Add proof"}</button>} />
            <Step n={5} title="Codes compared with the proof" done={verified} loading={mapping.isLoading} stamp={stamp(m?.mapping_verification.verified_at, m?.mapping_verification.verified_by)}
              text={verified ? "They match." : "Open the proof and compare both codes letter by letter."}
              action={!!m?.carrier_proof.reference && !verified && !retired && <button type="button" disabled={send.isPending} onClick={() => send.mutate({ method: "post", path: `${base}/carrier-mapping/verification`, body: {}, done: "Recorded" })} className={primaryBtn}>They match</button>} />
            <Step n={6} title="Full test" done={test?.result === "PASSED"} failed={test?.result === "FAILED"} loading={mapping.isLoading} stamp={stamp(test?.recorded_at, test?.recorded_by)}
              text={test?.reference ? `${test.result === "PASSED" ? "Passed" : "Failed"}: ${test.reference}` : "A real line was activated on this plan, and its data, calls, texts and bill were right."}
              action={codes && !retired && <button type="button" onClick={() => setDialog({ kind: "test" })} className={test?.result === "PASSED" ? lightBtn : primaryBtn}>Record a test</button>} />
            <Step n={7} title="Business approval" done={!!m?.commercial_approval.reference} loading={mapping.isLoading} stamp={stamp(m?.commercial_approval.approved_at, m?.commercial_approval.approved_by)}
              text={m?.commercial_approval.reference ?? (priced && list.length ? "The price and what the plan includes are approved." : "Add the price and what it includes first.")}
              action={codes && priced && list.length > 0 && !retired && <button type="button" onClick={() => setDialog({ kind: "approval" })} className={m?.commercial_approval.reference ? lightBtn : primaryBtn}>{m?.commercial_approval.reference ? "Replace" : "Record approval"}</button>} />
          </>
        )}
      </ol>

      {dialog?.kind === "price" && <PriceDialog plan={plan} approved={!!m?.commercial_approval.reference} price={dialog.price} pending={send.isPending} onClose={() => setDialog(null)} onSave={send.mutate} />}
      {dialog?.kind === "allowances" && <AllowanceDialog list={list} approved={!!m?.commercial_approval.reference} pending={send.isPending} onClose={() => setDialog(null)}
        onSave={(l) => send.mutate({ method: "put", path: `${base}/allowances`, body: { allowances: l }, done: "Saved" })} onSale={plan.status === "ACTIVE"} />}
      {dialog?.kind === "codes" && m && <CodesDialog m={m} onSale={plan.status === "ACTIVE" && m.sellable} pending={send.isPending} onClose={() => setDialog(null)}
        onSave={(body) => send.mutate({ method: "put", path: `${base}/carrier-mapping`, body, done: "Codes saved" })} />}
      {(dialog?.kind === "proof" || dialog?.kind === "approval") && (
        <ReferenceDialog title={dialog.kind === "proof" ? "Carrier proof" : "Business approval"} pending={send.isPending} onClose={() => setDialog(null)}
          label={dialog.kind === "proof" ? "Where is the proof?" : "Where is the approval?"} hint="An email subject and date, a document name or a ticket number. No passwords or customer details."
          warn={dialog.kind === "proof" && verified ? "The codes must be compared again after this." : ""}
          onSave={(reference) => send.mutate({ method: "post", path: `${base}/carrier-mapping/${dialog.kind === "proof" ? "carrier-proof" : "commercial-approval"}`, body: { reference }, done: "Recorded" })} />
      )}
      {dialog?.kind === "test" && <ReferenceDialog title="Full test" label="Which test?" hint="The date and where the result is kept. Use no full phone or SIM numbers." warn={m?.sellable ? "A failed test stops the sale of this plan at once." : ""}
        pending={send.isPending} onClose={() => setDialog(null)} results
        onSave={(reference, result) => send.mutate({ method: "post", path: `${base}/carrier-mapping/end-to-end-test`, body: { reference, result }, done: "Test recorded" })} />}
    </div>
  );
}

function Step({ n, title, done, failed, loading, text, stamp, action }: {
  n: number; title: string; done: boolean; failed?: boolean; loading: boolean; text: React.ReactNode; stamp?: string; action?: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 border-b border-slate-100 last:border-0 pb-4 last:pb-0">
      <span className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center font-bold ${done ? "bg-emerald-600 text-white" : failed ? "bg-rose-600 text-white" : "bg-slate-200 text-slate-600"}`}>{n}</span>
      <div className="flex-1 min-w-0">
        <div className="font-bold text-slate-800">{title} <span className={`font-semibold ${done ? "text-emerald-700" : failed ? "text-rose-600" : "text-slate-500"}`}>{loading ? "" : done ? "Done" : failed ? "Failed" : "To do"}</span></div>
        <div className="flex flex-col mt-0.5 break-words">{loading ? "Loading..." : text}</div>
        {stamp && <div className="text-slate-500 mt-0.5">{stamp}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </li>
  );
}

function PriceDialog({ plan, price, approved, pending, onSave, onClose }: {
  plan: Plan; price?: Price; approved: boolean; pending: boolean; onClose: () => void;
  onSave: (r: { method: "post" | "patch"; path: string; body: object; done: string }) => void;
}) {
  const currency = price?.currency_code ?? plan.currency_code;
  const [text, setText] = useState(price ? decimalText(price.amount_minor_units, minorUnitExponent(currency)) : "");
  const [country, setCountry] = useState(homeOf(currency));
  const amount = parseMoney(text, currency);
  return (
    <Modal title={price ? "Change the price" : "Add price"} subtitle={plan.product_name} onClose={onClose} width="w-[420px]"
      footer={<ModalActions onCancel={onClose} pending={pending} disabled={!amount || (!price && !country)} confirmLabel="Save"
        onConfirm={() => onSave(price
          ? { method: "patch", path: `/v1/price-rules/${price.id}`, body: { amount_minor_units: amount, currency_code: currency, rounding_policy_id: "rp_half_up_2" }, done: "Price changed" }
          : { method: "post", path: "/v1/price-rules", body: priceBody(plan.id, amount!, currency, country, plan.charge_structure !== "ONE_TIME"), done: "Price added" })} />}>
      {price && <p>Lines already on this plan and orders already placed keep their price. The new one is for sales from now on.</p>}
      {approved && <Notice>The business approval was for the old price. Record the approval of the new price after this.</Notice>}
      <Field label={`Price before tax, ${currency}${plan.charge_structure === "ONE_TIME" ? ", once" : ", every month"}`}>
        <input aria-label="Price" inputMode="decimal" placeholder="20.00" value={text} onChange={(e) => setText(e.target.value)} className={inputClass} />
      </Field>
      {!price && <Field label="Country"><CountrySelect value={country} onChange={setCountry} className={inputClass} /></Field>}
    </Modal>
  );
}

function AllowanceDialog({ list, approved, onSale, pending, onSave, onClose }: { list: Allowance[]; approved: boolean; onSale: boolean; pending: boolean; onSave: (l: Allowance[]) => void; onClose: () => void }) {
  const [form, setForm] = useState(allowanceForm(list));
  const next = allowanceList(form);
  return (
    <Modal title="What it includes" subtitle="As customers see it, for each month or purchase." onClose={onClose} width="w-[560px]"
      footer={<ModalActions onCancel={onClose} onConfirm={() => onSave(next!)} confirmLabel="Save" pending={pending} disabled={!next?.length} />}>
      <AllowanceFields value={form} onChange={setForm} />
      {onSale && <Notice>This plan is on sale, so you can record this only once. Check it against the website first.</Notice>}
      {approved && <Notice>The business approval must be given again after this.</Notice>}
    </Modal>
  );
}

function CodesDialog({ m, onSale, pending, onSave, onClose }: { m: Mapping; onSale: boolean; pending: boolean; onSave: (b: object) => void; onClose: () => void }) {
  const [f, setF] = useState({ carrier_code: m.carrier_code ?? "", billing_code: m.billing_code ?? "", internal_sku: m.internal_sku ?? "" });
  const [sure, setSure] = useState(false);
  return (
    <Modal title="Carrier codes" onClose={onClose} width="w-[460px]"
      footer={<ModalActions onCancel={onClose} pending={pending} confirmLabel="Save codes" destructive={onSale}
        disabled={!f.carrier_code.trim() || !f.billing_code.trim() || (onSale && !sure)}
        onConfirm={() => onSave({ carrier_code: f.carrier_code.trim(), billing_code: f.billing_code.trim(), ...(f.internal_sku.trim() ? { internal_sku: f.internal_sku.trim() } : {}) })} />}>
      <Field label="Carrier plan code" hint="Exactly as the carrier wrote it."><input aria-label="Carrier plan code" value={f.carrier_code} onChange={(e) => setF({ ...f, carrier_code: e.target.value })} className={inputMonoClass} /></Field>
      <Field label="Billing code" hint="From the carrier's list too."><input aria-label="Billing code" value={f.billing_code} onChange={(e) => setF({ ...f, billing_code: e.target.value })} className={inputMonoClass} /></Field>
      <Field label="Our own code (optional)"><input aria-label="Our own code" value={f.internal_sku} onChange={(e) => setF({ ...f, internal_sku: e.target.value })} className={inputMonoClass} /></Field>
      {onSale ? (
        <>
          <Notice>This plan is on sale. Saving codes stops its sale until proof, comparison, test and approval are recorded.</Notice>
          <label className="flex items-center gap-2"><input type="checkbox" aria-label="Stop selling it" checked={sure} onChange={(e) => setSure(e.target.checked)} /> Stop selling it until every step is done</label>
        </>
      ) : m.carrier_code && <Notice>The proof, comparison, test and approval must be recorded again after a change.</Notice>}
    </Modal>
  );
}

function ReferenceDialog({ title, label, hint, warn, results = false, pending, onSave, onClose }: {
  title: string; label: string; hint: string; warn: string; results?: boolean; pending: boolean; onSave: (reference: string, result: string) => void; onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  return (
    <Modal title={title} onClose={onClose} width="w-[460px]"
      footer={<ModalActions onCancel={onClose} onConfirm={() => onSave(text.trim(), result)} confirmLabel="Record" pending={pending} disabled={!text.trim() || (results && !result)} />}>
      {results && (
        <Field label="Result">
          <select aria-label="Result" value={result} onChange={(e) => setResult(e.target.value)} className={inputClass}>
            <option value="">Choose</option><option value="PASSED">Passed</option><option value="FAILED">Failed</option>
          </select>
        </Field>
      )}
      <Field label={label} hint={hint}><input aria-label={label} maxLength={255} value={text} onChange={(e) => setText(e.target.value)} className={inputClass} /></Field>
      {warn && <Notice>{warn}</Notice>}
    </Modal>
  );
}
