"use client";

/** What a customer agreed to: the fields to record it, and the card on the customer's record. */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import {
  ANSWERS, MARKETING, TOPICS, WAYS, consentBody, needsProof, nothingSaid, proofMissing,
  type ConsentTerms, type ConsentView, type Said,
} from "@/lib/admin/consent";
import { DOCUMENTS } from "@/lib/admin/brand-setup";
import { Field, Modal, ModalActions, inputClass } from "@/components/admin/primitives";
import { LANGUAGES, languageName } from "@/components/admin/revenue/MessageSender";
import { lightBtn } from "@/components/admin/revenue/shared";

/** `documents`: the ones to ask about. `agreed`: the offers the customer gets now, which can be turned off. */
export function ConsentFields({ terms, documents, agreed = [], value, onChange }: {
  terms: ConsentTerms | null | undefined; documents: string[]; agreed?: string[]; value: Said; onChange: (s: Said) => void;
}) {
  const set = (topic: string, yes: boolean | undefined) => {
    const said = { ...value.said };
    if (yes === undefined) delete said[topic]; else said[topic] = yes;
    onChange({ ...value, said });
  };
  return (
    <>
      {documents.map((topic) => {
        const d = terms?.documents[topic];
        return d && (
          <label key={topic} className="flex items-start gap-2 cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={!!value.said[topic]} onChange={(e) => set(topic, e.target.checked || undefined)} />
            <span>
              {topic === "PRIVACY_NOTICE" ? "Was given the" : "Agreed to the"}{" "}
              <a href={d.url} target="_blank" rel="noopener noreferrer" className="text-sky-700 font-semibold underline">{DOCUMENTS[topic].toLowerCase()}</a>, version {d.version}
            </span>
          </label>
        );
      })}
      {Object.entries(MARKETING).map(([topic, label]) => {
        const now = agreed.includes(topic);
        return (
          <label key={topic} className="flex items-start gap-2 cursor-pointer">
            <input type="checkbox" className="mt-0.5" checked={value.said[topic] ?? now} onChange={(e) => set(topic, e.target.checked === now ? undefined : e.target.checked)} />
            <span>{label} <span className="text-slate-500">(the customer&apos;s own choice)</span></span>
          </label>
        );
      })}
      <Field label="How the customer said it">
        <select aria-label="How the customer said it" value={value.how} onChange={(e) => onChange({ ...value, how: e.target.value })} className={inputClass}>
          {Object.entries(WAYS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      {needsProof(value) && (
        <Field label="Where the proof is kept" hint="Such as the number of the signed form or the call recording. No personal details. Texts and calls with offers need written agreement.">
          <input aria-label="Where the proof is kept" autoComplete="off" maxLength={200} value={value.proof} onChange={(e) => onChange({ ...value, proof: e.target.value })} className={inputClass} />
        </Field>
      )}
    </>
  );
}

export function ConsentCard({ customerId }: { customerId: string }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ["customers", "consents", customerId],
    queryFn: () => api.get<ConsentView>("customer", `/v1/customers/${customerId}/consents`),
  });
  const v = q.data;
  const latest = v?.records.filter((r, i) => v.records.findIndex((x) => x.topic === r.topic) === i) ?? [];
  return (
    <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex flex-col gap-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-slate-700">Consent</span>
        {v && <button type="button" className={lightBtn} onClick={() => setOpen(true)}>Record</button>}
      </div>
      {v && <Language customerId={customerId} now={v.language} />}
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <p role="alert" className="text-rose-700">{errMessage(q.error, "The consent could not be loaded.")}</p>}
      {v && !v.terms && <p className="text-amber-800">The brand&apos;s terms could not be read, so this may be incomplete.</p>}
      {v?.terms && Object.keys(v.terms.documents).length === 0 && <p className="text-amber-800">This brand has no approved terms in use. Add them under Brand Setup.</p>}
      {v?.outstanding.map((t) => <p key={t} className="text-amber-800">No record for the {TOPICS[t].toLowerCase()}, version {v.terms?.documents[t]?.version}.</p>)}
      {v && latest.length === 0 && <p className="text-slate-500">Nothing recorded yet. No offers may be sent.</p>}
      {latest.map((r) => <p key={r.consent_id}><b className="text-slate-800">{TOPICS[r.topic] ?? r.topic}</b>: {line(r)}</p>)}
      {v && v.records.length > latest.length && (
        <details className="text-slate-500">
          <summary className="cursor-pointer font-semibold">Everything recorded ({v.records.length})</summary>
          <ul className="mt-1.5 flex flex-col gap-1">{v.records.map((r) => <li key={r.consent_id}>{TOPICS[r.topic] ?? r.topic}: {line(r)}</li>)}</ul>
        </details>
      )}
      {/* New terms start the form again: a tick counts for the version it was made on. */}
      {open && v && <RecordConsent key={JSON.stringify(v.terms?.documents)} customerId={customerId} view={v} agreed={latest.filter((r) => r.action === "AGREED").map((r) => r.topic)} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Language({ customerId, now }: { customerId: string; now: string }) {
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: (language: string) => api.post("customer", `/v1/customers/${customerId}/language`, { language }),
    onSuccess: () => { toast.success("Saved"); return qc.invalidateQueries({ queryKey: ["customers", "consents", customerId] }); },
    onError: (e) => toast.error(errMessage(e, "The language could not be saved.")),
  });
  return (
    <label className="flex flex-wrap items-center gap-2">Write to the customer in
      <select aria-label="Language" disabled={save.isPending} value={save.isPending ? save.variables : now} onChange={(e) => save.mutate(e.target.value)} className={`${inputClass} max-w-[15rem]`}>
        <option value="">The brand&apos;s language</option>
        {[...new Set([...(now ? [now] : []), ...LANGUAGES])].map((l) => <option key={l} value={l}>{languageName(l)}</option>)}
      </select>
    </label>
  );
}

function line(r: ConsentView["records"][number]) {
  return [`${ANSWERS[r.action]}${r.document_version ? ` version ${r.document_version}` : ""}`, new Date(r.recorded_at).toLocaleString(), WAYS[r.how] ?? r.how, r.proof].filter(Boolean).join(", ");
}

function RecordConsent({ customerId, view, agreed, onClose }: { customerId: string; view: ConsentView; agreed: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [said, setSaid] = useState(nothingSaid);
  const body = consentBody(said, view.terms);
  const refresh = () => qc.invalidateQueries({ queryKey: ["customers", "consents", customerId] });
  const save = useMutation({
    mutationFn: () => api.post("customer", `/v1/customers/${customerId}/consents`, body),
    onSuccess: () => { toast.success("Recorded"); onClose(); return refresh(); },
    onError: (e) => { toast.error(errMessage(e, "It could not be recorded.")); void refresh(); },
  });
  return (
    <Modal title="Record what the customer said" subtitle="Change only what the customer told you. A record cannot be changed later, only followed by a new one." onClose={onClose}
      footer={<ModalActions onCancel={onClose} onConfirm={() => save.mutate()} confirmLabel="Record" pending={save.isPending} disabled={!body || proofMissing(said)} />}>
      <ConsentFields terms={view.terms} documents={view.outstanding} agreed={agreed} value={said} onChange={setSaid} />
    </Modal>
  );
}
