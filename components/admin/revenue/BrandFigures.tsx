"use client";

// One brand in figures: how it stands now, and each month. The services count
// them from their own records every time; nothing is added up from a list here.

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { downloadCsv } from "@/lib/csv";
import { errMessage } from "@/lib/admin/envelope";
import { decimalText, formatMoney, minorUnitExponent } from "@/lib/admin/money";
import { Field, inputClass } from "@/components/admin/primitives";
import MonthlyMail from "./MonthlyMail";
import { useRevenue } from "./context";
import { Cell, DataTable, card, lightBtn } from "./shared";

const MONEY = {
  billed_minor_units: "Billed", tax_minor_units: "Of that, tax", credited_minor_units: "Credit notes", debited_minor_units: "Debit notes",
  paid_minor_units: "Paid", paid_back_minor_units: "Paid back", written_off_minor_units: "Written off",
} as const;
type MoneyKey = keyof typeof MONEY;
const MONEY_KEYS = Object.keys(MONEY) as MoneyKey[];

type MoneyMonth = { month: string; currency_code: string; bills: number } & Record<MoneyKey, number>;
interface Billing {
  months: MoneyMonth[];
  now: { currency_code: string; outstanding_minor_units: number; overdue_minor_units: number; unpaid_bills: number; active_plans: number; active_plans_minor_units: number }[];
}
interface Ordering { months: { month: string; orders: number; new_lines: number }[]; lines_active: number; lines_suspended: number; sims_in_stock: number; lines_internal?: number }

interface Usage { months: { month: string; category: string; unit: string; amount: string; lines: number; internal: boolean }[] }
const CATEGORY: Record<string, string> = { DATA: "Data", VOICE: "Calls", SMS: "Texts" };
/** Amounts come as exact decimals; the screen rounds, the file does not. */
const used = (amount: string, unit: string) => {
  const n = Number(amount);
  const text = (v: number, max: number) => v.toLocaleString(undefined, { maximumFractionDigits: max });
  if (unit === "MB") return n >= 1024 ? `${text(n / 1024, 1)} GB` : `${text(n, 1)} MB`;
  return `${text(n, 0)} ${unit === "MINUTE" ? "minutes" : "texts"}`;
};

const MAX_MONTHS = 24;
/** The month `back` months ago, as YYYY-MM in UTC. */
const monthsAgo = (back: number) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
};
const span = (from: string, to: string) => {
  const [a, b] = [from, to].map((m) => { const [y, n] = m.split("-").map(Number); return y * 12 + n; });
  return b - a + 1;
};
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
const plain = (units: number, currency: string) => (units < 0 ? "-" : "") + decimalText(Math.abs(units), minorUnitExponent(currency));

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 min-w-0">
      <p className="text-slate-500">{label}</p>
      <p className="text-lg font-bold text-slate-800 break-words">{value}</p>
      {note && <p className="text-slate-500">{note}</p>}
    </div>
  );
}

