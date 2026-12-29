"use client";

/** One support ticket: what was said, who has it, and the next step. */

import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiException, api } from "@/lib/admin/client";
import { errMessage, listOf } from "@/lib/admin/envelope";
import { CATEGORIES, CHANNELS, PRIORITIES, STATUSES, customerOf, nextTarget, when, type TicketDetail, type TicketEntry } from "@/lib/admin/tickets";
import { Field, Modal, ModalActions, StatusPill, inputClass } from "@/components/admin/primitives";
import { report } from "@/components/admin/revenue/context";
import { mailReason } from "@/components/admin/revenue/mail-reasons";
import { Notice, ReasonDialog, card, lightBtn, newKey, primaryBtn } from "@/components/admin/revenue/shared";
import { CustomerSearch } from "./CustomerSearch";
import { IdentityCheck, useCustomerRecord, useRecordSteps } from "./IdentityCheck";
import { Choice, Protect, same, useTicketSettings } from "./Tickets";

type Change = { action: string } & Record<string, string>;
type Dialog = { kind: "reason"; title: string; label: string; optional?: boolean; button: string; change: Change } | { kind: "place" | "give" | "link" | "customer" };

const KINDS: Record<string, string> = { NOTE: "Note for staff", CUSTOMER: "The customer said", ANSWER: "I told the customer", REPLY: "Email the customer" };
const MAIL: Record<string, string> = { QUEUED: "on its way", SENDING: "on its way", ACCEPTED: "sent", FAILED: "not sent", NOT_SENT: "not sent", UNKNOWN: "may have been sent" };

