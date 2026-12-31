"use client";

/** A customer asks for a copy of their data, or for its erasure; and legal holds (closure item 34). */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiException } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { today } from "@/lib/admin/dates";
import { KINDS, REFUSALS, copyPage, isWaiting, standing, type DataCopy, type PrivacyRequest, type PrivacyView } from "@/lib/admin/privacy";
import { saveFile } from "@/lib/save-file";
import { Field, Modal, ModalActions, inputClass } from "@/components/admin/primitives";
import { Notice, ReasonDialog, day, lightBtn } from "@/components/admin/revenue/shared";

const waitingKey = ["customers", "privacy-waiting"];
const ENDS: Record<string, PrivacyRequest["status"]> = { done: "DONE", refuse: "REFUSED", withdraw: "WITHDRAWN" };
const noAccess = (e: unknown) => e instanceof ApiException && e.status === 403;

/** Every request that is not finished, first due first. */
export function PrivacyQueue({ onOpenCustomer }: { onOpenCustomer: (customerId: string) => void }) {
  const q = useQuery({
    queryKey: waitingKey,
    queryFn: async () => (await api.get<{ requests: PrivacyRequest[] }>("customer", "/v1/privacy-requests")).requests,
    retry: false,
  });
  if (q.isError && !noAccess(q.error)) return <Notice>Could not read the privacy requests: {errMessage(q.error, "unknown error")}</Notice>;
  if (!q.data?.length) return null;
  return (
    <div className="self-stretch bg-white border border-slate-200 rounded-2xl p-4 flex flex-col gap-2 text-xs text-slate-700">
      <span className="font-bold text-slate-800 text-sm">Privacy requests to finish ({q.data.length})</span>
      {q.data.map((r) => (
        <div key={r.request_id} className="flex flex-wrap items-center gap-3">
          <Due r={r} />
          <span className="font-semibold">{KINDS[r.kind]}{r.masked_name ? `, ${r.masked_name}` : ""}</span>
          <span className="text-slate-500 flex-1 min-w-0">{standing(r)}</span>
          <button type="button" className={lightBtn} onClick={() => onOpenCustomer(r.customer_id)}>Open customer</button>
        </div>
      ))}
    </div>
  );
}

function Due({ r }: { r: PrivacyRequest }) {
  const late = r.due_on < today();
  return <span className={late ? "text-rose-700 font-bold" : "text-slate-500"}>{late ? "Late, was due" : "Due"} {day(r.due_on)}</span>;
}

type Dialog = { is: "new"; kind: PrivacyRequest["kind"] } | { is: "erase" | "done" | "refuse" | "withdraw"; r: PrivacyRequest } | { is: "hold" } | { is: "lift"; id: string } | { is: "copy"; copy: DataCopy };

