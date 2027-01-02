"use client";

// Lines the company group uses itself (backend #193): what each is for, who
// carries it, and what its bill would be. Billing holds their bills until
// someone ends the hold here.

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { errMessage, listOf } from "@/lib/admin/envelope";
import { formatMoney } from "@/lib/admin/money";
import { Message, card, darkBtn, field, lastFour, lightBtn } from "./simShared";

const USES: Record<string, string> = {
  "INT-UNASSIGNED": "Not decided yet",
  "INT-CORP": "Company operations",
  "INT-EXEC": "Executive",
  "INT-STAFF": "Employee",
  "INT-BRAND": "Brand operations",
  "INT-SUPPORT": "Customer support",
  "INT-QA": "Testing",
  "INT-DEV": "Development",
  "INT-DEMO": "Sales demonstration",
};

interface InternalLine {
  sim_id: string;
  msisdn: string;
  iccid: string;
  status: string;
  use_code: string;
  company: string;
  cost_center: string;
  assigned_user: string;
}

interface TrialLine {
  subscription_id: string;
  line_reference: string;
  plan_name: string;
  currency_code: string;
  monthly_minor_units: number;
  net_minor_units: number;
  discounts: { name: string; amount_minor_units: number }[];
}
interface Trial {
  lines: TrialLine[];
  totals: { currency_code: string; lines: number; net_minor_units: number }[];
}

const KEY = ["line-allocations"];
const TRIAL_KEY = ["trial-bills"];
const once = () => ({ idempotencyKey: api.uuid() });

export const useInternalLines = () =>
  useQuery({ queryKey: KEY, queryFn: async () => listOf<InternalLine>(await api.get("order", "/v1/line-allocations"), "data") });

/** The next twelve 1sts of a month. */
export function firstBillDays(): string[] {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1 + i, 1)).toISOString().slice(0, 10));
}
const lines = (n: number) => `${n} ${n === 1 ? "line" : "lines"}`;

function useAllocate(done?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (change: Record<string, unknown>) => api.post<{ data: InternalLine[] }>("order", "/v1/line-allocations", change, once()),
    onSuccess: (d) => {
      qc.setQueryData(KEY, d.data);
      qc.invalidateQueries({ queryKey: TRIAL_KEY });
      toast.success("Saved.");
      done?.();
    },
    onError: (e) => toast.error(errMessage(e, "Could not save.")),
  });
}

/** Marks the lines just recorded that are not internal yet. */
export function MarkInternal({ simIds }: { simIds: string[] }) {
  const q = useInternalLines();
  const save = useAllocate();
  const [company, setCompany] = useState("");
  const marked = new Set((q.data ?? []).map((l) => l.sim_id));
  const left = simIds.filter((id) => !marked.has(id));
  if (!q.data || left.length === 0) return null;
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">Are these the group&apos;s own lines?</span>
      <Message>Internal lines get no bill until you allow it, and they are left out of customer figures. Service does not change.</Message>
      <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
        Company that carries them (optional)
        <input className={field} value={company} maxLength={200} onChange={(e) => setCompany(e.target.value)} />
      </label>
      <button className={`${darkBtn} self-start`} disabled={save.isPending}
        onClick={() => save.mutate({ sim_ids: left, reason: "Recorded as the group's own lines", ...(company.trim() && { company: company.trim() }) })}>
        {save.isPending ? "Saving..." : `Mark ${lines(left.length)} as internal`}
      </button>
    </div>
  );
}

