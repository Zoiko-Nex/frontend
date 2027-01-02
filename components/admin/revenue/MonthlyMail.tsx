"use client";

// Who gets a brand's figures of the last month by email. The server sends them
// from the 2nd of each month; this only keeps the list and shows how it went.

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Field, inputClass } from "@/components/admin/primitives";
import { report, useRevenue } from "./context";
import { Notice, card, newKey, primaryBtn } from "./shared";

interface View {
  ready: boolean;
  settings: { recipients: string[]; enabled: boolean } | null;
  mails: { month: string; recipient: string; status: string; attempts: number; last_attempt_at: string }[];
}

const STATUS: Record<string, string> = {
  SENDING: "Being sent",
  SENT: "Sent",
  FAILED: "Not sent, the mail server did not answer",
  REFUSED: "Refused, check the address",
  UNKNOWN: "May have arrived, not sent again",
};

export default function MonthlyMail({ brand, name }: { brand: string; name: string }) {
  const { client, tenant } = useRevenue();
  const q = useQuery({ queryKey: ["revenue", tenant, "monthly-mail", brand], queryFn: () => client.get<View>("reporting", `/v1/monthly-mail?brand_id=${brand}`) });
  return (
    <div className={card}>
      <h3 className="text-slate-800 text-sm font-bold">Last month by email</h3>
      <p className="text-slate-500">On the 2nd of each month, last month&apos;s money and orders go out as a file. Totals only, no customer data.</p>
      {q.isLoading && <p className="text-slate-500">Loading...</p>}
      {q.isError && <Notice>The monthly email could not be read.</Notice>}
      {q.data && !q.data.ready && <Notice>Email for reports is not set up on the server yet. You can save the list now; nothing is sent until then.</Notice>}
      {q.data && <List key={q.dataUpdatedAt} brand={brand} name={name} view={q.data} />}
    </div>
  );
}

function List({ brand, name, view }: { brand: string; name: string; view: View }) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const [people, setPeople] = useState((view.settings?.recipients ?? []).join("\n"));
  const [on, setOn] = useState(view.settings?.enabled ?? false);
  const recipients = people.split(/[\s,;]+/).filter(Boolean);
  const save = useMutation({
    mutationFn: () => client.post<View>("reporting", "/v1/monthly-mail", { brand_id: brand, brand_name: name, recipients, enabled: on }, { idempotencyKey: newKey() }),
    onSuccess: (v) => { qc.setQueryData(["revenue", tenant, "monthly-mail", brand], v); toast.success("Saved."); },
    onError: report("The monthly email could not be saved."),
  });
  return (
    <>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        Send it every month
      </label>
      <Field label="Email addresses, one per line (up to 10)">
        <textarea aria-label="Email addresses" rows={3} className={inputClass} value={people} onChange={(e) => setPeople(e.target.value)} />
      </Field>
      {on && view.ready && !view.settings?.enabled && <p className="text-slate-500">After the 1st of the month, last month&apos;s file goes out within an hour of saving.</p>}
      <button className={`${primaryBtn} self-start`} disabled={save.isPending || recipients.length > 10 || (on && recipients.length === 0)} onClick={() => save.mutate()}>Save</button>
      {view.mails.length > 0 && (
        <ul className="flex flex-col gap-1">
          {view.mails.map((m) => (
            <li key={m.month + m.recipient} className="break-words"><b>{m.month}</b> {m.recipient}: {STATUS[m.status] ?? m.status}</li>
          ))}
        </ul>
      )}
    </>
  );
}
