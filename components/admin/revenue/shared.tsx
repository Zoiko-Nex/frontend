"use client";

import React, { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";
import { downloadBillPdf } from "@/lib/admin/bill-pdf";
import { errMessage, listOf } from "@/lib/admin/envelope";
import { formatMoney } from "@/lib/admin/money";
import type { BillBalance } from "@/lib/admin/revenue";
import { Field, Modal, ModalActions, StatusPill, TableState, inputClass } from "@/components/admin/primitives";
import { report, useRevenue } from "./context";

export const card = "self-stretch bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col gap-4 text-xs text-slate-700";
export const primaryBtn = "px-4 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition cursor-pointer";
export const lightBtn = "px-2.5 py-1.5 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 border border-slate-300 rounded-lg text-[11px] font-bold transition cursor-pointer";

/** A YYYY-MM-DD date or a timestamp, as the reader writes dates. */
export function day(value: string | undefined | null): string {
  if (!value) return "—";
  // A plain date is that day everywhere: do not shift it by the viewer's zone.
  return new Date(value).toLocaleDateString(undefined, value.length === 10 ? { timeZone: "UTC" } : undefined);
}

export const PAGE = 50;

export function Notice({ tone = "amber", children }: { tone?: "amber" | "slate" | "green"; children: React.ReactNode }) {
  const tones = {
    amber: "bg-amber-50 border-amber-200 text-amber-900",
    slate: "bg-slate-50 border-slate-200 text-slate-600",
    green: "bg-emerald-50 border-emerald-200 text-emerald-900",
  };
  return <div role="status" className={`self-stretch border rounded-xl px-4 py-3 text-xs leading-5 ${tones[tone]}`}>{children}</div>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (t: T) => void }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-1 bg-slate-200/60 p-1 rounded-xl w-fit max-w-full">
      {tabs.map(([key, label]) => (
        <button
          key={key}
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={`px-4 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
            value === key ? "bg-white text-slate-800 shadow-sm" : "text-slate-500 hover:text-slate-700"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function TimeZoneField({ value, onChange, hint }: { value: string; onChange: (zone: string) => void; hint: string }) {
  const zones = Intl.supportedValuesOf("timeZone");
  return (
    <Field label="Time zone" hint={hint}>
      <select aria-label="Time zone" value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} max-w-xs`}>
        <option value="">Choose</option>
        {value && !zones.includes(value) && <option>{value}</option>}
        {zones.map((z) => <option key={z}>{z}</option>)}
      </select>
    </Field>
  );
}

/** A table card with its loading, error and empty states, and paging by offset. */
export function DataTable<T>({ heads, rows, loading, error, empty, page, onPage, render }: {
  heads: string[];
  rows: T[];
  loading: boolean;
  error: unknown;
  empty: string;
  page?: number;
  onPage?: (page: number) => void;
  render: (row: T) => React.ReactNode;
}) {
  return (
    <div className="self-stretch bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-600">
          <thead className="bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200">
            <tr>{heads.map((h) => <th key={h} scope="col" className="px-4 py-3 font-semibold whitespace-nowrap">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <TableState colSpan={heads.length} loading={loading} error={error} empty={rows.length === 0} emptyLabel={empty} />
            {rows.map(render)}
          </tbody>
        </table>
      </div>
      {onPage && page !== undefined && (page > 0 || rows.length === PAGE) && (
        <div className="flex justify-end gap-2 p-3 border-t border-slate-100">
          <button className={lightBtn} disabled={page === 0} onClick={() => onPage(page - 1)}>Newer</button>
          <button className={lightBtn} disabled={rows.length < PAGE} onClick={() => onPage(page + 1)}>Older</button>
        </div>
      )}
    </div>
  );
}

export const Cell = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <td className={`px-4 py-3 align-top ${className}`}>{children}</td>
);

/** Asks why before something is decided. `children` holds any further choices. */
export function ReasonDialog({ title, subtitle, label = "Reason", optional = false, confirmLabel, destructive, pending, disabled, children, onConfirm, onClose }: {
  title: string;
  subtitle?: React.ReactNode;
  label?: string;
  optional?: boolean;
  confirmLabel: string;
  destructive?: boolean;
  pending: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      width="w-[460px]"
      footer={
        <ModalActions
          onCancel={onClose}
          onConfirm={() => onConfirm(reason.trim())}
          confirmLabel={confirmLabel}
          pending={pending}
          destructive={destructive}
          disabled={disabled || (!optional && !reason.trim())}
        />
      }
    >
      {children}
      <Field label={optional ? `${label} (optional)` : label}>
        <textarea aria-label={label} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
      </Field>
    </Modal>
  );
}

export function PdfButton({ id, number }: { id: string; number: string }) {
  const { client } = useRevenue();
  const save = useMutation({
    mutationFn: () => downloadBillPdf(client.get, id, number),
    onError: report("The PDF could not be made."),
  });
  return <button className={lightBtn} disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Working…" : "PDF"}</button>;
}

// ─── Finding a bill ───────────────────────────────────────────────────────────

export interface Bill {
  id: string;
  invoice_number: string;
  status: string;
  account_id: string;
  currency_code: string;
  tax_amount_minor_units: number;
  total_minor_units: number;
  issue_date?: string;
  due_date?: string;
}

/** Finds an issued bill by its number. Recent numbers are offered while typing. */
export function BillFinder({ onFound }: { onFound: (bill: Bill) => void }) {
  const { client, tenant } = useRevenue();
  const [number, setNumber] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const recent = useQuery({
    queryKey: ["revenue", tenant, "recent-bills"],
    queryFn: async () => listOf<Bill>(await client.get("billing", "/v1/invoices?limit=100"), "items").filter((b) => b.status === "ISSUED"),
  });

  const find = async () => {
    setBusy(true);
    setError("");
    try {
      const [bill] = listOf<Bill>(await client.get("billing", `/v1/invoices?limit=1&invoice_number=${encodeURIComponent(number.trim())}`), "items");
      if (!bill) setError("No bill has this number. Type the whole number, as it is on the bill.");
      else if (bill.status !== "ISSUED") setError(`This bill is ${bill.status.toLowerCase().replace(/_/g, " ")}. Only an issued bill can be used here.`);
      else onFound(bill);
    } catch (e) {
      setError(errMessage(e, "The bill could not be looked up."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (number.trim()) void find();
      }}
    >
      <Field label="Bill number">
        <div className="flex gap-2">
          <input aria-label="Bill number" list="recent-bill-numbers" value={number} onChange={(e) => setNumber(e.target.value)} className={`${inputClass} max-w-xs`} />
          <button type="submit" className={primaryBtn} disabled={busy || !number.trim()}>{busy ? "Looking…" : "Find"}</button>
        </div>
      </Field>
      <datalist id="recent-bill-numbers">
        {(recent.data ?? []).map((b) => <option key={b.id} value={b.invoice_number}>{formatMoney(b.total_minor_units, b.currency_code)}</option>)}
      </datalist>
      {error && <p role="alert" className="text-rose-600">{error}</p>}
    </form>
  );
}

export function useBalance(bill: Bill | null) {
  const { client, tenant } = useRevenue();
  return useQuery({
    queryKey: ["revenue", tenant, "balance", bill?.id],
    enabled: !!bill,
    queryFn: () => client.get<BillBalance>("billing", `/v1/invoices/${bill!.id}/balance`),
  });
}

/** What the bill was, what has happened to it, and what is still owed. */
export function BillSummary({ bill, balance, onClear }: { bill: Bill; balance: ReturnType<typeof useBalance>; onClear: () => void }) {
  const b = balance.data;
  const money = (n: number) => formatMoney(n, bill.currency_code);
  const facts: [string, React.ReactNode][] = [
    ["Issued", day(bill.issue_date)],
    ["Due", day(bill.due_date)],
    ["Total", money(bill.total_minor_units)],
    ["Tax in it", money(bill.tax_amount_minor_units)],
    ...(b
      ? ([
          ["Credit and debit notes", money(b.due_minor_units - bill.total_minor_units)],
          ["Paid", money(b.paid_minor_units)],
          ["Written off", money(b.written_off_minor_units)],
          ["Still owed", <b key="owed" className="text-slate-900">{money(b.owed_minor_units)}</b>],
        ] as [string, React.ReactNode][])
      : []),
  ];
  return (
    <div className="border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-slate-800 text-sm">{bill.invoice_number}</span>
        {b && <StatusPill status={b.payment_status} />}
        {b?.disputed && <StatusPill status="DISPUTED" />}
        <span className="ml-auto"><PdfButton id={bill.id} number={bill.invoice_number} /></span>
        <button className={lightBtn} onClick={onClear}>Choose another bill</button>
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[10px] text-slate-500">{k}</dt>
            <dd className="text-slate-700">{v}</dd>
          </div>
        ))}
      </dl>
      {balance.isLoading && <p className="text-slate-500">Working out what is owed…</p>}
      {balance.isError && <p role="alert" className="text-rose-600">{errMessage(balance.error, "What is owed could not be read.")}</p>}
      {b?.disputed && <Notice>The customer disputes this bill.</Notice>}
      {b && b.disputed === null && <Notice>Whether the customer disputes this bill could not be checked just now.</Notice>}
    </div>
  );
}

/** One idempotency key per thing being asked, so a retry never does it twice. */
export const newKey = () => api.uuid();
