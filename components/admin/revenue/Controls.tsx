"use client";

/** The tenant's own controls over its books: who may write off, and closed months. */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf } from "@/lib/admin/envelope";
import type { WriteOffSettings } from "@/lib/admin/revenue";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { report, usePeople, useRevenue } from "./context";
import { Cell, DataTable, Notice, ReasonDialog, card, day, lightBtn, newKey, primaryBtn } from "./shared";

export function WriteOffRule() {
  const { client, tenant } = useRevenue();
  const q = useQuery({
    queryKey: ["revenue", tenant, "write-off-settings"],
    queryFn: () => client.get<WriteOffSettings>("billing", "/v1/write-off-settings"),
  });
  if (q.isLoading) return <p className="text-xs text-slate-500">Loading…</p>;
  if (!q.data) return <Notice>Who may write off a bill could not be read.</Notice>;
  return <RuleForm key={q.dataUpdatedAt} saved={q.data} />;
}

function RuleForm({ saved }: { saved: WriteOffSettings }) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const [mode, setMode] = useState(saved.approval_mode);
  const [allow, setAllow] = useState(saved.super_admin_allowed);
  const [until, setUntil] = useState(saved.super_admin_until?.slice(0, 10) ?? "");
  const [saving, setSaving] = useState("");

  const save = useMutation({
    mutationFn: (reason: string) =>
      client.post(
        "billing",
        "/v1/write-off-settings",
        // The day chosen is included: the permission ends when that day does.
        { approval_mode: mode, super_admin_allowed: allow, ...(allow && until && { super_admin_until: `${until}T23:59:59Z` }), reason },
        { idempotencyKey: saving },
      ),
    onSuccess: () => { toast.success("Saved"); setSaving(""); void qc.invalidateQueries({ queryKey: ["revenue", tenant, "write-off-settings"] }); },
    onError: report("The choice could not be saved."),
  });
  const choice = (value: WriteOffSettings["approval_mode"], title: string, text: string) => (
    <label className="flex items-start gap-2 border border-slate-200 rounded-xl p-3 cursor-pointer">
      <input type="radio" name="approval-mode" className="mt-0.5" checked={mode === value} onChange={() => setMode(value)} />
      <span><b className="text-slate-800">{title}</b><br />{text}</span>
    </label>
  );

  return (
    <section className={card}>
      {!saved.approval_mode && <Notice>You have not chosen yet, so nobody can write off a bill.</Notice>}
      <fieldset className="flex flex-col gap-2">
        <legend className="text-slate-800 text-sm font-bold mb-2">Who approves a write-off</legend>
        {choice("DUAL_CONTROL", "A second person", "One person asks, someone else approves.")}
        {choice("SINGLE_AUTHORIZED", "One authorised person", "The person who asks completes it alone.")}
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="text-slate-800 text-sm font-bold mb-2">ZoikoNex support</legend>
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={allow} onChange={(e) => setAllow(e.target.checked)} /> Let a ZoikoNex super admin write off your bills, alone</label>
        {allow && (
          <Field label="Until the end of" hint="In UTC. Leave empty until you switch it off yourself.">
            <input aria-label="Until the end of" type="date" value={until} onChange={(e) => setUntil(e.target.value)} className={`${inputClass} max-w-[200px]`} />
          </Field>
        )}
      </fieldset>
      <p className="text-slate-500">Everyone who writes off or approves one confirms with their authenticator app. They set it up in Admin Settings.</p>
      <button className={`${primaryBtn} w-fit`} disabled={!mode} onClick={() => setSaving(newKey())}>Save</button>
      {saving && <ReasonDialog title="Save this choice" subtitle="It applies to write-offs asked for from now on." confirmLabel="Save" pending={save.isPending} onClose={() => setSaving("")} onConfirm={(r) => save.mutate(r)} />}
    </section>
  );
}

interface PeriodChange { period: string; closed: boolean; reason: string; changed_by: string; created_at: string }

const lastMonth = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
};

export function ClosedMonths() {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const [month, setMonth] = useState(lastMonth());
  const [change, setChange] = useState<{ period: string; to: "close" | "reopen"; key: string } | null>(null);
  const q = useQuery({
    queryKey: ["revenue", tenant, "periods"],
    queryFn: async () => listOf<PeriodChange>(await client.get("finance", "/v1/accounting-periods?limit=200"), "data"),
  });
  // Newest decision first: a month's first row is how it stands now.
  const rows = q.data ?? [];
  const latest = new Map<string, PeriodChange>();
  rows.forEach((r) => !latest.has(r.period) && latest.set(r.period, r));

  const save = useMutation({
    mutationFn: ({ c, reason }: { c: NonNullable<typeof change>; reason: string }) =>
      client.post("finance", `/v1/accounting-periods/${c.period}/${c.to}`, { reason }, { idempotencyKey: c.key }),
    onSuccess: () => { toast.success("Saved"); setChange(null); void qc.invalidateQueries({ queryKey: ["revenue", tenant, "periods"] }); },
    onError: report("The month could not be changed."),
  });

  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      <section className={card}>
        <p>Nothing more can be entered in a closed month: no write-off and no ledger entry. A month can be closed once it has ended.</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Month"><input aria-label="Month" type="month" max={lastMonth()} value={month} onChange={(e) => setMonth(e.target.value)} className={inputClass} /></Field>
          <button className={primaryBtn} disabled={!/^\d{4}-\d{2}$/.test(month) || month > lastMonth() || !!latest.get(month)?.closed} onClick={() => setChange({ period: month, to: "close", key: newKey() })}>Close this month</button>
          {latest.get(month)?.closed && <span className="pb-2 text-slate-500">Already closed</span>}
        </div>
      </section>
      <DataTable
        heads={["Month", "Change", "Reason", "By", "On", ""]}
        rows={rows}
        loading={q.isLoading}
        error={q.error}
        empty="No month has been closed."
        render={(r) => (
          <tr key={r.period + r.created_at}>
            <Cell className="font-bold text-slate-800">{r.period}</Cell>
            <Cell><StatusPill status={r.closed ? "CLOSED" : "REOPENED"} /></Cell>
            <Cell className="break-words max-w-[320px]">{r.reason}</Cell>
            <Cell>{who(r.changed_by)}</Cell>
            <Cell>{day(r.created_at)}</Cell>
            <Cell>{r.closed && latest.get(r.period) === r && <button className={lightBtn} onClick={() => setChange({ period: r.period, to: "reopen", key: newKey() })}>Reopen</button>}</Cell>
          </tr>
        )}
      />
      {change && (
        <ReasonDialog title={`${change.to === "close" ? "Close" : "Reopen"} ${change.period}`} confirmLabel={change.to === "close" ? "Close" : "Reopen"} destructive={change.to === "close"} pending={save.isPending} onClose={() => setChange(null)} onConfirm={(reason) => save.mutate({ c: change, reason })} />
      )}
    </div>
  );
}
