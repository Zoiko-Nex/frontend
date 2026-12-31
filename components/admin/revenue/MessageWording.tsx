"use client";

/**
 * What a brand's emails say. A wording never changes: an edit is a new version,
 * which its writer tests on themselves before it can be approved.
 */

import React, { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf } from "@/lib/admin/envelope";
import type { MessageKind, MessageSender, MessageText, MessageWording } from "@/lib/admin/messages";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { report, usePeople, useRevenue } from "./context";
import { Notice, ReasonDialog, card, day, lightBtn, primaryBtn } from "./shared";
import { LANGUAGES, languageName } from "./MessageSender";

const NAMES: Record<string, string> = {
  BILL_READY: "Bill ready",
  CREDIT_NOTE: "Credit note",
  PAYMENT_WARNING: "Warning before a suspension",
  LINE_SUSPENDED: "Line suspended",
  LINE_RESTORED: "Line restored",
  LINE_CANCELLED: "Line cancelled",
  TICKET_REPLY: "Answer to a support ticket",
};
/** A kind added to the service later shows by its own code. */
export const kindName = (kind: string) => NAMES[kind] ?? kind.toLowerCase().replace(/_/g, " ");

const FIELDS: Record<string, string> = {
  brand_name: "Brand name",
  invoice_number: "Bill number",
  bill_total: "Bill total",
  due_on: "Day the bill is due",
  amount_due: "Amount owed",
  suspend_on: "Day the line may be suspended",
  cancel_on: "Day the line may be cancelled",
  ticket_number: "Ticket number",
  reply: "What staff wrote (body only)",
};
const fieldName = (f: string) => FIELDS[f] ?? f.replace(/_/g, " ");

export function useKinds() {
  const { client, tenant } = useRevenue();
  return useQuery({
    queryKey: ["revenue", tenant, "message-kinds"],
    queryFn: async () => listOf<MessageKind>(await client.get("customer", "/v1/message-kinds"), "message_kinds"),
    staleTime: Infinity,
  });
}

export default function Wording({ brand, sender }: { brand: string; sender: MessageSender | null }) {
  const kinds = useKinds();
  if (kinds.isLoading) return <p className="text-xs text-slate-500">Loading…</p>;
  if (kinds.isError) return <Notice>The kinds of messages could not be read.</Notice>;
  if (!sender) return <p className="text-xs text-slate-700">Set up the sender first. Its language decides which wording is used.</p>;
  return <Kinds brand={brand} kinds={kinds.data!} sender={sender} />;
}

/** The brand's language first; another one is used for customers who asked for it. */
function Kinds({ brand, kinds, sender }: { brand: string; kinds: MessageKind[]; sender: MessageSender }) {
  const [locale, setLocale] = useState(sender.locale);
  return (
    <>
      <Field label="Language" hint={locale === sender.locale ? "The brand's own language, used for everybody who asked for no other." : `Used for customers who asked for it. Until a wording is approved, they get the one in ${languageName(sender.locale)}.`}>
        <select aria-label="Language of the wording" value={locale} onChange={(e) => setLocale(e.target.value)} className={`${inputClass} max-w-xs`}>
          {[...new Set([sender.locale, ...LANGUAGES])].map((l) => <option key={l} value={l}>{languageName(l)}</option>)}
        </select>
      </Field>
      {kinds.map((k) => <KindCard key={`${k.kind} ${locale}`} brand={brand} kind={k} sender={sender} locale={locale} />)}
    </>
  );
}