export function TicketPage({ id, onBack }: { id: string; onBack: () => void }) {
  const qc = useQueryClient();
  const key = ["tickets", "one", id];
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [checking, setChecking] = useState(false);
  const q = useQuery({ queryKey: key, queryFn: () => api.get<TicketDetail>("customer", `/v1/trouble-tickets/${id}`), gcTime: 0 });
  const saved = (t: TicketDetail) => {
    qc.setQueryData(key, t);
    void qc.invalidateQueries({ queryKey: ["tickets", "list"] });
  };
  const act = useMutation({
    mutationFn: (change: Change) => api.patch<TicketDetail>("customer", `/v1/trouble-tickets/${id}`, change),
    onSuccess: (t) => { saved(t); setDialog(null); },
    onError: (e) => { report("The ticket could not be changed.")(e); void q.refetch(); },
  });
  // Protected words go away when the check ends.
  const { refetch } = q;
  const until = q.data?.checked_until;
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(() => void refetch(), Math.max(1000, new Date(until).getTime() - Date.now() + 1000));
    return () => clearTimeout(timer);
  }, [until, refetch]);

  const t = q.data;
  if (!t) {
    return (
      <section className={card}>
        <button className={`${lightBtn} self-start`} onClick={onBack}>Back</button>
        {q.isError ? <Notice>{errMessage(q.error, "The ticket could not be read.")}</Notice> : <p className="text-slate-500">Loading…</p>}
      </section>
    );
  }
  const target = nextTarget(t);
  const closed = t.status === "CLOSED";
  const go = (status: string) => act.mutate({ action: "SET_STATUS", status });
  const ask = (d: Omit<Extract<Dialog, { kind: "reason" }>, "kind">) => setDialog({ kind: "reason", ...d });
  const button = (label: string, onClick: () => void, className = lightBtn) => <button key={label} className={className} disabled={act.isPending} onClick={onClick}>{label}</button>;

  return (
    <>
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <button className={lightBtn} onClick={onBack}>Back</button>
          <h3 className="text-slate-800 text-base font-bold">{t.ticket_number}: {t.subject}</h3>
          <StatusPill status={STATUSES[t.status].toUpperCase()} />
          {t.escalated_at && <StatusPill status="ESCALATED" />}
        </div>
        <dl className="grid grid-cols-[auto_1fr] sm:grid-cols-[auto_1fr_auto_1fr] gap-x-4 gap-y-1.5">
          <Fact name="Customer">{customerOf(t)}</Fact>
          <Fact name="Who has it">{t.assignee || "Nobody"}</Fact>
          <Fact name="About">{CATEGORIES[t.category] ?? t.category}</Fact>
          <Fact name="Priority">{PRIORITIES[t.priority] ?? t.priority}</Fact>
          <Fact name="Line">{t.line_id ? t.line_label || "Linked" : "None"}</Fact>
          <Fact name="Order">{t.order_id ? t.order_id.slice(0, 8) : "None"}</Fact>
          <Fact name="Queue">{t.queue || "None"}</Fact>
          <Fact name="Opened">{when(t.created_at)} by {t.created_by}</Fact>
          <Fact name="First answer">{t.answered_at ? when(t.answered_at) : "Not yet"}</Fact>
          {target && <Fact name="Target"><span className={target.late ? "text-rose-600 font-bold" : ""}>{target.text}{target.late && ", late"}</span></Fact>}
        </dl>
        {!closed && (
          <div className="flex flex-wrap gap-2">
            {!t.mine && (!t.assignee || t.can_manage) && button("Take it", () => act.mutate({ action: "TAKE" }), primaryBtn)}
            {t.assignee && (t.mine || t.can_manage) && button("Give it back", () => act.mutate({ action: "RELEASE" }))}
            {t.can_manage && button("Give to someone", () => setDialog({ kind: "give" }))}
            {(t.status === "OPEN" || t.status === "IN_PROGRESS") && button("Wait for customer", () => go("WAITING_CUSTOMER"))}
            {t.status === "WAITING_CUSTOMER" && button("Continue", () => go("IN_PROGRESS"))}
            {t.status !== "SOLVED" && button("Solved", () => ask({ title: "Solve the ticket", label: "What solved it", button: "Solved", change: { action: "SET_STATUS", status: "SOLVED" } }))}
            {t.status === "SOLVED" && button("Open again", () => ask({ title: "Open the ticket again", label: "Why", button: "Open again", change: { action: "SET_STATUS", status: "IN_PROGRESS" } }))}
            {t.status === "SOLVED" && button("Close", () => ask({ title: "Close the ticket", label: "Note", optional: true, button: "Close it for good", change: { action: "SET_STATUS", status: "CLOSED" } }))}
            {t.status !== "SOLVED" && button("Escalate", () => ask({ title: "Escalate the ticket", label: "Why", button: "Escalate", change: { action: "ESCALATE" } }))}
            {button("Change details", () => setDialog({ kind: "place" }))}
            {!t.customer_id && button("Link the customer", () => setDialog({ kind: "customer" }))}
            {t.customer_id && t.checked_until && button("Link a line or order", () => setDialog({ kind: "link" }))}
            {t.customer_id && !t.checked_until && !checking && button("Check the customer", () => setChecking(true))}
          </div>
        )}
      </section>
      {checking && t.customer_id && !t.checked_until && <Check customerId={t.customer_id} onDone={() => { setChecking(false); void refetch(); }} />}
      <section className={card}>
        <ul className="flex flex-col gap-4">
          {t.entries.map((e) => (
            <EntryRow key={e.entry_id} e={e} onRemove={t.can_manage && !e.removed_at && !!(e.body || e.hidden) && e.kind !== "REPLY"
              ? () => ask({ title: "Take the words out", label: "Why", button: "Take them out for good", change: { action: "REMOVE_WORDS", entry_id: e.entry_id } }) : undefined} />
          ))}
        </ul>
        {t.entries.some((e) => e.hidden) && !checking && <Notice tone="slate">Some words are protected. {closed ? "Check the customer on their page to read them." : "Check the customer to read them."}</Notice>}
      </section>
      {closed ? <p className="text-xs text-slate-500">This ticket is closed. Open a new one if the customer comes back.</p> : <Composer t={t} onSaved={saved} />}
      {dialog?.kind === "reason" && (
        <ReasonDialog title={dialog.title} label={dialog.label} optional={dialog.optional} confirmLabel={dialog.button} pending={act.isPending} destructive={dialog.change.action === "REMOVE_WORDS"}
          subtitle={dialog.change.action === "REMOVE_WORDS" ? "They cannot be brought back. The ticket keeps who took them out." : "Everyone who sees the ticket reads this. No bill, call or usage details."}
          onClose={() => setDialog(null)} onConfirm={(reason) => act.mutate({ ...dialog.change, reason })} />
      )}
      {dialog?.kind === "place" && <Place t={t} pending={act.isPending} onClose={() => setDialog(null)} onSave={(c) => act.mutate(c)} />}
      {dialog?.kind === "give" && <Give pending={act.isPending} onClose={() => setDialog(null)} onSave={(c) => act.mutate(c)} />}
      {dialog?.kind === "link" && <LinkRecord customerId={t.customer_id!} pending={act.isPending} onClose={() => setDialog(null)} onSave={(c) => act.mutate(c)} />}
      {dialog?.kind === "customer" && (
        <Modal title="Link the customer" subtitle="This cannot be changed afterwards." onClose={() => setDialog(null)} width="w-[640px]">
          <CustomerSearch confirm onOpen={(customer_id) => act.mutate({ action: "LINK", customer_id })} />
        </Modal>
      )}
    </>
  );
}