export function PrivacyCard({ customerId, onErased }: { customerId: string; onErased: () => void }) {
  const qc = useQueryClient();
  const key = ["customers", "privacy", customerId];
  const base = `/v1/customers/${customerId}`;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [received, setReceived] = useState("");
  const [refusal, setRefusal] = useState("NOT_VERIFIED");
  const close = () => setDialog(null);
  const q = useQuery({ queryKey: key, queryFn: () => api.get<PrivacyView>("customer", `${base}/privacy-requests`), retry: false });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: waitingKey });
  };
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: object; done: string }) => api.post<PrivacyView>("customer", base + path, body ?? {}),
    onSuccess: (_v, { path, done }) => {
      toast.success(done);
      close();
      refresh();
      if (path.endsWith("/erase")) onErased();
    },
    onError: (e) => { toast.error(errMessage(e, "It could not be done.")); refresh(); },
  });
  const copy = useMutation({
    mutationFn: (r: PrivacyRequest) => api.post<DataCopy>("customer", `${base}/privacy-requests/${r.request_id}/copy`, {}),
    onSuccess: (c) => { setDialog({ is: "copy", copy: c }); refresh(); },
    onError: (e) => toast.error(errMessage(e, "The copy could not be made.")),
    gcTime: 0,
  });
  const second = useMutation({
    mutationFn: (required: boolean) => api.put("customer", "/v1/privacy-settings", { second_person_required: required }),
    onSuccess: () => { toast.success("Saved"); refresh(); },
    onError: (e) => toast.error(errMessage(e, "It could not be saved.")),
  });
  const step = (r: PrivacyRequest, what: string, done: string, body?: object) => act.mutate({ path: `/privacy-requests/${r.request_id}/${what}`, body, done });

  const v = q.data;
  const hold = v?.legal_holds.find((h) => !h.lifted_at);
  const erased = v?.requests.some((r) => r.erased_at);
  const waiting = v?.requests.filter(isWaiting) ?? [];
  const ended = v?.requests.filter((r) => !isWaiting(r)) ?? [];
  const busy = act.isPending || copy.isPending;
  if (q.isError && noAccess(q.error)) return null;

  return (
    <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex flex-col gap-2.5 text-xs">
      <span className="font-bold text-slate-700">Privacy</span>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <p role="alert" className="text-rose-700">{errMessage(q.error, "The privacy requests could not be loaded.")}</p>}
      {hold && (
        <Notice>
          <b>Legal hold.</b> Nothing may be erased. Do not tell the customer about the hold. {hold.reason}{" "}
          {v?.may_approve && <button type="button" className={lightBtn} onClick={() => setDialog({ is: "lift", id: hold.hold_id })}>Lift the hold</button>}
        </Notice>
      )}
      {waiting.map((r) => (
        <div key={r.request_id} className="bg-white rounded-lg border border-slate-200 p-2.5 flex flex-col gap-1.5">
          <div className="flex flex-wrap justify-between gap-2"><b className="text-slate-800">{KINDS[r.kind]}</b><Due r={r} /></div>
          <p className="text-slate-600">{standing(r)}.</p>
          <div className="flex flex-wrap gap-1.5">
            {r.status === "OPEN" && !r.verified && (v?.identity_checked
              ? <button type="button" disabled={busy} className={lightBtn} onClick={() => step(r, "verify", "Identity confirmed")}>I checked, it is the customer</button>
              : <p className="text-amber-800">Use the emailed code or line PIN on this customer&apos;s page first.</p>)}
            {r.kind === "EXPORT" && r.verified && <button type="button" disabled={busy} className={lightBtn} onClick={() => copy.mutate(r)}>{copy.isPending ? "Making…" : r.exported_at ? "Make it again" : "Make the copy"}</button>}
            {r.kind === "ERASE" && r.status === "OPEN" && r.verified && (v?.may_approve
              ? <button type="button" disabled={busy || !!hold} className={lightBtn} onClick={() => setDialog({ is: "erase", r })}>Approve and erase</button>
              : <p className="text-slate-500">Someone who may approve erasure must do the rest.</p>)}
            {(r.status === "CARRIER" || (r.exported_at && !r.export_missing)) && <button type="button" disabled={busy} className={lightBtn} onClick={() => setDialog({ is: "done", r })}>{r.kind === "EXPORT" ? "Customer has it" : "Carrier was asked"}</button>}
            {r.status === "OPEN" && <button type="button" disabled={busy} className={lightBtn} onClick={() => setDialog({ is: "refuse", r })}>Refuse</button>}
            {r.status === "OPEN" && <button type="button" disabled={busy} className={lightBtn} onClick={() => setDialog({ is: "withdraw", r })}>Customer took it back</button>}
          </div>
        </div>
      ))}
      {v && !erased && (
        <div className="flex flex-wrap gap-1.5">
          {(["EXPORT", "ERASE"] as const).filter((k) => !waiting.some((r) => r.kind === k)).map((k) => (
            <button key={k} type="button" className={lightBtn} onClick={() => { setReceived(today()); setDialog({ is: "new", kind: k }); }}>{k === "EXPORT" ? "Customer wants a copy" : "Customer wants erasure"}</button>
          ))}
          {v.may_approve && !hold && <button type="button" className={lightBtn} onClick={() => setDialog({ is: "hold" })}>Place a legal hold</button>}
        </div>
      )}
      {ended.length > 0 && (
        <details className="text-slate-500">
          <summary className="cursor-pointer font-semibold">Finished requests ({ended.length})</summary>
          <ul className="mt-1.5 flex flex-col gap-1">{ended.map((r) => <li key={r.request_id}>{KINDS[r.kind]}, {day(r.closed_at)}: {standing(r)}. {r.note}</li>)}</ul>
        </details>
      )}
      {v?.may_approve && (
        <label className="flex items-start gap-2 text-slate-500 cursor-pointer">
          <input type="checkbox" className="mt-0.5" disabled={second.isPending} checked={v.second_person_required} onChange={(e) => second.mutate(e.target.checked)} />
          <span>A second person must approve every erasure (for all customers)</span>
        </label>
      )}

      {dialog?.is === "new" && (
        <Modal title={KINDS[dialog.kind]} subtitle="Record that the customer asked. The answer is due 28 days after they did." onClose={close}
          footer={<ModalActions onCancel={close} pending={act.isPending} disabled={!received} confirmLabel="Record the request"
            onConfirm={() => act.mutate({ path: "/privacy-requests", body: { kind: dialog.kind, received_on: received }, done: "Request recorded" })} />}>
          <Field label="Day the customer asked"><input type="date" aria-label="Day the customer asked" max={today()} value={received} onChange={(e) => setReceived(e.target.value)} className={inputClass} /></Field>
        </Modal>
      )}
      {dialog?.is === "erase" && (
        <Modal title="Erase this customer's details" onClose={close}
          footer={<ModalActions onCancel={close} pending={act.isPending} destructive confirmLabel="Erase for good" onConfirm={() => step(dialog.r, "erase", "The personal details were erased")} />}>
          <p><b>Destroyed for good:</b> name, email, phone numbers, addresses, and what was written in support tickets. The customer is closed.</p>
          <p><b>Kept, without those details:</b> bills, payments, tax and account records, what the customer agreed to, and the proof of this erasure.</p>
          <p><b>Not covered here:</b> identity documents and public fraud reports. The carrier must be asked separately.</p>
          <p>It is refused while a line is on or a bill is unpaid.</p>
        </Modal>
      )}
      {(dialog?.is === "done" || dialog?.is === "refuse" || dialog?.is === "withdraw") && (
        <ReasonDialog
          key={dialog.is}
          title={{ done: dialog.r.kind === "EXPORT" ? "The customer has the copy" : "The carrier was asked", refuse: "Refuse the request", withdraw: "The customer took it back" }[dialog.is]}
          subtitle="This cannot be changed later. No personal details in the note."
          label={{ done: dialog.r.kind === "EXPORT" ? "How it was given" : "When and how, with the carrier's reference", refuse: "What the customer was told", withdraw: "How they said so" }[dialog.is]}
          confirmLabel={dialog.is === "refuse" ? "Refuse" : "Finish"}
          destructive={dialog.is === "refuse"}
          pending={act.isPending}
          onClose={close}
          onConfirm={(note) => step(dialog.r, "close", "Saved", { status: ENDS[dialog.is], refusal: dialog.is === "refuse" ? refusal : "", note })}
        >
          {dialog.is === "refuse" && (
            <Field label="Why">
              <select aria-label="Why" value={refusal} onChange={(e) => setRefusal(e.target.value)} className={inputClass}>
                {Object.entries(REFUSALS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
              </select>
            </Field>
          )}
        </ReasonDialog>
      )}
      {(dialog?.is === "hold" || dialog?.is === "lift") && (
        <ReasonDialog key={dialog.is} title={dialog.is === "hold" ? "Place a legal hold" : "Lift the legal hold"}
          subtitle={dialog.is === "hold" ? "Nothing of this customer can be erased until it is lifted. Write the case or order number, no personal details." : "After this the customer's details can be erased again."}
          confirmLabel={dialog.is === "hold" ? "Place the hold" : "Lift the hold"} pending={act.isPending} onClose={close}
          onConfirm={(note) => act.mutate({ path: dialog.is === "hold" ? "/legal-holds" : `/legal-holds/${dialog.id}/lift`, body: { note }, done: "Saved" })} />
      )}
      {dialog?.is === "copy" && (
        <Modal title="The copy is ready" subtitle="Save it, give it to the customer, then delete it from this computer." onClose={close}>
          {dialog.copy.missing.length > 0 && <Notice>Could not read: {dialog.copy.missing.join(", ")}. Do not give this copy to the customer. Make it again later.</Notice>}
          {dialog.copy.newest_only.length > 0 && <Notice tone="slate">Only the newest entries are in it for: {dialog.copy.newest_only.join(", ")}. The copy says so.</Notice>}
          {dialog.copy.missing.length === 0 && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={lightBtn} onClick={() => saveFile(copyPage(dialog.copy), "text/html;charset=utf-8", `data-copy-${dialog.copy.request_id.slice(0, 8)}.html`)}>Save to read or print</button>
              <button type="button" className={lightBtn} onClick={() => saveFile(JSON.stringify(dialog.copy, null, 2), "application/json", `data-copy-${dialog.copy.request_id.slice(0, 8)}.json`)}>Save as data (JSON)</button>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