export default function BrandFigures({ brand, name }: { brand: string; name: string }) {
  const { client, tenant, superAdmin } = useRevenue();
  const [from, setFrom] = useState(() => monthsAgo(5));
  const [to, setTo] = useState(() => monthsAgo(0));
  const months = from && to ? span(from, to) : 0;
  const valid = months >= 1 && months <= MAX_MONTHS;
  const query = `brand_id=${brand}&from=${from}&to=${to}`;
  const billing = useQuery({ queryKey: ["revenue", tenant, "figures", "billing", query], queryFn: () => client.get<Billing>("billing", `/v1/billing-figures?${query}`), enabled: valid });
  const ordering = useQuery({ queryKey: ["revenue", tenant, "figures", "order", query], queryFn: () => client.get<Ordering>("order", `/v1/order-figures?${query}`), enabled: valid });
  const usage = useQuery({ queryKey: ["revenue", tenant, "figures", "usage", query], queryFn: () => client.get<Usage>("usage", `/v1/usage/figures?${query}`), enabled: valid && !superAdmin });
  const lines = ordering.data;
  const file = (what: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${what}-${from}-to-${to}.csv`;

  return (
    <div className="self-stretch flex flex-col gap-5 text-xs text-slate-700">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {lines && (
          <>
            <Figure label="Lines in service" value={lines.lines_active.toLocaleString()} note={lines.lines_suspended ? `${lines.lines_suspended.toLocaleString()} more suspended` : undefined} />
            <Figure label="SIMs in stock" value={lines.sims_in_stock.toLocaleString()} />
          </>
        )}
        {billing.data?.now.length === 0 && <Figure label="Owed by customers" value="Nothing" />}
        {billing.data?.now.map((n) => (
          <React.Fragment key={n.currency_code}>
            <Figure label="Owed by customers" value={formatMoney(n.outstanding_minor_units, n.currency_code)} note={`${n.unpaid_bills.toLocaleString()} unpaid ${n.unpaid_bills === 1 ? "bill" : "bills"}, ${formatMoney(n.overdue_minor_units, n.currency_code)} late`} />
            <Figure label="Monthly plans" value={n.active_plans.toLocaleString()} note={`${formatMoney(n.active_plans_minor_units, n.currency_code)} a month, before tax and offers`} />
          </React.Fragment>
        ))}
      </div>

      <div className={card}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40"><Field label="First month"><input aria-label="First month" type="month" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={inputClass} /></Field></div>
          <div className="w-40"><Field label="Last month"><input aria-label="Last month" type="month" value={to} min={from} max={monthsAgo(0)} onChange={(e) => setTo(e.target.value)} className={inputClass} /></Field></div>
          <button className={lightBtn} disabled={!billing.data?.months.length} onClick={() => downloadCsv(file("money"),
            ["Month", "Currency", "Bills", ...MONEY_KEYS.map((k) => MONEY[k])],
            billing.data!.months.map((m) => [m.month, m.currency_code, String(m.bills), ...MONEY_KEYS.map((k) => plain(m[k], m.currency_code))]))}>Download money</button>
          <button className={lightBtn} disabled={!lines?.months.length} onClick={() => downloadCsv(file("orders"),
            ["Month", "Orders", "New lines"], lines!.months.map((m) => [m.month, String(m.orders), String(m.new_lines)]))}>Download orders</button>
          {!superAdmin && <button className={lightBtn} disabled={!usage.data?.months.length} onClick={() => downloadCsv(file("usage"),
            ["Month", "Whose lines", "Kind", "Lines", "Used", "Unit"], usage.data!.months.map((m) => [m.month, m.internal ? "Internal" : "Customers", CATEGORY[m.category] ?? m.category, String(m.lines), m.amount, m.unit]))}>Download usage</button>}
        </div>
        {!valid && <p role="alert" className="text-rose-600">Choose 1 to {MAX_MONTHS} months, the first one first.</p>}
        <p className="text-slate-500">Months are counted in UTC. This month is not over, so its figures still change. Cancelled bills are left out.{lines?.lines_internal ? ` So are the group's own lines (${lines.lines_internal.toLocaleString()}) and their bills.` : ""}</p>
      </div>

      <DataTable
        heads={["Month", "Bills", ...MONEY_KEYS.map((k) => MONEY[k])]}
        rows={billing.data?.months ?? []} loading={billing.isLoading} error={billing.error} empty="No bills or payments in these months."
        render={(m) => (
          <tr key={m.month + m.currency_code}>
            <Cell className="font-semibold text-slate-800 whitespace-nowrap">{monthName(m.month)}</Cell>
            <Cell>{m.bills.toLocaleString()}</Cell>
            {MONEY_KEYS.map((k) => <Cell key={k} className="whitespace-nowrap">{formatMoney(m[k], m.currency_code)}</Cell>)}
          </tr>
        )}
      />
      {ordering.isError && <p role="alert" className="text-rose-600">{errMessage(ordering.error, "The orders and lines could not be read.")}</p>}
      <DataTable
        heads={["Month", "Orders", "New lines"]}
        rows={lines?.months ?? []} loading={ordering.isLoading} error={ordering.error} empty="No orders in these months."
        render={(m) => (
          <tr key={m.month}>
            <Cell className="font-semibold text-slate-800 whitespace-nowrap">{monthName(m.month)}</Cell>
            <Cell>{m.orders.toLocaleString()}</Cell>
            <Cell>{m.new_lines.toLocaleString()}</Cell>
          </tr>
        )}
      />
      {!superAdmin && (
        <>
          <p className="text-slate-500">Usage is what the carrier counted, read once a day. It is close, not exact, and nobody is charged from it.</p>
          <DataTable
            heads={["Month", "Whose lines", "Kind", "Lines", "Used"]}
            rows={usage.data?.months ?? []} loading={usage.isLoading} error={usage.error} empty="No usage was read in these months."
            render={(m) => (
              <tr key={m.month + m.category + m.internal}>
                <Cell className="font-semibold text-slate-800 whitespace-nowrap">{monthName(m.month)}</Cell>
                <Cell>{m.internal ? "Internal" : "Customers"}</Cell>
                <Cell>{CATEGORY[m.category] ?? m.category}</Cell>
                <Cell>{m.lines.toLocaleString()}</Cell>
                <Cell className="whitespace-nowrap">{used(m.amount, m.unit)}</Cell>
              </tr>
            )}
          />
        </>
      )}
      {/* The usage and reporting services take the tenant from the signed-in person only. */}
      {!superAdmin && <MonthlyMail key={brand} brand={brand} name={name} />}
    </div>
  );
}
