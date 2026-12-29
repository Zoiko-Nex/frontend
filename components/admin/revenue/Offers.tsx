"use client";

/**
 * Discount offers on the monthly plan. The terms of an approved offer never
 * change: the same code again makes the next version. A tenant's offer is
 * approved by someone other than its writer.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf } from "@/lib/admin/envelope";
import { today } from "@/lib/admin/dates";
import { decimalText, formatBps, parseDecimal } from "@/lib/admin/money";
import type { Offer } from "@/lib/admin/revenue";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { report, usePeople, useRevenue } from "./context";
import { Notice, card, lightBtn, newKey, primaryBtn } from "./shared";
import { PlanPicker, usePlanName } from "./plans";

/** An offer opens and closes at an exact time, in UTC. */
const utcDay = (t: string) => new Date(t).toLocaleDateString(undefined, { timeZone: "UTC" });

export function useOffers() {
  const { client, tenant } = useRevenue();
  return useQuery({
    queryKey: ["revenue", tenant, "offers"],
    queryFn: async () => listOf<Offer>(await client.get("billing", "/v1/promotions"), "data"),
  });
}

export default function Offers({ brand }: { brand: string }) {
  const { client, tenant, userId, superAdmin } = useRevenue();
  const who = usePeople();
  const planName = usePlanName();
  const qc = useQueryClient();
  const [form, setForm] = useState<{ from?: Offer } | null>(null);
  const [asking, setAsking] = useState<{ of: Offer; to: "approve" | "close"; key: string } | null>(null);
  const q = useOffers();
  const offers = (q.data ?? []).filter((o) => o.brand_id === brand);
  const again = () => void qc.invalidateQueries({ queryKey: ["revenue", tenant, "offers"] });

  const move = useMutation({
    mutationFn: (a: NonNullable<typeof asking>) => client.post("billing", `/v1/promotions/${a.of.promotion_id}/${a.to}`, {}, { idempotencyKey: a.key }),
    onSuccess: (_, a) => { toast.success(a.to === "approve" ? "Approved" : "Closed to new customers"); setAsking(null); again(); },
    onError: report("The offer could not be changed."),
  });

  if (form) return <OfferForm brand={brand} from={form.from} onClose={() => setForm(null)} onSaved={() => { setForm(null); again(); }} />;
  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      <div className="flex flex-wrap items-center gap-3">
        <p className="mr-auto max-w-[640px] leading-5">An offer takes a percentage off the monthly plan for a number of paid bills. If a customer has several, the one that saves the most is used, unless all of them may be added together.</p>
        <button className={primaryBtn} onClick={() => setForm({})}>Write an offer</button>
      </div>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <Notice>The offers could not be read.</Notice>}
      {q.isSuccess && offers.length === 0 && <p className="text-slate-500">This brand has no offers.</p>}
      {offers.map((o) => {
        const own = o.created_by === userId && !superAdmin;
        const asked = asking?.of.promotion_id === o.promotion_id ? asking : null;
        return (
          <article key={o.promotion_id} className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-slate-800 text-sm font-bold">{o.name}</h3>
              <StatusPill status={o.status} />
              <span className="text-slate-500">{o.code}, version {o.promotion_version}</span>
              <span className="ml-auto flex gap-2">
                {o.status === "DRAFT" && !own && <button className={lightBtn} onClick={() => setAsking({ of: o, to: "approve", key: newKey() })}>Approve</button>}
                {o.status === "ACTIVE" && <button className={lightBtn} onClick={() => setAsking({ of: o, to: "close", key: newKey() })}>Close</button>}
                <button className={lightBtn} onClick={() => setForm({ from: o })}>New version</button>
              </span>
            </div>
            <p className="leading-5">
              <b>{formatBps(o.percent_bps)} off</b> for {o.max_paid_cycles} paid {o.max_paid_cycles === 1 ? "bill" : "bills"}, on {o.product_ids.map(planName).join(", ")}. Customers can join from {utcDay(o.enrol_from)} to {utcDay(o.enrol_until)}. {o.combinable ? "Can be added to other offers." : "Not added to other offers."}
              <br /><span className="text-slate-500">Terms: {o.terms_reference}. Written by {who(o.created_by)}{o.approved_by && `, approved by ${who(o.approved_by)}`}.</span>
            </p>
            {o.status === "DRAFT" && own && <p className="text-slate-500">You wrote it, so someone else must approve it.</p>}
            {asked && (
              <>
                <Notice>{asked.to === "approve" ? "Once approved, these terms cannot be changed." : "No new customer can join. Those already in it keep their remaining bills."}</Notice>
                <div className="flex gap-2">
                  <button className={lightBtn} disabled={move.isPending} onClick={() => setAsking(null)}>Back</button>
                  <button className={primaryBtn} disabled={move.isPending} onClick={() => move.mutate(asked)}>{asked.to === "approve" ? "Approve the offer" : "Close the offer"}</button>
                </div>
              </>
            )}
          </article>
        );
      })}
    </div>
  );
}

