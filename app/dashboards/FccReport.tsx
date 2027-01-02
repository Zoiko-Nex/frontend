"use client";

/**
 * The FCC's record of SIM changes (47 CFR 64.2010(h)(8)): made from the source
 * records for a period, kept as made, and never edited.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { asRFC3339, monthStart, today } from "@/lib/admin/dates";
import { saveFile } from "@/lib/save-file";
import { when } from "@/lib/admin/tickets";
import { Field, Modal, StatusPill, inputClass } from "@/components/admin/primitives";
import { report } from "@/components/admin/revenue/context";
import { Cell, DataTable, Notice, card, day, lightBtn, primaryBtn } from "@/components/admin/revenue/shared";
import type { RegulatoryExport } from "./RegulatoryExports";

const TYPE = "FCC_SIM_CHANGE_METRICS";
const DAY = 86_400_000;

interface Report {
  period_from: string;
  period_to: string;
  generated_at: string;
  sim_change_requests: { received: number; by_code: Record<string, number> | null; by_reason: Record<string, number> | null };
  carrier_outcomes: { attempts: number; succeeded: number; refused_by_protection: number; failed: number; pending: number };
  fraud: { cases_opened: number; complaints: number; confirmed_fraudulent: number; undecided: number; mean_remediation_seconds: number | null };
  measures: { measure_id: string; name: string; description: string; applies_to: string; deployed_at: string; retired_at: string | null; retirement_reason?: string }[];
}

/** The period's end is the first moment after it, so its last day is the day before. */
const lastDay = (to: string) => new Date(new Date(to).getTime() - 1).toISOString().slice(0, 10);
const period = (from: string, to: string) => `${day(from.slice(0, 10))} to ${day(lastDay(to))}`;
const words = (code: string) => code.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());

function howLong(seconds: number | null): string {
  if (seconds === null) return "No case was put right in this period";
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} minutes`;
  return seconds < 2 * 86_400 ? `${(seconds / 3600).toFixed(1)} hours` : `${(seconds / 86_400).toFixed(1)} days`;
}

export default function FccReport({ exports, loading, error }: { exports: RegulatoryExport[]; loading: boolean; error: unknown }) {
  const qc = useQueryClient();
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today);
  const [open, setOpen] = useState("");
  const make = useMutation({
    mutationFn: () => api.post<{ export: RegulatoryExport }>("reporting", "/v1/fcc/sim-change-metrics",
      { from: asRFC3339(from), to: new Date(Date.parse(asRFC3339(to)) + DAY).toISOString() }, { idempotencyKey: api.uuid() }),
    onSuccess: (r) => { toast.success("The report was made and kept"); setOpen(r.export.export_id); void qc.invalidateQueries({ queryKey: ["reporting", "exports"] }); },
    onError: report("No report was made."),
  });
  const rows = exports.filter((e) => e.export_type === TYPE);
  const bad = !from || !to || from > to;
  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      <form className={card} onSubmit={(e) => { e.preventDefault(); if (!bad) make.mutate(); }}>
        <h3 className="text-slate-800 text-sm font-bold">Make a report</h3>
        <p>Counts SIM-change requests, what the carrier did, SIM-swap fraud and the protections in use. If any of these cannot be read, no report is made. The FCC requires these records to be kept for three years.</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="First day"><input type="date" aria-label="First day" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={inputClass} /></Field>
          <Field label="Last day"><input type="date" aria-label="Last day" value={to} min={from} max={today()} onChange={(e) => setTo(e.target.value)} className={inputClass} /></Field>
          <button type="submit" className={primaryBtn} disabled={bad || make.isPending}>{make.isPending ? "Making it…" : "Make the report"}</button>
        </div>
        {to === today() && <Notice tone="slate">Today is not over, so today&apos;s figures can still change. Days are counted in UTC.</Notice>}
      </form>
      <DataTable
        heads={["Period", "Made", "Status", ""]}
        rows={rows}
        loading={loading}
        error={error}
        empty="No FCC report yet."
        render={(e) => {
          const [a, b] = e.report_period.split("/");
          return (
            <tr key={e.export_id}>
              <Cell>{b ? period(a, b) : e.report_period}</Cell>
              <Cell>{when(e.created_at)}</Cell>
              <Cell><StatusPill status={e.status} size="xs" /></Cell>
              <Cell className="text-right"><button className={lightBtn} onClick={() => setOpen(e.export_id)}>Open</button></Cell>
            </tr>
          );
        }}
      />
      {open && <Kept id={open} onClose={() => setOpen("")} />}
    </div>
  );
}

function Kept({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["reporting", "fcc", id], queryFn: () => api.get<Report>("reporting", `/v1/exports/${id}/content`), staleTime: Infinity });
  const r = q.data;
  return (
    <Modal title="SIM-change report" subtitle={r ? `${period(r.period_from, r.period_to)}, made ${when(r.generated_at)}` : undefined} onClose={onClose} width="w-[640px]"
      footer={r && <button className={primaryBtn} onClick={() => saveFile(JSON.stringify(r, null, 2), "application/json", `fcc-sim-changes-${r.period_from.slice(0, 10)}-${lastDay(r.period_to)}.json`)}>Download</button>}>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <p role="alert" className="text-rose-600">The report could not be read.</p>}
      {r && (
        <>
          <Figures title="Requests to change a SIM" rows={[["Received", r.sim_change_requests.received], ...counts(r.sim_change_requests.by_code), ...counts(r.sim_change_requests.by_reason)]} />
          <Figures title="At the carrier" rows={[["Sent", r.carrier_outcomes.attempts], ["Done", r.carrier_outcomes.succeeded], ["Refused by a protection", r.carrier_outcomes.refused_by_protection], ["Failed", r.carrier_outcomes.failed], ["No final answer yet", r.carrier_outcomes.pending]]} />
          <Figures title="SIM-swap fraud" rows={[["Cases", r.fraud.cases_opened], ["Complaints from customers", r.fraud.complaints], ["Confirmed fraud", r.fraud.confirmed_fraudulent], ["Not decided yet", r.fraud.undecided], ["Average time to put it right", howLong(r.fraud.mean_remediation_seconds)]]} />
          <section>
            <h4 className="font-bold text-slate-800 mb-1">Protections in use</h4>
            {r.measures.length === 0 && <p className="text-rose-600">None is recorded for this period.</p>}
            <ul className="divide-y divide-slate-100">
              {r.measures.map((m) => (
                <li key={m.measure_id} className="py-1.5"><b>{m.name}</b>, since {day(m.deployed_at)}{m.retired_at && `, ended ${day(m.retired_at)}${m.retirement_reason ? `: ${m.retirement_reason}` : ""}`}<span className="block text-slate-500">{m.description}</span></li>
              ))}
            </ul>
          </section>
        </>
      )}
    </Modal>
  );
}

const counts = (of: Record<string, number> | null): [string, number][] => Object.entries(of ?? {}).map(([k, n]) => [words(k), n]);

function Figures({ title, rows }: { title: string; rows: [string, number | string][] }) {
  return (
    <section>
      <h4 className="font-bold text-slate-800 mb-1">{title}</h4>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        {rows.map(([k, v], n) => <React.Fragment key={`${k}-${n}`}><dt>{k}</dt><dd className="text-right font-semibold text-slate-800">{typeof v === "number" ? v.toLocaleString() : v}</dd></React.Fragment>)}
      </dl>
    </section>
  );
}
