"use client";

/**
 * Bill payments a customer's bank took back. The outcome is between the customer
 * and the tenant; staff record it here, and only then does the bill change.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf } from "@/lib/admin/envelope";
import { formatMoney } from "@/lib/admin/money";
import type { Reversal } from "@/lib/admin/revenue";
import { Field, StatusPill } from "@/components/admin/primitives";
import { report, usePeople, useRevenue } from "./context";
import { Cell, DataTable, PAGE, ReasonDialog, day, lightBtn, newKey } from "./shared";

export default function Reversals() {
  const { client, tenant, superAdmin } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const [page, setPage] = useState(0);
  const [deciding, setDeciding] = useState<{ of: Reversal; key: string } | null>(null);
  const [f, setF] = useState({ outcome: "", bill: "", month: "KEEP" });

  const q = useQuery({
    queryKey: ["revenue", tenant, "reversals", page],
    queryFn: async () => listOf<Reversal>(await client.get("billing", `/v1/payment-reversals?limit=${PAGE}&offset=${page * PAGE}`), "data"),
  });
  const decide = useMutation({
    mutationFn: ({ id, key, reason }: { id: string; key: string; reason: string }) =>
      client.post<Reversal>(
        "billing",
        `/v1/payment-reversals/${id}/decide`,
        {
          outcome: f.outcome, reason,
          ...(f.outcome === "CUSTOMER_WON" && { bill: f.bill, ...(f.bill === "CLOSED" && { discount_month: f.month }) }),
        },
        { idempotencyKey: key },
      ),
    onSuccess: () => {
      toast.success("Recorded. The bill has been updated.");
      setDeciding(null);
      void qc.invalidateQueries({ queryKey: ["revenue", tenant] });
    },
    onError: report("The outcome could not be saved."),
  });

  const choice = (name: "outcome" | "bill" | "month", value: string, label: string) => (
    <label className="flex items-start gap-2">
      <input type="radio" name={name} className="mt-0.5" checked={f[name] === value} onChange={() => setF({ ...f, [name]: value })} /> {label}
    </label>
  );

  return (
    <div className="self-stretch flex flex-col gap-3">
      <DataTable
        heads={["Bill", "Taken back", "Reported", "Bank reference", "Outcome", "Decided by", ""]}
        rows={q.data ?? []}
        loading={q.isLoading}
        error={q.error}
        empty="No bank has taken a payment back."
        page={page}
        onPage={setPage}
        render={(v) => (
          <tr key={v.reversal_id}>
            <Cell className="font-bold text-slate-800 whitespace-nowrap">{v.invoice_number}</Cell>
            <Cell className="whitespace-nowrap">{formatMoney(v.amount_minor_units, v.currency_code)}</Cell>
            <Cell className="whitespace-nowrap">{day(v.reported_at)}</Cell>
            <Cell className="font-mono break-all">{v.reference}</Cell>
            <Cell>
              <StatusPill status={v.status} />
              {v.bill && <div className="mt-1">{v.bill === "OWED" ? "The customer still owes it" : "Nothing is owed"}</div>}
              {v.reason && <div className="text-slate-500 max-w-[260px] break-words">{v.reason}</div>}
            </Cell>
            <Cell>{who(v.decided_by)}</Cell>
            <Cell>
              {v.status === "OPEN" && (
                <button className={lightBtn} onClick={() => { setF({ outcome: "", bill: "", month: "KEEP" }); setDeciding({ of: v, key: newKey() }); }}>Record the outcome</button>
              )}
            </Cell>
          </tr>
        )}
      />
      {deciding && (
        <ReasonDialog
          title="How did it end?"
          subtitle={`${formatMoney(deciding.of.amount_minor_units, deciding.of.currency_code)} of bill ${deciding.of.invoice_number}`}
          confirmLabel="Save"
          pending={decide.isPending}
          disabled={!f.outcome || (f.outcome === "CUSTOMER_WON" && !f.bill)}
          onClose={() => setDeciding(null)}
          onConfirm={(reason) => decide.mutate({ id: deciding.of.reversal_id, key: deciding.key, reason })}
        >
          <Field label="Who won">
            {choice("outcome", "TENANT_WON", `${superAdmin ? "The company" : "You"} did: the payment stands`)}
            {choice("outcome", "CUSTOMER_WON", "The customer did: the bank keeps the money back")}
          </Field>
          {f.outcome === "CUSTOMER_WON" && (
            <Field label="The bill">
              {choice("bill", "OWED", "The customer still owes it")}
              {choice("bill", "CLOSED", "Close it: nothing is owed")}
            </Field>
          )}
          {f.outcome === "CUSTOMER_WON" && f.bill === "CLOSED" && (
            <Field label="A discount month used by this bill">
              {choice("month", "KEEP", "Stays used")}
              {choice("month", "GIVE_BACK", "Is given back")}
            </Field>
          )}
        </ReasonDialog>
      )}
    </div>
  );
}
