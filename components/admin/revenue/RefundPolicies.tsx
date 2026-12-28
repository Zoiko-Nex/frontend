"use client";

/**
 * A brand's refund terms (founder pack item 61). A version never changes and
 * starts on a later day; a bill keeps the version in force on its issue date. The
 * tenant publishes alone: nobody at ZoikoNex approves it.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf } from "@/lib/admin/envelope";
import { today } from "@/lib/admin/dates";
import { decimalText, parseDecimal } from "@/lib/admin/money";
import { REFUND_CASES, REFUND_PAYS, type RefundPolicy, type RefundRule } from "@/lib/admin/revenue";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { report, usePeople, useRevenue } from "./context";
import { Notice, ReasonDialog, card, day, lightBtn, newKey, primaryBtn } from "./shared";
import { PlanPicker, tomorrow, usePlanName } from "./plans";

/** A rule while it is typed: numbers are text until they are saved. */
interface Draft { case: string; pays: string; percent: string; days: string; proof: boolean; products: string[] }

const toDraft = (r: RefundRule): Draft => ({
  case: r.case,
  pays: r.pays,
  percent: r.percent_bps ? decimalText(r.percent_bps, 2) : "",
  days: r.within_days ? String(r.within_days) : "",
  proof: !!r.proof_required,
  products: r.product_ids ?? [],
});

const toRule = (d: Draft): RefundRule => ({
  case: d.case,
  pays: d.pays,
  ...(d.pays === "PERCENT" && { percent_bps: parseDecimal(d.percent, 2) ?? 0 }),
  ...(d.days && { within_days: parseDecimal(d.days, 0) ?? 0 }),
  ...(d.proof && { proof_required: true }),
  ...(d.products.length > 0 && { product_ids: d.products }),
});

function ruleProblem(d: Draft): string {
  const percent = parseDecimal(d.percent, 2);
  const days = parseDecimal(d.days, 0);
  if (d.pays === "PERCENT" && (!percent || percent > 10000)) return "Type a percentage from 0.01 to 100.";
  if (d.days && !days) return "Type a whole number of days, or leave it empty.";
  if (d.case === "GUARANTEE" && !days) return "A guarantee needs a number of days.";
  return "";
}

function useRuleText() {
  const planName = usePlanName();
  return (r: RefundRule) =>
    [
      `${REFUND_CASES[r.case] ?? r.case}: ${r.pays === "PERCENT" ? `${decimalText(r.percent_bps ?? 0, 2)}%` : (REFUND_PAYS[r.pays] ?? r.pays).toLowerCase()}`,
      r.within_days ? (r.case === "GUARANTEE" ? `if cancelled within ${r.within_days} days of starting` : `within ${r.within_days} days of paying`) : "",
      r.proof_required ? "proof needed" : "",
      r.product_ids?.length ? `only for ${r.product_ids.map(planName).join(", ")}` : "",
    ].filter(Boolean).join(", ");
}

