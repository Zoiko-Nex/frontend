"use client";

/**
 * Finds a phone customer by whole values. The server logs every search and
 * answers masked details only.
 */

import React, { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";
import { customerName, errMessage } from "@/lib/admin/envelope";
import { StatusPill, inputClass } from "@/components/admin/primitives";

export interface Found {
  id: string;
  masked_name?: string;
  customer_type: string;
  lifecycle_status: string;
}

const KINDS: Record<string, { label: string; hint: string }> = {
  NAME: { label: "Name", hint: "First name, last name or both, spelled in full" },
  EMAIL: { label: "Email", hint: "The whole email address" },
  PHONE: { label: "Phone number", hint: "The whole number, their line or their contact number" },
  SIM: { label: "SIM number", hint: "The whole number printed on the SIM (ICCID)" },
  ORDER: { label: "Order", hint: "The order id, or the website's order reference" },
  BILL: { label: "Bill number", hint: "The number printed on the bill" },
  ACCOUNT: { label: "Account number", hint: "The whole account number" },
};

/** What the text can only be, or null. */
function guess(text: string): string | null {
  if (text.includes("@")) return "EMAIL";
  if (!/^[+\d\s().-]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, "").length;
  return digits >= 18 ? "SIM" : digits >= 7 ? "PHONE" : null;
}

export const findCustomers = (by: string, value: string) => api.post<{ customers: Found[]; more: boolean }>("customer", "/v1/customer-searches", { by, value });

export function FoundList({ customers, onOpen }: { customers: Found[]; onOpen: (customerId: string) => void }) {
  return (
    <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
      {customers.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => onOpen(c.id)} className="w-full px-3 py-2 flex items-center gap-3 text-left hover:bg-slate-50 cursor-pointer">
            <span className="font-bold text-slate-800">{customerName(c)}</span>
            <span className="text-slate-500">{c.customer_type}</span>
            <StatusPill status={c.lifecycle_status} size="xs" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** `confirm`: always wait for a click, even when only one customer is found. */
export function CustomerSearch({ onOpen, confirm }: { onOpen: (customerId: string) => void; confirm?: boolean }) {
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const by = chosen ?? guess(text) ?? "NAME";
  const search = useMutation({
    mutationFn: () => findCustomers(by, text.trim()),
    onSuccess: (r) => {
      if (r.customers.length === 1 && !confirm) onOpen(r.customers[0].id);
    },
  });
  const change = (value: string) => {
    setText(value);
    if (!value) setChosen(null);
    search.reset();
  };

  return (
    <div className="self-stretch bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col gap-3 text-xs">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && !search.isPending) search.mutate();
        }}
      >
        <div className="w-40">
          <select aria-label="Search by" value={by} onChange={(e) => { setChosen(e.target.value); search.reset(); }} className={inputClass}>
            {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </div>
        <div className="flex-1 min-w-56">
          <input aria-label="Find a customer" autoComplete="off" value={text} onChange={(e) => change(e.target.value)} placeholder={KINDS[by].hint} className={inputClass} />
        </div>
        <button type="submit" disabled={!text.trim() || search.isPending} className="px-4 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white rounded-lg font-bold cursor-pointer">
          {search.isPending ? "Searching..." : "Search"}
        </button>
        {text && <button type="button" onClick={() => change("")} className="px-3 py-2 text-slate-600 font-bold cursor-pointer">Clear</button>}
      </form>
      <div aria-live="polite">
        {search.isError && <p className="text-rose-600">{errMessage(search.error, "The search failed")}</p>}
        {search.data?.customers.length === 0 && <p className="text-slate-500">No customer found. {KINDS[by].hint}.</p>}
        {!!search.data?.customers.length && (
          <FoundList customers={search.data.customers} onOpen={onOpen} />
        )}
        {search.data?.more && <p className="mt-2 text-slate-500">There are more. Add the last name, or search by phone or email.</p>}
      </div>
    </div>
  );
}
