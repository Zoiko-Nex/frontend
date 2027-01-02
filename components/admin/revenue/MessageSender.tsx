"use client";

/**
 * Who a brand's emails to customers come from. Nothing is sent until a code
 * emailed to the reply address was entered here: that proves the brand reads it.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { MessageSender } from "@/lib/admin/messages";
import { Field, StatusPill, inputClass, inputMonoClass } from "@/components/admin/primitives";
import { nullIfMissing, report, usePeople, useRevenue } from "./context";
import { Notice, ReasonDialog, card, day, lightBtn, primaryBtn } from "./shared";

export const LANGUAGES = ["en-US", "en-GB", "es-US", "es-ES", "fr-FR", "de-DE", "it-IT", "pt-PT"];
export const languageName = (code: string) => new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;

export function useSender(brand: string) {
  const { client, tenant } = useRevenue();
  return useQuery({
    queryKey: ["revenue", tenant, "message-sender", brand],
    queryFn: () => client.get<MessageSender>("customer", `/v1/message-settings?brand_id=${brand}`).catch(nullIfMissing),
    enabled: !!brand,
  });
}

export default function Sender({ brand, brandName, saved }: { brand: string; brandName: string; saved: MessageSender | null }) {
  const who = usePeople();
  const [editing, setEditing] = useState(false);
  if (editing) return <Form brand={brand} brandName={brandName} saved={saved} onDone={() => setEditing(false)} />;
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-slate-800 text-sm font-bold">Sender</h3>
        {saved && <StatusPill status={saved.verified_at ? "CONFIRMED" : "NOT CONFIRMED"} />}
        <button className={`${lightBtn} ml-auto`} onClick={() => setEditing(true)}>{saved ? "Change" : "Set up"}</button>
      </div>
      {saved ? (
        <p className="leading-5">
          Customers see <b>{saved.sender_name}</b>. Their replies go to <b className="break-all">{saved.reply_address}</b>. Language: {languageName(saved.locale)}.
          {" "}{saved.send_from_reply_address ? "Emails leave from the reply address itself." : "Emails leave from the ZoikoNex address under this name."}
          {" "}{saved.second_person_required ? "A second person approves each wording." : "One person may write and approve a wording."}
          <br /><span className="text-slate-500">Set by {who(saved.updated_by)}: {saved.reason}{saved.verified_at && ` Confirmed by ${who(saved.verified_by)} on ${day(saved.verified_at)}.`}</span>
        </p>
      ) : <p>Not set up. No email goes to this brand&apos;s customers.</p>}
      {saved && !saved.verified_at && <Confirm brand={brand} address={saved.reply_address} />}
    </section>
  );
}

function Confirm({ brand, address }: { brand: string; address: string }) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const [code, setCode] = useState("");
  const send = useMutation({
    mutationFn: () => client.post("customer", "/v1/message-settings/send-code", { brand_id: brand }),
    onSuccess: () => toast.success(`Code sent to ${address}`),
    onError: report("The code could not be sent."),
  });
  const confirm = useMutation({
    mutationFn: () => client.post("customer", "/v1/message-settings/confirm", { brand_id: brand, code: code.trim() }),
    onSuccess: () => { toast.success("Address confirmed"); void qc.invalidateQueries({ queryKey: ["revenue", tenant, "message-sender", brand] }); },
    onError: (e) => { setCode(""); report("The code could not be checked.")(e); },
  });
  return (
    <div className="border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
      <p>Confirm that you read {address}. Nothing is sent to customers before that.</p>
      <button className={`${lightBtn} w-fit`} disabled={send.isPending} onClick={() => send.mutate()}>{send.isPending ? "Sending…" : "Email a code to this address"}</button>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (code.trim()) confirm.mutate(); }}>
        <Field label="Code from that email">
          <input aria-label="Code from that email" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className={`${inputMonoClass} max-w-[160px]`} />
        </Field>
        <button type="submit" className={primaryBtn} disabled={!code.trim() || confirm.isPending}>Confirm</button>
      </form>
    </div>
  );
}

function Form({ brand, brandName, saved, onDone }: { brand: string; brandName: string; saved: MessageSender | null; onDone: () => void }) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const [name, setName] = useState(saved?.sender_name ?? brandName);
  const [address, setAddress] = useState(saved?.reply_address ?? "");
  const [fromReply, setFromReply] = useState(saved?.send_from_reply_address ?? false);
  const [locale, setLocale] = useState(saved?.locale ?? "");
  const [second, setSecond] = useState(saved?.second_person_required ?? true);
  const [saving, setSaving] = useState(false);
  const again = !!saved?.verified_at && (address.trim() !== saved.reply_address || fromReply !== saved.send_from_reply_address);

  const save = useMutation({
    mutationFn: (reason: string) =>
      client.post("customer", "/v1/message-settings", {
        brand_id: brand, sender_name: name.trim(), reply_address: address.trim(), send_from_reply_address: fromReply,
        locale, second_person_required: second, reason, version: saved?.version ?? 0,
      }),
    onSuccess: () => { toast.success("Saved"); onDone(); void qc.invalidateQueries({ queryKey: ["revenue", tenant, "message-sender", brand] }); },
    onError: report("The sender could not be saved."),
  });
  const codes = saved && !LANGUAGES.includes(saved.locale) ? [saved.locale, ...LANGUAGES] : LANGUAGES;

  return (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">Sender</h3>
      <Field label="Name the customer sees" hint="Use the brand's name, not the company that signed with the carrier.">
        <input aria-label="Name the customer sees" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={`${inputClass} max-w-lg`} />
      </Field>
      <Field label="Address for replies" hint="A mailbox your team reads. You confirm it with a code.">
        <input aria-label="Address for replies" type="email" maxLength={254} value={address} onChange={(e) => setAddress(e.target.value)} className={`${inputClass} max-w-lg`} />
      </Field>
      <Field label="Language of the emails">
        <select aria-label="Language of the emails" value={locale} onChange={(e) => setLocale(e.target.value)} className={`${inputClass} max-w-xs`}>
          <option value="">Choose</option>
          {codes.map((c) => <option key={c} value={c}>{languageName(c)}</option>)}
        </select>
      </Field>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5" checked={second} onChange={(e) => setSecond(e.target.checked)} />
        <span>A second person must approve each wording<br /><span className="text-slate-500">Off: the person who wrote it may approve it too.</span></span>
      </label>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5" checked={fromReply} onChange={(e) => setFromReply(e.target.checked)} />
        <span>Send from the reply address itself<br /><span className="text-slate-500">Only if the ZoikoNex mail server may send for your domain. Ask ZoikoNex support first.</span></span>
      </label>
      {again && <Notice>The address must be confirmed again. Until then no email goes to this brand&apos;s customers.</Notice>}
      {saved && locale !== saved.locale && <Notice>Each language has its own wording. Emails stop until a wording in the new language is approved.</Notice>}
      <div className="flex gap-2">
        <button className={primaryBtn} disabled={!name.trim() || !address.trim() || !locale} onClick={() => setSaving(true)}>Save</button>
        <button className={lightBtn} onClick={onDone}>Cancel</button>
      </div>
      {saving && <ReasonDialog title="Save the sender" confirmLabel="Save" pending={save.isPending} onClose={() => setSaving(false)} onConfirm={(r) => save.mutate(r)} />}
    </section>
  );
}
