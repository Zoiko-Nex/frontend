"use client";

/**
 * A brand's monthly bills. Billing prepares one bill per account on the 1st; a
 * person reads the run and approves it, unless the tenant chose automatic issue.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf, shortId } from "@/lib/admin/envelope";
import { formatMoney } from "@/lib/admin/money";
import type { BillRun, BillingSettings } from "@/lib/admin/revenue";
import { StatusPill } from "@/components/admin/primitives";
import { mailReason, onItsWay } from "./mail-reasons";
import { nullIfMissing, report, usePeople, useRevenue } from "./context";
import { Cell, DataTable, Notice, PdfButton, ReasonDialog, TimeZoneField, card, day, lightBtn, newKey, primaryBtn } from "./shared";

/** A run's month, whatever zone the reader is in. */
const month = (start: string) => new Date(start).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

/** Null when the brand was never set up. */
export function useBillingSettings(brand: string) {
  const { client, tenant } = useRevenue();
  return useQuery({
    queryKey: ["revenue", tenant, "billing-settings", brand],
    queryFn: () =>
      client.get<BillingSettings>("billing", `/v1/billing-settings?brand_id=${brand}`).catch(nullIfMissing),
  });
}

export default function BillRuns({ brand }: { brand: string }) {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const settings = useBillingSettings(brand);
  const [open, setOpen] = useState("");
  const key = ["revenue", tenant, "bill-runs", brand];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => listOf<BillRun>(await client.get("billing", `/v1/bill-runs?brand_id=${brand}`), "data"),
  });

  const ask = useMutation({
    mutationFn: () => client.post("billing", "/v1/bill-runs", { brand_id: brand }, { idempotencyKey: newKey() }),
    onSuccess: () => { toast.success("Asked for. Bills that are due are being prepared; refresh in a moment."); void qc.invalidateQueries({ queryKey: key }); },
    onError: report("The bills could not be asked for."),
  });

  if (open) return <Run id={open} onBack={() => { setOpen(""); void qc.invalidateQueries({ queryKey: key }); }} />;
  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      {settings.isLoading && <p className="text-slate-500">Loading…</p>}
      {settings.isError && <Notice>How this brand is billed could not be read.</Notice>}
      {settings.isSuccess && <SettingsForm key={settings.dataUpdatedAt} brand={brand} saved={settings.data} />}
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-slate-800 text-sm font-bold mr-auto">Monthly bills</h3>
        <button className={lightBtn} onClick={() => void q.refetch()}>Refresh</button>
        <button className={lightBtn} disabled={!settings.data?.enabled || ask.isPending} onClick={() => ask.mutate()}>Prepare what is due now</button>
      </div>
      <DataTable
        heads={["Month", "Bills", "Problems", "Status", "Approved by", ""]}
        rows={q.data ?? []}
        loading={q.isLoading}
        error={q.error}
        empty="No monthly bills yet. They are prepared on the 1st."
        render={(r) => (
          <tr key={r.bill_run_id}>
            <Cell className="font-bold text-slate-800">{month(r.period_start)}</Cell>
            <Cell>{r.invoices}</Cell>
            <Cell className={r.failed ? "text-rose-600 font-bold" : ""}>{r.failed}</Cell>
            <Cell><StatusPill status={r.status} /></Cell>
            <Cell>{who(r.approved_by)}{r.approved_at && <><br /><span className="text-slate-400">{day(r.approved_at)}</span></>}</Cell>
            <Cell><button className={lightBtn} onClick={() => setOpen(r.bill_run_id)}>Open</button></Cell>
          </tr>
        )}
      />
    </div>
  );
}