function Fact({ name, children }: { name: string; children: React.ReactNode }) {
  return <><dt className="text-slate-500">{name}</dt><dd className="text-slate-800 font-semibold break-words min-w-0">{children}</dd></>;
}

function EntryRow({ e, onRemove }: { e: TicketEntry; onRemove?: () => void }) {
  const change = e.kind === "CHANGE" || e.kind === "ESCALATED";
  // Codes in a change, such as OPEN to IN_PROGRESS, in words.
  const text = (e.change ?? "").replace(/\b[A-Z]+(_[A-Z]+)*\b/g, (c) => STATUSES[c as keyof typeof STATUSES] ?? PRIORITIES[c] ?? CATEGORIES[c] ?? c);
  return (
    <li className={change ? "text-slate-500" : "border-l-4 border-slate-200 pl-3"}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={change ? "" : "font-bold text-slate-800"}>{change ? text : KINDS[e.kind]}{e.kind !== "REPLY" && e.channel ? `, ${(CHANNELS[e.channel] ?? e.channel).toLowerCase()}` : ""}</span>
        <span className="text-slate-500">{when(e.created_at)}, {e.created_by}</span>
        {e.protected && <StatusPill status="PROTECTED" size="xs" />}
        {onRemove && <button className={`${lightBtn} ml-auto`} onClick={onRemove}>Take words out</button>}
      </div>
      {e.hidden ? <p className="mt-1 italic text-slate-500">Hidden until the identity check.</p> : e.body && <p className="mt-1 whitespace-pre-wrap break-words">{e.body}</p>}
      {e.removed_at && <p className="text-slate-500">Taken out on {when(e.removed_at)}.</p>}
      {e.message_status && <p className={["FAILED", "NOT_SENT", "UNKNOWN"].includes(e.message_status) ? "text-rose-600" : "text-slate-500"}>Email {MAIL[e.message_status] ?? e.message_status}{e.message_reason && `: ${mailReason(e.message_reason)}`}</p>}
    </li>
  );
}

function Composer({ t, onSaved }: { t: TicketDetail; onSaved: (t: TicketDetail) => void }) {
  const [kind, setKind] = useState("NOTE");
  const [channel, setChannel] = useState("PHONE");
  const [text, setText] = useState({ body: "", key: "" });
  const [secret, setSecret] = useState(false);
  const email = kind === "REPLY";
  const save = useMutation({
    mutationFn: () => api.post<TicketDetail>("customer", `/v1/trouble-tickets/${t.ticket_id}/entries`, { kind, channel, body: text.body, protected: secret && !email }, { idempotencyKey: text.key }),
    onSuccess: (r) => { onSaved(r); setText({ body: "", key: "" }); setSecret(false); toast.success(email ? "The email is on its way" : "Added"); },
    onError: (e) => {
      const code = e instanceof ApiException ? /cannot be sent now: ([A-Z_]+)$/.exec(e.message)?.[1] : undefined;
      if (code) toast.error(`It was not sent: ${mailReason(code)}.`);
      else report("It could not be added.")(e);
    },
  });
  return (
    <section className={card}>
      <div className="flex flex-wrap gap-2">
        <div className="w-48"><Choice label="What to add" value={kind} options={KINDS} onChange={setKind} /></div>
        {(kind === "CUSTOMER" || kind === "ANSWER") && <div className="w-36"><Choice label="How" value={channel} options={CHANNELS} onChange={setChannel} /></div>}
      </div>
      {/* Other words are another entry, so they get another key. */}
      <textarea aria-label="Words" rows={4} maxLength={4000} value={text.body} onChange={(e) => setText({ body: e.target.value, key: newKey() })} className={inputClass} />
      {email
        ? <p className="text-slate-500">{t.customer_id ? "Goes to the customer's confirmed email in your brand's wording. Leave out call and usage details. Their reply goes to your brand's reply address: add it here yourself." : "Link the customer first."}</p>
        : t.customer_id && <Protect value={secret} onChange={setSecret} />}
      <button className={`${primaryBtn} self-start`} disabled={!text.body.trim() || save.isPending || (email && !t.customer_id)} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : email ? "Send email" : "Add"}</button>
    </section>
  );
}