export default function RefundPolicies({ brand }: { brand: string }) {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const ruleText = useRuleText();
  const qc = useQueryClient();
  const [writing, setWriting] = useState(false);
  const [withdrawing, setWithdrawing] = useState<{ of: RefundPolicy; key: string } | null>(null);

  const key = ["revenue", tenant, "refund-policies", brand];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => listOf<RefundPolicy>(await client.get("billing", `/v1/refund-policies?brand_id=${brand}`), "data"),
  });
  const all = q.data ?? [];
  const now = today();
  // Newest first, so the first one that has started is the one in force.
  const current = all.find((p) => !p.withdrawn_at && p.effective_from <= now);
  const state = (p: RefundPolicy) => (p.withdrawn_at ? "WITHDRAWN" : p.effective_from > now ? "SCHEDULED" : p === current ? "ACTIVE" : "RETIRED");

  const withdraw = useMutation({
    mutationFn: ({ id, k, reason }: { id: string; k: string; reason: string }) =>
      client.post("billing", `/v1/refund-policies/${id}/withdraw`, { brand_id: brand, reason }, { idempotencyKey: k }),
    onSuccess: () => { toast.success("Withdrawn. It will not start."); setWithdrawing(null); void qc.invalidateQueries({ queryKey: key }); },
    onError: report("It could not be withdrawn."),
  });

  if (writing) {
    return (
      <PolicyForm
        brand={brand}
        current={current}
        // The newest version still standing is the natural starting point.
        from={all.find((p) => !p.withdrawn_at)}
        onClose={() => setWriting(false)}
        onSaved={() => { setWriting(false); void qc.invalidateQueries({ queryKey: key }); }}
      />
    );
  }

  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto max-w-[640px] leading-5">These terms say how much a customer gets back. A new version starts on a later day and never changes bills already issued.</p>
        <button className={primaryBtn} disabled={!q.isSuccess} onClick={() => setWriting(true)}>Write a new version</button>
      </div>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <Notice>The refund terms could not be read.</Notice>}
      {q.isSuccess && all.length === 0 && <Notice>This brand has no refund terms. Until it has, every refund is an exception: it needs a reason and a second person.</Notice>}
      {all.map((p) => (
        <article key={p.policy_id} className={card}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-slate-800 text-sm font-bold">Version {p.policy_version}</h3>
            <StatusPill status={state(p)} />
            <span className="text-slate-500">{p.effective_from > now ? "Starts" : "Started"} {day(p.effective_from)}</span>
            {state(p) === "SCHEDULED" && <button className={`${lightBtn} ml-auto`} onClick={() => setWithdrawing({ of: p, key: newKey() })}>Withdraw</button>}
          </div>
          <ul className="list-disc pl-5 leading-6">{p.rules.map((r, i) => <li key={i}>{ruleText(r)}</li>)}</ul>
          <p>Told to customers: “{p.disclosure}” <span className="text-slate-500">({p.terms_reference})</span></p>
          <p className="text-slate-500">
            {p.second_person_required ? "A second person approves each refund." : "One authorised person can refund alone."} Published by {who(p.published_by)} on {day(p.created_at)}: {p.reason}
            {p.withdrawn_reason && <> Withdrawn: {p.withdrawn_reason}</>}
          </p>
        </article>
      ))}
      {withdrawing && (
        <ReasonDialog
          title={`Withdraw version ${withdrawing.of.policy_version}`}
          subtitle="It has not started yet. The version in force now stays."
          confirmLabel="Withdraw"
          destructive
          pending={withdraw.isPending}
          onClose={() => setWithdrawing(null)}
          onConfirm={(reason) => withdraw.mutate({ id: withdrawing.of.policy_id, k: withdrawing.key, reason })}
        />
      )}
    </div>
  );
}