function OfferForm({ brand, from, onClose, onSaved }: { brand: string; from?: Offer; onClose: () => void; onSaved: () => void }) {
  const { client } = useRevenue();
  const [key] = useState(newKey);
  const [code, setCode] = useState(from?.code ?? "");
  const [name, setName] = useState(from?.name ?? "");
  const [percent, setPercent] = useState(from ? decimalText(from.percent_bps, 2) : "");
  const [bills, setBills] = useState(from ? String(from.max_paid_cycles) : "");
  const [plans, setPlans] = useState<string[]>(from?.product_ids ?? []);
  const [together, setTogether] = useState(from?.combinable ?? false);
  const [start, setStart] = useState(from?.enrol_from.slice(0, 10) ?? "");
  const [end, setEnd] = useState(from?.enrol_until.slice(0, 10) ?? "");
  const [terms, setTerms] = useState(from?.terms_reference ?? "");

  const bps = parseDecimal(percent, 2) ?? 0;
  const cycles = parseDecimal(bills, 0) ?? 0;
  const problem =
    percent && (bps < 1 || bps > 9999) ? "Type a percentage from 0.01 to 99.99."
      : bills && cycles < 1 ? "Type a whole number of paid bills."
        : end && end < today() ? "The last day has passed."
          : start && end && end < start ? "The last day is before the first." : "";
  const ready = !problem && !!code.trim() && !!name.trim() && bps > 0 && cycles > 0 && plans.length > 0 && !!start && !!end && !!terms.trim();

  const save = useMutation({
    mutationFn: () =>
      client.post("billing", "/v1/promotions", {
        brand_id: brand, code: code.trim(), name: name.trim(), percent_bps: bps, max_paid_cycles: cycles, product_ids: plans, combinable: together,
        // Both days are included.
        enrol_from: `${start}T00:00:00Z`, enrol_until: `${end}T23:59:59Z`, terms_reference: terms.trim(),
      }, { idempotencyKey: key }),
    onSuccess: () => { toast.success("Saved as a draft"); onSaved(); },
    onError: report("The offer could not be saved."),
  });
  const text = (label: string, value: string, set: (v: string) => void, hint?: string, type = "text") => (
    <Field label={label} hint={hint}><input aria-label={label} type={type} value={value} onChange={(e) => set(e.target.value)} className={inputClass} /></Field>
  );

  return (
    <section className={card}>
      <div className="flex items-center justify-between">
        <h3 className="text-slate-800 text-sm font-bold">{from ? `New version of ${from.code}` : "New offer"}</h3>
        <button className={lightBtn} onClick={onClose}>Close</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {text("Name", name, setName, "Customers see it on their bill.")}
        {from ? <Field label="Code"><p className="py-2">{code}</p></Field> : text("Code", code, setCode, "Your own short name for it.")}
        {text("Percentage off", percent, setPercent)}
        {text("Number of paid bills", bills, setBills, "Counted when a bill is paid, not by the month.")}
        {text("First day to join", start, setStart, "In UTC.", "date")}
        {text("Last day to join", end, setEnd, "In UTC, the whole day.", "date")}
        {text("Approved terms", terms, setTerms, "The version or address of the published terms.")}
      </div>
      <PlanPicker required value={plans} onChange={setPlans} />
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={together} onChange={(e) => setTogether(e.target.checked)} /> May be added to other offers that allow it too</label>
      {problem && <p role="alert" className="text-rose-600">{problem}</p>}
      <button className={`${primaryBtn} w-fit`} disabled={!ready || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Working…" : "Save as a draft"}</button>
    </section>
  );
}