function SettingsForm({ brand, saved }: { brand: string; saved: BillingSettings | null }) {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(!saved);
  const [zone, setZone] = useState(saved?.timezone ?? "");
  const [enabled, setEnabled] = useState(saved?.enabled ?? false);
  const [auto, setAuto] = useState(saved?.auto_issue ?? false);
  const [saving, setSaving] = useState("");

  const save = useMutation({
    mutationFn: (reason: string) =>
      client.post("billing", "/v1/billing-settings", { brand_id: brand, timezone: zone, enabled, auto_issue: auto, reason }, { idempotencyKey: saving }),
    onSuccess: () => { toast.success("Saved"); setSaving(""); void qc.invalidateQueries({ queryKey: ["revenue", tenant, "billing-settings", brand] }); },
    onError: report("The settings could not be saved."),
  });

  if (!editing && saved) {
    return (
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-slate-800 text-sm font-bold">How this brand is billed</h3>
          <StatusPill status={saved.enabled ? "ACTIVE" : "OFF"} />
          <button className={`${lightBtn} ml-auto`} onClick={() => setEditing(true)}>Change</button>
        </div>
        <p className="leading-5">
          {saved.enabled ? "Every plan is billed on the 1st" : "Monthly billing is switched off"} ({saved.timezone} time). {saved.auto_issue ? "Bills are issued without a person approving them." : "A person approves each month before its bills are issued."}
          <br /><span className="text-slate-500">Set by {who(saved.approved_by)}: {saved.reason}</span>
        </p>
      </section>
    );
  }
  return (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">How this brand is billed</h3>
      {!saved && <Notice>Not set up yet. No plan can start for this brand until you save this.</Notice>}
      <TimeZoneField value={zone} onChange={setZone} hint="The 1st of the month begins at midnight here." />
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Bill every plan on the 1st of the month</label>
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Issue bills without a person approving them first</label>
      {auto && <Notice>Your name is recorded as the approver of every automatic month.</Notice>}
      <div className="flex gap-2">
        <button className={primaryBtn} disabled={!zone} onClick={() => setSaving(newKey())}>Save</button>
        {saved && <button className={lightBtn} onClick={() => setEditing(false)}>Cancel</button>}
      </div>
      {saving && <ReasonDialog title="Save how this brand is billed" subtitle={enabled ? "Bills that are already due are prepared within the hour." : "No new bills are made while it is off."} confirmLabel="Save" pending={save.isPending} onClose={() => setSaving("")} onConfirm={(r) => save.mutate(r)} />}
    </section>
  );
}