function KindCard({ brand, kind, sender, locale }: { brand: string; kind: MessageKind; sender: MessageSender; locale: string }) {
  const { client, tenant } = useRevenue();
  const who = usePeople();
  const [editing, setEditing] = useState<MessageText | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const q = useQuery({
    queryKey: ["revenue", tenant, "wording", brand, kind.kind],
    queryFn: async () => listOf<MessageWording>(await client.get("customer", `/v1/message-templates?brand_id=${brand}&kind=${kind.kind}&limit=200`), "message_templates"),
  });
  const mine = (q.data ?? []).filter((t) => t.locale === locale);
  const now = mine.find((t) => t.status === "APPROVED");
  const drafts = mine.filter((t) => t.status === "DRAFT");
  const before = mine.filter((t) => t !== now && !drafts.includes(t));
  const withdraw = useDecision(brand, kind.kind, () => setWithdrawing(false));

  return (
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-slate-800 text-sm font-bold">{kindName(kind.kind)}</h3>
        {q.isSuccess && <StatusPill status={now ? "APPROVED" : "NO WORDING"} />}
        {q.isSuccess && !editing && (
          <span className="ml-auto flex gap-2">
            <button className={lightBtn} onClick={() => setEditing({ subject: now?.subject ?? "", body: now?.body ?? "" })}>{now ? "Change" : "Write"}</button>
            {now && <button className={lightBtn} onClick={() => setWithdrawing(true)}>Stop using</button>}
          </span>
        )}
      </div>
      <p className="text-slate-500">{kind.when}{kind.attachment === "BILL_PDF" && " The bill goes with it as a PDF; your own test email has none."}</p>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <Notice>The wording could not be read.</Notice>}
      {q.isSuccess && !now && (
        <p>Nothing approved in {languageName(locale)}, so {locale === sender.locale ? "this email is not sent." : `these customers get it in ${languageName(sender.locale)}.`}{locale === sender.locale && kind.kind === "PAYMENT_WARNING" && " No line can be suspended unless staff warn the customer another way."}</p>
      )}
      {now && (
        <>
          <Letter id={now.template_id} sender={sender} />
          <p className="text-slate-500">Version {now.template_version}, approved by {who(now.decided_by)} on {day(now.decided_at)}{now.decision_note ? `: ${now.decision_note}` : "."}</p>
        </>
      )}
      {editing && <Editor brand={brand} kind={kind} locale={locale} start={editing} onDone={() => setEditing(null)} />}
      {drafts.map((t) => <Draft key={t.template_id} brand={brand} t={t} sender={sender} inForce={now?.template_version ?? 0} />)}
      {before.length > 0 && (
        <details>
          <summary className="cursor-pointer text-slate-500">Earlier versions ({before.length})</summary>
          {before.map((t) => (
            <div key={t.template_id} className="mt-3 flex flex-col gap-1">
              <p>Version {t.template_version}, {t.status === "DRAFT" ? "never approved" : `${t.status.toLowerCase()} on ${day(t.decided_at)}`}{t.decision_note && `: ${t.decision_note}`}</p>
              <Paper text={t} />
            </div>
          ))}
        </details>
      )}
      {withdrawing && now && (
        <ReasonDialog title={`Stop using this wording`} subtitle={locale === sender.locale ? "This email is then not sent at all, until another wording is approved." : `These customers then get it in ${languageName(sender.locale)}.`} confirmLabel="Stop using" destructive pending={withdraw.isPending} onClose={() => setWithdrawing(false)}
          onConfirm={(reason) => withdraw.mutate({ id: now.template_id, action: "withdraw", reason, text: "No longer used" })} />
      )}
    </section>
  );
}

function useDecision(brand: string, kind: string, done: () => void) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const again = () => void qc.invalidateQueries({ queryKey: ["revenue", tenant, "wording", brand, kind] });
  return useMutation({
    mutationFn: (v: { id: string; action: "test" | "approve" | "reject" | "withdraw"; reason?: string; text: string }) =>
      client.post("customer", `/v1/message-templates/${v.id}/${v.action}`, v.action === "test" ? undefined : { reason: v.reason }),
    onSuccess: (_, v) => { toast.success(v.text); done(); again(); },
    onError: (e) => { report("It could not be done.")(e); again(); },
  });
}

function Draft({ brand, t, sender, inForce }: { brand: string; t: MessageWording; sender: MessageSender; inForce: number }) {
  const who = usePeople();
  const { userId, superAdmin } = useRevenue();
  const [dialog, setDialog] = useState<"approve" | "reject" | null>(null);
  const act = useDecision(brand, t.kind, () => setDialog(null));
  const stop =
    t.template_version < inForce ? "A newer version is in use. Turn this one down."
      : !sender.verified_at ? "Confirm the sender's address first. Then send yourself a test."
        : !t.tested_at ? "Send yourself a test and read it before it can be approved."
          : sender.second_person_required && !superAdmin && t.created_by === userId ? "You wrote this, so another person must approve it." : "";
  return (
    <div className="border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-slate-800">Version {t.template_version}, waiting for approval</b>
        <span className="text-slate-500">written by {who(t.created_by)} on {day(t.created_at)}{t.tested_at && `, tested by ${who(t.tested_by)}`}</span>
      </div>
      <Letter id={t.template_id} sender={sender} />
      {stop && <p className="text-amber-800">{stop}</p>}
      <div className="flex flex-wrap gap-2">
        <button className={lightBtn} disabled={act.isPending || !sender.verified_at} onClick={() => act.mutate({ id: t.template_id, action: "test", text: "Test sent to the email you sign in with" })}>Send me a test</button>
        <button className={primaryBtn} disabled={act.isPending || !!stop} onClick={() => setDialog("approve")}>Approve</button>
        <button className={lightBtn} disabled={act.isPending} onClick={() => setDialog("reject")}>Turn down</button>
      </div>
      {dialog === "approve" && (
        <ReasonDialog title="Approve this wording" subtitle={inForce ? `It replaces version ${inForce} at once.` : "It is used from now on."} label="Note" optional confirmLabel="Approve" pending={act.isPending} onClose={() => setDialog(null)}
          onConfirm={(reason) => act.mutate({ id: t.template_id, action: "approve", reason, text: "Approved and in use" })} />
      )}
      {dialog === "reject" && (
        <ReasonDialog title="Turn down this wording" confirmLabel="Turn down" destructive pending={act.isPending} onClose={() => setDialog(null)}
          onConfirm={(reason) => act.mutate({ id: t.template_id, action: "reject", reason, text: "Turned down" })} />
      )}
    </div>
  );
}