export default function InternalLines() {
  const q = useInternalLines();
  const [chosen, setChosen] = useState<string[]>([]);
  const list = q.data ?? [];
  if (q.isError) return <div className={card}><Message error>{errMessage(q.error, "Could not read the internal lines.")}</Message></div>;
  if (list.length === 0) return null;
  const all = chosen.length === list.length;
  return (
    <>
      <div className={card}>
        <div className="flex justify-between gap-2">
          <span className="font-bold text-slate-800 text-sm">Internal lines ({list.length})</span>
          <button className={lightBtn} onClick={() => setChosen(all ? [] : list.map((l) => l.sim_id))}>{all ? "Choose none" : "Choose all"}</button>
        </div>
        {chosen.length > 0 && <Carry key={chosen.join()} chosen={list.filter((l) => chosen.includes(l.sim_id))} onDone={() => setChosen([])} />}
        {list.map((l) => (
          <label key={l.sim_id} className="flex items-start gap-2 text-[11px] text-slate-700 border-t border-slate-100 pt-1.5">
            <input type="checkbox" className="mt-0.5" checked={chosen.includes(l.sim_id)}
              onChange={(e) => setChosen(e.target.checked ? [...chosen, l.sim_id] : chosen.filter((i) => i !== l.sim_id))} />
            <span className="min-w-0 break-words">
              <b>{l.msisdn || "No number"}</b>, SIM {lastFour(l.iccid)}{l.status === "SUSPENDED" ? ", suspended" : ""}
              <span className="block text-slate-500">
                {[USES[l.use_code] ?? l.use_code, l.company, l.cost_center && `cost center ${l.cost_center}`, l.assigned_user].filter(Boolean).join(", ")}
              </span>
            </span>
          </label>
        ))}
      </div>
      <TrialBills internal={list} />
    </>
  );
}