function Run({ id, onBack }: { id: string; onBack: () => void }) {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const [approving, setApproving] = useState("");
  const key = ["revenue", tenant, "bill-run", id];
  const q = useQuery({ queryKey: key, queryFn: () => client.get<BillRun>("billing", `/v1/bill-runs/${id}`) });
  const run = q.data;
  const items = run?.items ?? [];
  // One total per currency: amounts in different currencies are never added.
  const totals = new Map<string, number>();
  items.forEach((i) => i.invoice_id && totals.set(i.currency_code, (totals.get(i.currency_code) ?? 0) + i.total_minor_units));

  const approve = useMutation({
    mutationFn: async () => {
      // Nobody's name goes on a bill they have not seen.
      const bills = (r?: BillRun) => JSON.stringify(r?.items?.map((i) => [i.account_id, i.invoice_id, i.invoice_status, i.total_minor_units, i.currency_code]));
      const seen = bills(run);
      const now = await client.get<BillRun>("billing", `/v1/bill-runs/${id}`);
      if (bills(now) !== seen) {
        qc.setQueryData(key, now);
        setApproving("");
        throw new Error("The bills changed while you were reading. Check the list again.");
      }
      return client.post("billing", `/v1/bill-runs/${id}/approve`, {}, { idempotencyKey: approving });
    },
    onSuccess: () => { toast.success("Approved. The bills are being issued."); setApproving(""); void qc.invalidateQueries({ queryKey: key }); },
    onError: report("The bills could not be approved."),
  });
  const canApprove = !!run && !run.approved_by && run.invoices > 0 && (run.status === "READY" || run.status === "NEEDS_ATTENTION");

  return (
    <div className="self-stretch flex flex-col gap-4 text-xs text-slate-700">
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-slate-800 text-sm font-bold">{run ? month(run.period_start) : "Monthly bills"}</h3>
          {run && <StatusPill status={run.status} />}
          <button className={`${lightBtn} ml-auto`} onClick={() => void q.refetch()}>Refresh</button>
          <button className={lightBtn} onClick={onBack}>Back</button>
        </div>
        {run && (
          <p className="leading-5">
            {run.invoices} {run.invoices === 1 ? "bill" : "bills"}{totals.size > 0 && <>, {[...totals].map(([c, n]) => formatMoney(n, c)).join(" + ")} in total, tax included</>}. {run.approved_by ? `Approved by ${who(run.approved_by)} on ${day(run.approved_at)}.` : ""}
          </p>
        )}
        {!!run?.failed && <Notice>{run.failed} {run.failed === 1 ? "account has" : "accounts have"} no bill yet. The reason is in the list. It is tried again every hour, and a bill added later needs a new approval.</Notice>}
        {canApprove && (approving ? (
          <>
            <Notice>Once issued, the customer owes the bill and it cannot be changed, only corrected with a credit note. Each customer is then emailed their bill, if this brand has approved wording for it in Customer Messages.</Notice>
            <div className="flex gap-2">
              <button className={lightBtn} disabled={approve.isPending} onClick={() => setApproving("")}>Back to the list</button>
              <button className={primaryBtn} disabled={approve.isPending} onClick={() => approve.mutate()}>{approve.isPending ? "Working…" : `Issue ${run.invoices} ${run.invoices === 1 ? "bill" : "bills"}`}</button>
            </div>
          </>
        ) : <button className={`${primaryBtn} w-fit`} onClick={() => setApproving(newKey())}>Approve these bills</button>)}
      </section>
      <DataTable
        heads={["Bill", "Account", "Total", "Status", "Email", ""]}
        rows={items}
        loading={q.isLoading}
        error={q.error}
        empty="Nothing in this month yet."
        render={(i) => (
          <tr key={i.account_id + i.currency_code}>
            <Cell className="font-bold text-slate-800 whitespace-nowrap">{i.invoice_number || (i.invoice_id ? "Number given when issued" : "No bill")}</Cell>
            <Cell>{shortId(i.account_id)}</Cell>
            <Cell>{i.invoice_id ? formatMoney(i.total_minor_units, i.currency_code) : "—"}</Cell>
            <Cell className="max-w-[420px] break-words">{i.error ? <span className="text-rose-600">{i.error}</span> : i.invoice_status && <StatusPill status={i.invoice_status} />}</Cell>
            <Cell>{i.invoice_id && i.invoice_status === "ISSUED" && <Emailed id={i.invoice_id} status={i.email_status} reason={i.email_reason} onAsked={() => void q.refetch()} />}</Cell>
            <Cell>{i.invoice_id && <PdfButton id={i.invoice_id} number={i.invoice_number ?? ""} />}</Cell>
          </tr>
        )}
      />
    </div>
  );
}

/** How the email of an issued bill stands. One already sent is sent again from Customer Messages. */
function Emailed({ id, status, reason, onAsked }: { id: string; status?: string; reason?: string; onAsked: () => void }) {
  const { client } = useRevenue();
  const send = useMutation({
    mutationFn: () => client.post<{ status: string; reason?: string }>("billing", `/v1/invoices/${id}/email`, {}, { idempotencyKey: newKey() }),
    onSuccess: (e) => {
      if (e.status === "ACCEPTED") toast.success("It was already sent.");
      else if (onItsWay(e.status)) toast.success("The email is on its way.");
      else toast.error(`Not sent, because ${mailReason(e.reason)}.`);
      onAsked();
    },
    onError: report("The bill could not be emailed."),
  });
  if (status === "ACCEPTED") return <StatusPill status="SENT" />;
  if (onItsWay(status)) return <>On its way</>;
  // Another try could send it twice, or was already given up: a person decides that in Customer Messages.
  if (status === "FAILED" || status === "UNKNOWN") return <>{status === "FAILED" ? "Failed" : "Maybe sent"}, because {mailReason(reason)}. See Customer Messages.</>;
  return (
    <div className="flex flex-col items-start gap-1 max-w-[220px]">
      {status && <span>Not sent, because {mailReason(reason)}.</span>}
      <button className={lightBtn} disabled={send.isPending} onClick={() => send.mutate()}>Email it</button>
    </div>
  );
}