/** A wording filled in with example facts by the service, as a customer reads it. */
function Letter({ id, sender }: { id: string; sender: MessageSender }) {
  const { client, tenant } = useRevenue();
  const q = useQuery({
    // The example carries the sender's name, so it is read again when that changes.
    queryKey: ["revenue", tenant, "wording-example", id, sender.version],
    queryFn: () => client.get<MessageWording & { preview: MessageText | null }>("customer", `/v1/message-templates/${id}`),
  });
  if (q.isLoading) return <p className="text-slate-500">Loading…</p>;
  if (!q.data) return <Notice>The example could not be read.</Notice>;
  return <Paper text={q.data.preview ?? q.data} note={q.data.preview ? "Shown with example facts." : undefined} />;
}

export function Paper({ text, note }: { text: MessageText; note?: string }) {
  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 max-w-2xl">
      <p className="font-bold text-slate-800 break-words">{text.subject}</p>
      <p className="mt-2 leading-5 whitespace-pre-line break-words">{text.body}</p>
      {note && <p className="mt-2 text-[10px] text-slate-500">{note}</p>}
    </div>
  );
}

function Editor({ brand, kind, locale, start, onDone }: { brand: string; kind: MessageKind; locale: string; start: MessageText; onDone: () => void }) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const body = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(start);
  const used = [...`${text.subject}\n${text.body}`.matchAll(/\{\{ *([a-z_]+) *\}\}/g)].map((m) => m[1]);
  const missing = kind.fields.filter((f) => !used.includes(f));

  const save = useMutation({
    mutationFn: () => client.post("customer", "/v1/message-templates", { brand_id: brand, kind: kind.kind, locale, ...text }),
    onSuccess: () => { toast.success("Saved. Send yourself a test next."); onDone(); void qc.invalidateQueries({ queryKey: ["revenue", tenant, "wording", brand, kind.kind] }); },
    onError: report("The wording could not be saved."),
  });
  const insert = (f: string) => {
    const at = body.current?.selectionStart ?? text.body.length;
    const end = body.current?.selectionEnd ?? at;
    setText({ ...text, body: `${text.body.slice(0, at)}{{${f}}}${text.body.slice(end)}` });
    body.current?.focus();
  };

  return (
    <div className="border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
      <Field label="Subject">
        <input aria-label="Subject" maxLength={150} value={text.subject} onChange={(e) => setText({ ...text, subject: e.target.value })} className={`${inputClass} max-w-2xl`} />
      </Field>
      <Field label="Text" hint="Plain text. An empty line starts a new paragraph.">
        <textarea ref={body} aria-label="Text" rows={9} maxLength={5000} value={text.body} onChange={(e) => setText({ ...text, body: e.target.value })} className={`${inputClass} max-w-2xl`} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <span>Put in:</span>
        {kind.fields.map((f) => <button key={f} type="button" className={lightBtn} onClick={() => insert(f)}>{fieldName(f)}</button>)}
      </div>
      {missing.length > 0 && <p className="text-amber-800">Still to put in: {missing.map((f) => fieldName(f).toLowerCase()).join(", ")}. The customer must be told each of them.</p>}
      <div className="flex gap-2">
        <button className={primaryBtn} disabled={!text.subject.trim() || !text.body.trim() || missing.length > 0 || save.isPending} onClick={() => save.mutate()}>Save for approval</button>
        <button className={lightBtn} onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}