/** Only what is filled in is changed. */
function Carry({ chosen, onDone }: { chosen: InternalLine[]; onDone: () => void }) {
  const save = useAllocate(onDone);
  const one = chosen.length === 1 ? chosen[0] : null;
  const [form, setForm] = useState({ use_code: one?.use_code ?? "", company: one?.company ?? "", cost_center: one?.cost_center ?? "", assigned_user: one?.assigned_user ?? "" });
  const [reason, setReason] = useState("");
  const change = Object.fromEntries(Object.entries(form).filter(([k, v]) => (one ? k !== "use_code" || v : v.trim())));
  const ids = chosen.map((l) => l.sim_id);
  const text = (k: "company" | "cost_center" | "assigned_user", label: string, max: number) => (
    <label className="flex flex-col gap-0.5">
      {label}
      <input className={field} value={form[k]} maxLength={max} placeholder={one ? "" : "No change"} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
    </label>
  );
  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col gap-2 text-[11px] text-slate-700">
      <span className="font-bold">{lines(chosen.length)} chosen</span>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="flex flex-col gap-0.5">
          Used for
          <select className={field} value={form.use_code} onChange={(e) => setForm({ ...form, use_code: e.target.value })}>
            {!one && <option value="">No change</option>}
            {Object.entries(USES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {text("company", "Company", 200)}
        {text("cost_center", "Cost center", 100)}
        {text("assigned_user", "Used by", 200)}
      </div>
      <label className="flex flex-col gap-0.5">
        Reason
        <input className={field} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-1.5">
        <button className={darkBtn} disabled={save.isPending || !reason.trim() || Object.keys(change).length === 0}
          onClick={() => save.mutate({ sim_ids: ids, reason: reason.trim(), ...change })}>Save</button>
        <button className={lightBtn} disabled={save.isPending || !reason.trim()}
          onClick={() => save.mutate({ sim_ids: ids, reason: reason.trim(), remove: true })}>Not internal any more</button>
      </div>
      <Message>Making a line a customer&apos;s line does not start its bills: end the hold below for that.</Message>
    </div>
  );
}

function TrialBills({ internal }: { internal: InternalLine[] }) {
  const [on, setOn] = useState(firstBillDays()[0]);
  const [chosen, setChosen] = useState<string[]>([]);
  const q = useQuery({ queryKey: [...TRIAL_KEY, on], queryFn: () => api.get<Trial>("billing", `/v1/trial-bills?month=${on.slice(0, 7)}`) });
  const number = new Map(internal.map((l) => [l.sim_id, l.msisdn]));
  const held = q.data?.lines ?? [];
  return (
    <div className={card}>
      <span className="font-bold text-slate-800 text-sm">Trial bills</span>
      <Message>What lines on hold would be billed, before tax. These bills are never stored or sent, and nobody has to pay them.</Message>
      <label className="text-[11px] text-slate-700 flex flex-col gap-0.5">
        Month
        <select className={field} value={on} onChange={(e) => setOn(e.target.value)}>
          {firstBillDays().map((d) => <option key={d} value={d}>{d.slice(0, 7)}</option>)}
        </select>
      </label>
      {q.isLoading && <Message>Loading...</Message>}
      {q.isError && <Message error>{errMessage(q.error, "Could not work out the trial bills.")}</Message>}
      {q.data && held.length === 0 && <Message>No line is on hold with a plan. Choose a price under Monthly billing first.</Message>}
      {q.data?.totals.map((t) => (
        <span key={t.currency_code} className="text-[11px] font-bold text-slate-800">{formatMoney(t.net_minor_units, t.currency_code)} for {lines(t.lines)}</span>
      ))}
      {chosen.length > 0 && <EndHold key={chosen.join()} ids={chosen} onDone={() => setChosen([])} />}
      {held.map((l) => (
        <label key={l.subscription_id} className="flex items-start gap-2 text-[11px] text-slate-700 border-t border-slate-100 pt-1.5">
          <input type="checkbox" className="mt-0.5" checked={chosen.includes(l.subscription_id)}
            onChange={(e) => setChosen(e.target.checked ? [...chosen, l.subscription_id] : chosen.filter((i) => i !== l.subscription_id))} />
          <span className="min-w-0 grow break-words">
            <b>{number.get(l.line_reference) || "A line not in this list"}</b>, {l.plan_name}
            {l.discounts.map((d) => <span key={d.name} className="block text-slate-500">{d.name}: -{formatMoney(d.amount_minor_units, l.currency_code)}</span>)}
          </span>
          <span className="shrink-0">{formatMoney(l.net_minor_units, l.currency_code)}</span>
        </label>
      ))}
    </div>
  );
}

function EndHold({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const qc = useQueryClient();
  const [first, setFirst] = useState(firstBillDays()[0]);
  const [until, setUntil] = useState("");
  const [never, setNever] = useState(false);
  const [reason, setReason] = useState("");
  const end = useMutation({
    mutationFn: async () => {
      for (const id of ids)
        await api.post("billing", `/v1/subscriptions/${encodeURIComponent(id)}/end-hold`,
          { reason: reason.trim(), first_bill_on: first, ...(never ? { never_billed_elsewhere: true } : { billed_elsewhere_to: until }) }, once());
    },
    onSuccess: () => { toast.success(`Bills start on ${first}.`); onDone(); },
    onError: (e) => toast.error(errMessage(e, "The hold was not ended for every line.")),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: TRIAL_KEY });
      qc.invalidateQueries({ queryKey: ["subscriptions"] });
    },
  });
  const gap = never || !until ? 0 : Math.round((Date.parse(first) - Date.parse(until)) / 86_400_000) - 1;
  return (
    <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex flex-col gap-2 text-[11px] text-slate-700">
      <span className="font-bold">Start real bills for {lines(ids.length)}</span>
      <label className="flex flex-col gap-0.5">
        First bill
        <select className={field} value={first} onChange={(e) => setFirst(e.target.value)}>
          {firstBillDays().map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-0.5">
        Last day the old billing system billed them for
        <input type="date" className={field} value={until} disabled={never} onChange={(e) => setUntil(e.target.value)} />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} />
        No other system ever billed them
      </label>
      <label className="flex flex-col gap-0.5">
        Who approved it, and why
        <input className={field} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} />
      </label>
      {gap > 0 && <b>{gap} {gap === 1 ? "day" : "days"} between the two will be billed by nobody.</b>}
      {gap < 0 && <Message error>The old system billed past this first bill. Choose a later month.</Message>}
      <button className={`${darkBtn} self-start`} disabled={end.isPending || !reason.trim() || (!never && !until) || gap < 0} onClick={() => end.mutate()}>
        {end.isPending ? "Saving..." : "End the hold"}
      </button>
    </div>
  );
}