function PolicyForm({ brand, current, from, onClose, onSaved }: { brand: string; current?: RefundPolicy; from?: RefundPolicy; onClose: () => void; onSaved: () => void }) {
  const { client } = useRevenue();
  const ruleText = useRuleText();
  const [rules, setRules] = useState<Draft[]>(from?.rules.map(toDraft) ?? [{ case: "CANCELLED", pays: "NONE", percent: "", days: "", proof: false, products: [] }]);
  const [start, setStart] = useState("");
  const [disclosure, setDisclosure] = useState(from?.disclosure ?? "");
  const [terms, setTerms] = useState(from?.terms_reference ?? "");
  const [second, setSecond] = useState(from?.second_person_required ?? true);
  const [reason, setReason] = useState("");
  const [reviewKey, setReviewKey] = useState("");

  const change = (i: number, c: Partial<Draft>) => setRules(rules.map((r, n) => (n === i ? { ...r, ...c } : r)));
  const ready = rules.length > 0 && rules.every((r) => !ruleProblem(r)) && start >= tomorrow() && !!disclosure.trim() && !!terms.trim() && !!reason.trim();

  const save = useMutation({
    mutationFn: () =>
      client.post(
        "billing",
        "/v1/refund-policies",
        { brand_id: brand, effective_from: start, rules: rules.map(toRule), disclosure: disclosure.trim(), terms_reference: terms.trim(), second_person_required: second, reason: reason.trim() },
        { idempotencyKey: reviewKey },
      ),
    onSuccess: () => { toast.success(`Published. It starts on ${day(start)}.`); onSaved(); },
    onError: report("The terms could not be published."),
  });

  if (reviewKey) {
    const side = (title: string, list: string[], told: string, two: boolean) => (
      <div className="border border-slate-200 rounded-xl p-4 flex flex-col gap-2">
        <h4 className="font-bold text-slate-800">{title}</h4>
        {list.length === 0 ? <p className="text-slate-500">No terms.</p> : (
          <>
            <ul className="list-disc pl-5 leading-6">{list.map((t, i) => <li key={i}>{t}</li>)}</ul>
            <p>“{told}”</p>
            <p>{two ? "A second person approves each refund." : "One authorised person can refund alone."}</p>
          </>
        )}
      </div>
    );
    return (
      <section className={card}>
        <h3 className="text-slate-800 text-sm font-bold">Check before you publish</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {side("Now", current?.rules.map(ruleText) ?? [], current?.disclosure ?? "", !!current?.second_person_required)}
          {side(`From ${day(start)}`, rules.map(toRule).map(ruleText), disclosure.trim(), second)}
        </div>
        <Notice>Once it has started it cannot be changed or taken back, only replaced by a newer version. Bills issued before {day(start)} keep the terms they have.</Notice>
        <div className="flex gap-2">
          <button className={lightBtn} disabled={save.isPending} onClick={() => setReviewKey("")}>Back</button>
          <button className={primaryBtn} disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Working…" : "Publish"}</button>
        </div>
      </section>
    );
  }

  return (
    <section className={card}>
      <div className="flex items-center justify-between">
        <h3 className="text-slate-800 text-sm font-bold">New refund terms</h3>
        <button className={lightBtn} onClick={onClose}>Close</button>
      </div>
      {rules.map((r, i) => (
        <fieldset key={i} className="border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <legend className="font-semibold px-1">Rule {i + 1}</legend>
          <Field label="When">
            <select aria-label={`Rule ${i + 1}: when`} value={r.case} onChange={(e) => change(i, { case: e.target.value })} className={inputClass}>
              {Object.entries(REFUND_CASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Give back">
            <select aria-label={`Rule ${i + 1}: give back`} value={r.pays} onChange={(e) => change(i, { pays: e.target.value })} className={inputClass}>
              {Object.entries(REFUND_PAYS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          {r.pays === "PERCENT" && (
            <Field label="Percentage"><input aria-label={`Rule ${i + 1}: percentage`} inputMode="decimal" value={r.percent} onChange={(e) => change(i, { percent: e.target.value })} className={inputClass} /></Field>
          )}
          <Field label={r.case === "GUARANTEE" ? "Days from the plan's start to its cancellation" : "Days after paying"} hint={r.case === "GUARANTEE" ? undefined : "Leave empty for no limit."}>
            <input aria-label={`Rule ${i + 1}: days`} inputMode="numeric" value={r.days} onChange={(e) => change(i, { days: e.target.value })} className={inputClass} />
          </Field>
          <div className="sm:col-span-2 flex flex-col gap-3">
            <PlanPicker value={r.products} onChange={(products) => change(i, { products })} />
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2"><input type="checkbox" checked={r.proof} onChange={(e) => change(i, { proof: e.target.checked })} /> Proof is needed</label>
              {rules.length > 1 && <button className={`${lightBtn} ml-auto`} onClick={() => setRules(rules.filter((_, n) => n !== i))}>Remove this rule</button>}
            </div>
            {ruleProblem(r) && <p role="alert" className="text-rose-600">{ruleProblem(r)}</p>}
          </div>
        </fieldset>
      ))}
      <button className={`${lightBtn} w-fit`} onClick={() => setRules([...rules, { case: "OTHER", pays: "NONE", percent: "", days: "", proof: false, products: [] }])}>Add a rule</button>
      <Field label="What customers are told" hint="The exact words shown before they pay."><textarea aria-label="What customers are told" rows={3} value={disclosure} onChange={(e) => setDisclosure(e.target.value)} className={inputClass} /></Field>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Terms reference" hint="The version or address of your published terms."><input aria-label="Terms reference" value={terms} onChange={(e) => setTerms(e.target.value)} className={inputClass} /></Field>
        <Field label="Starts on"><input aria-label="Starts on" type="date" min={tomorrow()} value={start} onChange={(e) => setStart(e.target.value)} className={inputClass} /></Field>
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={second} onChange={(e) => setSecond(e.target.checked)} /> A second person approves each refund</label>
      <Field label="Why you are changing the terms"><input aria-label="Why you are changing the terms" value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} /></Field>
      <button className={`${primaryBtn} w-fit`} disabled={!ready} onClick={() => setReviewKey(newKey())}>Review</button>
    </section>
  );
}
