"use client";

/**
 * Every email to a brand's customers and what became of it. "Sent" means the mail
 * server took it: nothing tells us it reached the customer.
 */

import React, { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiException } from "@/lib/admin/client";
import { listOf, shortId } from "@/lib/admin/envelope";
import type { CustomerMessage, CustomerMessageDetail } from "@/lib/admin/messages";
import { StatusPill, inputClass } from "@/components/admin/primitives";
import { report, usePeople, useRevenue } from "./context";
import { mailReason } from "./mail-reasons";
import { Paper, kindName, useKinds } from "./MessageWording";
import { Cell, DataTable, Notice, PAGE, ReasonDialog, card, lightBtn } from "./shared";

const STATUS: Record<CustomerMessage["status"], string> = {
  QUEUED: "WAITING",
  SENDING: "SENDING",
  ACCEPTED: "SENT",
  NOT_SENT: "NOT SENT",
  FAILED: "FAILED",
  UNKNOWN: "MAYBE SENT",
};
const TRIED: Record<string, string> = { ACCEPTED: "sent", RETRY: "did not work, tried again later", FAILED: "failed", UNKNOWN: "may have been sent", NOT_SENT: "not sent" };

const time = (v: string) => new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function SentMessages({ brand }: { brand: string }) {
  const { client, tenant } = useRevenue();
  const kinds = useKinds();
  const [filter, setFilter] = useState({ kind: "", status: "", page: 0 });
  const [open, setOpen] = useState("");
  const q = useQuery({
    queryKey: ["revenue", tenant, "messages", brand, filter],
    queryFn: async () => {
      const { kind, status, page } = filter;
      return listOf<CustomerMessage>(await client.get("customer", `/v1/messages?brand_id=${brand}&kind=${kind}&status=${status}&limit=${PAGE}&offset=${page * PAGE}`), "messages");
    },
    placeholderData: keepPreviousData,
  });
  if (open) return <Message id={open} onBack={() => setOpen("")} />;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select aria-label="Kind" value={filter.kind} onChange={(e) => setFilter({ ...filter, kind: e.target.value, page: 0 })} className={`${inputClass} max-w-[240px]`}>
          <option value="">Every kind</option>
          {(kinds.data ?? []).map((k) => <option key={k.kind} value={k.kind}>{kindName(k.kind)}</option>)}
        </select>
        <select aria-label="Status" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value, page: 0 })} className={`${inputClass} max-w-[180px]`}>
          <option value="">Every status</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.charAt(0) + v.slice(1).toLowerCase()}</option>)}
        </select>
        <button className={`${lightBtn} ml-auto`} onClick={() => void q.refetch()}>Refresh</button>
      </div>
      <DataTable
        heads={["When", "Message", "To", "Account", "Status", ""]}
        rows={q.data ?? []}
        loading={q.isLoading}
        error={q.error}
        empty="No message."
        page={filter.page}
        onPage={(page) => setFilter({ ...filter, page })}
        render={(m) => (
          <tr key={m.message_id}>
            <Cell className="whitespace-nowrap">{time(m.created_at)}</Cell>
            <Cell>{kindName(m.kind)}</Cell>
            <Cell>{m.masked_recipient || "—"}</Cell>
            <Cell>{shortId(m.account_id)}</Cell>
            <Cell><StatusPill status={STATUS[m.status]} />{m.reason && <p className="mt-1 text-slate-500">Because {mailReason(m.reason)}</p>}</Cell>
            <Cell><button className={lightBtn} onClick={() => setOpen(m.message_id)}>Open</button></Cell>
          </tr>
        )}
      />
    </>
  );
}

function Message({ id, onBack }: { id: string; onBack: () => void }) {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const q = useQuery({
    queryKey: ["revenue", tenant, "messages", "one", id],
    queryFn: () => client.get<CustomerMessageDetail>("customer", `/v1/messages/${id}`),
  });
  const again = () => void qc.invalidateQueries({ queryKey: ["revenue", tenant, "messages"] });
  const resend = useMutation({
    mutationFn: (reason: string) => client.post("customer", `/v1/messages/${id}/resend`, { reason }),
    onSuccess: () => { toast.success("It is on its way again"); setAsking(false); again(); },
    onError: (e) => {
      // The service ends this refusal with its reason's code.
      const code = e instanceof ApiException ? /cannot be sent now: ([A-Z_]+)$/.exec(e.message)?.[1] : undefined;
      if (code) toast.error(`It cannot be sent now: ${mailReason(code)}.`);
      else report("It could not be sent again.")(e);
      again();
    },
  });
  const m = q.data;
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <button className={lightBtn} onClick={onBack}>Back</button>
        {m && <h3 className="text-slate-800 text-sm font-bold">{kindName(m.kind)}</h3>}
        {m && <StatusPill status={STATUS[m.status]} />}
        {m && m.status !== "QUEUED" && m.status !== "SENDING" && <button className={`${lightBtn} ml-auto`} onClick={() => setAsking(true)}>Send again</button>}
      </div>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <Notice>The message could not be read.</Notice>}
      {m && (
        <>
          <p>To {m.masked_recipient || "no address yet"}, account {shortId(m.account_id)}.{m.accepted_at && ` The mail server took it on ${time(m.accepted_at)}. Whether it reached the customer is not known.`}</p>
          {m.reason && <Notice>{STATUS[m.status].charAt(0) + STATUS[m.status].slice(1).toLowerCase()}, because {mailReason(m.reason)}.</Notice>}
          {m.text && <Paper text={m.text} />}
          {(m.tries ?? []).length > 0 && (
            <ul className="list-disc pl-5 leading-6">
              {m.tries!.map((t) => (
                <li key={t.at}>{time(t.at)}: {TRIED[t.outcome] ?? t.outcome}{t.reason && `, because ${mailReason(t.reason)}`}.{t.resent_by && ` Asked for by ${who(t.resent_by)}: ${t.resend_reason}`}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {asking && m && (
        <ReasonDialog title="Send it again" subtitle={m.status === "ACCEPTED" || m.status === "UNKNOWN" ? "The customer may get it twice." : undefined} confirmLabel="Send again" pending={resend.isPending} onClose={() => setAsking(false)} onConfirm={(r) => resend.mutate(r)} />
      )}
    </section>
  );
}
