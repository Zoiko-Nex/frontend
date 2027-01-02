"use client";

/**
 * Checking who a member of staff speaks with, before the customer's lines,
 * bills, payments and orders are shown to them.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { inputClass } from "@/components/admin/primitives";
import { lightBtn, primaryBtn } from "@/components/admin/revenue/shared";
import type { Line, LineAction } from "./LineChanges";
import type { CustomerShipment, SavedAddress } from "./SendSim";

export interface Bill {
  invoice_id: string;
  invoice_number: string;
  status: string;
  payment_status: string;
  total_minor_units: number;
  outstanding_minor_units: number;
  currency_code: string;
  issued_at?: string;
  due_date?: string;
  created_at: string;
}

export interface CustomerRecord {
  name: string;
  lines: Line[];
  line_actions: LineAction[];
  /** Left out by a backend that cannot send SIM cards yet. */
  shipments?: CustomerShipment[];
  addresses?: SavedAddress[];
  orders: { id: string; order_type: string; status: string; created_at: string }[];
  bills: Bill[];
  plans: { subscription_id: string; line_reference: string; plan_name: string; amount_minor_units: number; currency_code: string; status: string; next_bill_on: string }[];
  payments: { payment_intent_id: string; status: string; simulated: boolean; amount_minor_units: number; currency_code: string; created_at: string }[];
  requests: { request_id: string; request_type: string; msisdn: string; answered_code: string; review_status: string; created_at: string }[];
  messages: { message_id: string; kind: string; channel: string; status: string; created_at: string }[];
  fraud_cases: { id: string; case_type: string; status: string; detected_at: string }[];
  fraud_hidden: boolean;
  missing: string[];
}

export interface Page {
  check: { method: string; status: string; open_until?: string } | null;
  masked_email: string;
  email_problem?: string;
  has_line_pin: boolean;
  record: CustomerRecord | null;
  can_change_lines: boolean;
}

const recordKey = (id: string | null) => ["customers", "record", id];

export function useCustomerRecord(customerId: string | null) {
  return useQuery({
    queryKey: recordKey(customerId),
    queryFn: () => api.get<Page>("customer", `/v1/customers/${customerId}/record`),
    enabled: !!customerId,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

/** The steps of the identity check. Each answers the page as it is after it. */
export function useRecordSteps(customerId: string, onDone?: (p: Page) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ step, body }: { step: string; body?: object }) => api.post<Page>("customer", `/v1/customers/${customerId}/record/${step}`, body ?? {}),
    onSuccess: (p) => {
      qc.setQueryData(recordKey(customerId), p);
      // A privacy request can be confirmed once the identity was checked.
      void qc.invalidateQueries({ queryKey: ["customers", "privacy", customerId] });
      onDone?.(p);
    },
  });
}

export function IdentityCheck({ page, pending, error, onStep }: { page: Page; pending: boolean; error: unknown; onStep: (step: string, body?: object) => void }) {
  const [code, setCode] = useState("");
  const [pin, setPin] = useState("");
  const [reason, setReason] = useState("");
  const [without, setWithout] = useState(false);
  const sent = page.check?.status === "SENT";
  const box = "border border-slate-200 rounded-xl p-4 flex flex-col gap-2.5";
  const submit = (step: string, body: object) => (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending) onStep(step, body);
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col gap-4">
      <div>
        <h4 className="text-slate-800 text-sm font-bold">Check who you are speaking with</h4>
        <p className="text-slate-500 mt-1">Lines, bills, payments and orders show after the check. Do not accept a name, address or date of birth as proof.</p>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className={box}>
          <span className="font-bold">Code by email</span>
          {page.masked_email ? (
            <>
              <p>{sent ? `A code was emailed to ${page.masked_email}. Ask the customer to read it out.` : `Emails a code to ${page.masked_email}.`}</p>
              {sent && (
                <form onSubmit={submit("confirm-code", { code: code.replace(/\D/g, "") })} className="flex gap-2">
                  <input aria-label="Emailed code" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} className={inputClass} />
                  <button type="submit" disabled={pending || !code.trim()} className={primaryBtn}>Check code</button>
                </form>
              )}
              <button type="button" disabled={pending} onClick={() => onStep("send-code")} className={`${lightBtn} self-start`}>{sent ? "Email a new code" : "Email the code"}</button>
            </>
          ) : (
            <p className="text-slate-500">Not possible: {page.email_problem}.</p>
          )}
        </div>
        <div className={box}>
          <span className="font-bold">Line PIN</span>
          {page.has_line_pin ? (
            <form onSubmit={submit("confirm-pin", { pin: pin.trim() })} className="flex flex-col gap-2.5">
              <p>Ask for the PIN of any of their lines.</p>
              <div className="flex gap-2">
                <input aria-label="Line PIN" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} className={inputClass} />
                <button type="submit" disabled={pending || !pin.trim()} className={primaryBtn}>Check PIN</button>
              </div>
            </form>
          ) : (
            <p className="text-slate-500">No line of this customer has a PIN that you can check.</p>
          )}
        </div>
      </div>
      {!!error && <p role="alert" className="text-rose-600">{errMessage(error, "The check failed")}</p>}
      {without ? (
        <form onSubmit={submit("open-without-check", { reason: reason.trim() })} className={box}>
          <label className="font-bold" htmlFor="without-reason">Why do you need the page without the customer?</label>
          <input id="without-reason" aria-label="Reason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass} />
          <p className="text-slate-500">The reason is kept with your name. Leave out personal details.</p>
          <div className="flex gap-2">
            <button type="submit" disabled={pending || reason.trim().length < 5} className={primaryBtn}>Open the page</button>
            <button type="button" onClick={() => setWithout(false)} className={lightBtn}>Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setWithout(true)} className={`${lightBtn} self-start`}>The customer is not here</button>
      )}
    </div>
  );
}
