"use client";

/** Incidents: what is wrong, who has it, and who was told. The rota is the second tab. */

import React, { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { listOf } from "@/lib/admin/envelope";
import { CHANNEL_NAMES, INCIDENT_STATUS, messageStatus, type Incident, type IncidentPage } from "@/lib/admin/oncall";
import { when } from "@/lib/admin/tickets";
import { Modal, StatusPill } from "@/components/admin/primitives";
import { RevenueProvider, nullIfMissing, report, usePeople } from "@/components/admin/revenue/context";
import { Cell, DataTable, ReasonDialog, Tabs, lightBtn, primaryBtn } from "@/components/admin/revenue/shared";
import { Choice } from "./Tickets";
import { OnCallRota } from "./OnCallRota";

const VIEWS = { OPEN: "Nobody has it", INVESTIGATING: "Being worked on", RESOLVED: "Resolved", CLOSED: "Closed", "": "All" };

export default function Incidents({ tenantName }: { tenantName: string }) {
  return <RevenueProvider><Screen tenantName={tenantName} /></RevenueProvider>;
}

function Screen({ tenantName }: { tenantName: string }) {
  const [tab, setTab] = useState<"incidents" | "rota">("incidents");
  return (
    <div className="self-stretch flex flex-col gap-5 w-full font-sans text-xs text-slate-700">
      <Tabs value={tab} onChange={setTab} tabs={[["incidents", "Incidents"], ["rota", "On call"]]} />
      {tab === "incidents" ? <List /> : <OnCallRota tenantName={tenantName} />}
    </div>
  );
}

function List() {
  const [status, setStatus] = useState("OPEN");
  const [open, setOpen] = useState("");
  const person = usePeople();
  const q = useQuery({
    queryKey: ["incidents", status],
    queryFn: async () => listOf<Incident>(await api.get("integration", `/v1/incidents?limit=200&status=${status}`), "incidents"),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const chosen = q.data?.find((i) => i.incident_id === open);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-44"><Choice label="Show" value={status} options={VIEWS} onChange={setStatus} /></div>
        <button className={`${lightBtn} ml-auto`} onClick={() => void q.refetch()}>Refresh</button>
      </div>
      <DataTable
        heads={["Incident", "Severity", "Since", "Who has it", "Status"]}
        rows={q.data ?? []}
        loading={q.isLoading}
        error={q.error}
        empty="No incident here."
        render={(i) => (
          <tr key={i.incident_id}>
            <Cell><button className="text-left cursor-pointer font-bold text-sky-700" onClick={() => setOpen(i.incident_id)}>{i.title}</button></Cell>
            <Cell><StatusPill status={i.severity} size="xs" /></Cell>
            <Cell>{when(i.created_at)}</Cell>
            <Cell className="break-all">{i.owner ? person(i.owner) : "Nobody"}</Cell>
            <Cell>{INCIDENT_STATUS[i.status] ?? i.status}</Cell>
          </tr>
        )}
      />
      {q.data?.length === 200 && <p className="text-slate-500">Only the first 200 are shown.</p>}
      {chosen && <Detail key={chosen.incident_id} incident={chosen} onClose={() => setOpen("")} />}
    </>
  );
}

function Detail({ incident: i, onClose }: { incident: Incident; onClose: () => void }) {
  const qc = useQueryClient();
  const person = usePeople();
  const [resolving, setResolving] = useState(false);
  const move = useMutation({
    mutationFn: (body: { status: string; resolution_note?: string }) => api.patch("integration", `/v1/incidents/${i.incident_id}`, body),
    onSuccess: (_, { status }) => {
      toast.success(status === "INVESTIGATING" ? "It is yours. Nobody else will be told." : "Saved");
      void qc.invalidateQueries({ queryKey: ["incidents"] });
      onClose();
    },
    onError: report("The incident could not be changed."),
  });
  if (resolving)
    return <ReasonDialog title="Resolve this incident" subtitle={i.title} label="What was found and done" confirmLabel="Resolve" pending={move.isPending} onClose={() => setResolving(false)} onConfirm={(resolution_note) => move.mutate({ status: "RESOLVED", resolution_note })} />;
  return (
    <Modal title={i.title} subtitle={`${i.severity}, since ${when(i.created_at)}`} onClose={onClose} width="w-[600px]"
      footer={
        <>
          {i.status === "RESOLVED" && <button className={primaryBtn} disabled={move.isPending} onClick={() => move.mutate({ status: "CLOSED" })}>Close it</button>}
          {(i.status === "OPEN" || i.status === "INVESTIGATING") && <button className={i.status === "OPEN" ? lightBtn : primaryBtn} disabled={move.isPending} onClick={() => setResolving(true)}>Resolved</button>}
          {i.status === "OPEN" && <button className={primaryBtn} disabled={move.isPending} onClick={() => move.mutate({ status: "INVESTIGATING" })}>Take it</button>}
        </>
      }>
      <p className="whitespace-pre-wrap break-words">{i.description}</p>
      <p>{i.owner ? `${person(i.owner)} has it.` : "Nobody has it yet."}</p>
      {i.resolution_note && <p>Resolved by {person(i.resolved_by)}: {i.resolution_note}</p>}
      <Told id={i.incident_id} />
    </Modal>
  );
}

/** Who was told, and whether it was sent. */
function Told({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["incidents", "page", id],
    queryFn: () => api.get<IncidentPage>("integration", `/v1/incidents/${id}/page`).catch(nullIfMissing),
    refetchInterval: 15_000,
  });
  if (q.isLoading) return <p className="text-slate-500">Loading…</p>;
  if (q.isError) return <p className="text-rose-600">Who was told could not be read.</p>;
  if (!q.data) return <p className="text-slate-500">Nobody was told by text or email: on-call alerts were off, or are not set for this severity.</p>;
  const { messages, next_at } = q.data;
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-slate-800 font-bold">Who was told</h4>
      {messages.length === 0 && <p className="text-rose-600">Nobody could be reached. Check the On call tab.</p>}
      <ul className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
        {messages.map((m) => (
          <li key={`${m.step}-${m.name}-${m.channel}`} className="py-1.5 flex justify-between gap-3">
            <span><span className="font-semibold">{m.name}</span>, {CHANNEL_NAMES[m.channel].toLowerCase()}: <span className={m.status === "FAILED" || m.status === "UNKNOWN" ? "text-rose-600" : ""}>{messageStatus(m)}</span>{m.detail && <span className="text-slate-500"> ({m.detail})</span>}</span>
            <span className="text-slate-500 whitespace-nowrap">{when(m.created_at)}</span>
          </li>
        ))}
      </ul>
      {next_at && <p className="text-slate-500">If nobody takes it, the next people are told at {when(next_at)}.</p>}
    </div>
  );
}