function Check({ customerId, onDone }: { customerId: string; onDone: () => void }) {
  const q = useCustomerRecord(customerId);
  const step = useRecordSteps(customerId, (p) => p.record && onDone());
  if (q.isError) return <Notice>{errMessage(q.error, "The identity check could not be started.")}</Notice>;
  if (!q.data) return <p className="text-xs text-slate-500">Loading…</p>;
  return <div className="text-xs text-slate-700"><IdentityCheck page={q.data} pending={step.isPending} error={step.error} onStep={(s, body) => step.mutate({ step: s, body })} /></div>;
}

type Form = { pending: boolean; onClose: () => void; onSave: (c: Change) => void };

function Place({ t, pending, onClose, onSave }: { t: TicketDetail } & Form) {
  const settings = useTicketSettings(t.brand_id);
  const [f, setF] = useState({ category: t.category, priority: t.priority, queue: t.queue ?? "" });
  const queues = [...new Set([...(settings.data?.queues ?? []), ...(t.queue ? [t.queue] : [])])];
  const change: Change = { action: "PLACE", category: f.category, priority: f.priority };
  if (f.queue !== (t.queue ?? "")) change.queue = f.queue;
  return (
    <Modal title="Change details" onClose={onClose} width="w-[460px]" footer={<ModalActions onCancel={onClose} onConfirm={() => onSave(change)} confirmLabel="Save" pending={pending} />}>
      <Field label="About"><Choice label="About" value={f.category} options={CATEGORIES} onChange={(category) => setF({ ...f, category })} /></Field>
      <Field label="Priority" hint="The time targets are set again for the new priority."><Choice label="Priority" value={f.priority} options={PRIORITIES} onChange={(priority) => setF({ ...f, priority })} /></Field>
      {queues.length > 0 && <Field label="Queue"><Choice label="Queue" value={f.queue} options={same(queues)} empty="None" onChange={(queue) => setF({ ...f, queue })} /></Field>}
    </Modal>
  );
}

function Give({ pending, onClose, onSave }: Form) {
  const [to, setTo] = useState("");
  const users = useQuery({ queryKey: ["tickets", "staff"], queryFn: async () => listOf<{ email: string }>(await api.get("identity", "/v1/users"), "users"), staleTime: 5 * 60_000 });
  return (
    <Modal title="Give the ticket to someone" onClose={onClose} width="w-[420px]" footer={<ModalActions onCancel={onClose} onConfirm={() => onSave({ action: "ASSIGN", assignee: to })} confirmLabel="Give" pending={pending} disabled={!to} />}>
      {users.isError && <Notice>The list of staff could not be read.</Notice>}
      <Field label="Who"><Choice label="Who" value={to} options={same((users.data ?? []).map((u) => u.email))} empty="Choose" onChange={setTo} /></Field>
    </Modal>
  );
}

function LinkRecord({ customerId, pending, onClose, onSave }: { customerId: string } & Form) {
  const q = useCustomerRecord(customerId);
  const [line, setLine] = useState("");
  const [order, setOrder] = useState("");
  const r = q.data?.record;
  return (
    <Modal title="Link a line or order" onClose={onClose} width="w-[460px]" footer={<ModalActions onCancel={onClose} onConfirm={() => onSave({ action: "LINK", line_id: line, order_id: order })} confirmLabel="Link" pending={pending} disabled={!line && !order} />}>
      {q.isLoading && <p>Loading…</p>}
      {(q.isError || (q.isSuccess && !r)) && <Notice>The customer&apos;s lines and orders could not be read. The identity check may have ended.</Notice>}
      {r && (
        <>
          <Field label="Line"><Choice label="Line" value={line} options={Object.fromEntries(r.lines.map((l) => [l.sim_id, l.msisdn || l.masked_iccid]))} empty="No change" onChange={setLine} /></Field>
          <Field label="Order"><Choice label="Order" value={order} options={Object.fromEntries(r.orders.map((o) => [o.id, `${o.order_type.toLowerCase().replace(/_/g, " ")}, ${when(o.created_at)}`]))} empty="No change" onChange={setOrder} /></Field>
        </>
      )}
    </Modal>
  );
}
