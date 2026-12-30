"use client";

/** The on-call rota: people, shifts, and the switch. */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { CHANNEL_NAMES, LEVELS, SEVERITIES, localInput, repeated, type Channel, type OnCall, type OnCallSettings, type Person, type Shift } from "@/lib/admin/oncall";
import { when } from "@/lib/admin/tickets";
import { Field, Modal, ModalActions, StatusPill, inputClass } from "@/components/admin/primitives";
import { report, usePeople } from "@/components/admin/revenue/context";
import { Notice, ReasonDialog, card, lightBtn, primaryBtn } from "@/components/admin/revenue/shared";
import { Choice } from "./Tickets";

const KEY = ["oncall"];

/** One change to the rota: says so, reads the rota again, and then closes. */
function useChange<V>(run: (v: V) => Promise<unknown>, failed: string, done: string, after?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: async () => { toast.success(done); await qc.invalidateQueries({ queryKey: KEY }); after?.(); },
    onError: report(failed),
  });
}

export function OnCallRota({ tenantName }: { tenantName: string }) {
  const q = useQuery({ queryKey: KEY, queryFn: () => api.get<OnCall>("integration", "/v1/oncall"), refetchInterval: 30_000 });
  if (q.isLoading) return <p className="text-slate-500">Loading…</p>;
  if (!q.data) return <Notice>The on-call rota could not be read. You may not have the right to see it.</Notice>;
  const v = q.data;
  return (
    <>
      <Now v={v} now={q.dataUpdatedAt} />
      <People v={v} />
      <Shifts v={v} now={q.dataUpdatedAt} />
      <Switch key={v.settings?.version ?? 0} v={v} tenantName={tenantName} />
    </>
  );
}

const nameOf = (v: OnCall, id: string) => v.contacts.find((c) => c.contact_id === id)?.name ?? "Somebody removed";

function Now({ v, now }: { v: OnCall; now: number }) {
  const on = v.shifts.filter((s) => new Date(s.starts_at).getTime() <= now && new Date(s.ends_at).getTime() > now);
  const off = (["SMS", "EMAIL"] as Channel[]).filter((c) => !v.channels.includes(c));
  return (
    <>
      {!v.settings?.enabled && <Notice>On-call alerts are off. Nobody is told when an incident opens. Add people and shifts, then switch them on below.</Notice>}
      {!v.running && <Notice>The part that sends alerts is not running{v.last_run_at ? `. It last ran ${when(v.last_run_at)}` : ""}. Tell the server team.</Notice>}
      {off.length > 0 && <Notice>{off.map((c) => CHANNEL_NAMES[c]).join(" and ")} alerts cannot be sent yet: they are not set up.</Notice>}
      <section className={card}>
        <h3 className="text-slate-800 text-sm font-bold">On call now</h3>
        {on.length === 0 ? <p className="text-rose-600">Nobody.</p> : (
          <ul className="flex flex-col gap-1">
            {on.map((s) => <li key={s.shift_id}>Level {s.level}: <span className="font-bold">{nameOf(v, s.contact_id)}</span>, until {when(s.ends_at)}</li>)}
          </ul>
        )}
        {v.gaps.length > 0 && (
          <div className="text-rose-600">
            <p className="font-bold">In the next 7 days nobody is at level 1:</p>
            <ul>{v.gaps.map((g) => <li key={g.from}>{when(g.from)} to {when(g.to)}</li>)}</ul>
          </div>
        )}
      </section>
    </>
  );
}

function People({ v }: { v: OnCall }) {
  const [editing, setEditing] = useState<Person | "new" | null>(null);
  const [confirming, setConfirming] = useState<{ person: Person; channel: Channel } | null>(null);
  const remove = useChange((id: string) => api.del("integration", `/v1/oncall/contacts/${id}`), "The person could not be removed.", "Removed");
  const reach = (p: Person, channel: Channel) => {
    const [value, confirmed] = channel === "SMS" ? [p.phone, p.phone_confirmed_at] : [p.email, p.email_confirmed_at];
    if (!value) return <span className="text-slate-400">No {channel === "SMS" ? "phone" : "email"}</span>;
    return (
      <span className="flex flex-wrap items-center gap-2 break-all">{value}
        {confirmed ? <StatusPill status="CONFIRMED" size="xs" /> : <button className={lightBtn} disabled={!v.channels.includes(channel)} onClick={() => setConfirming({ person: p, channel })}>Confirm</button>}
      </span>
    );
  };
  return (
    <section className={card}>
      <div className="flex items-center gap-2">
        <h3 className="text-slate-800 text-sm font-bold">People</h3>
        <button className={`${lightBtn} ml-auto`} onClick={() => setEditing("new")}>Add a person</button>
      </div>
      {v.contacts.length === 0 ? <p className="text-slate-500">Nobody yet.</p> : (
        <ul className="divide-y divide-slate-100">
          {v.contacts.map((p) => (
            <li key={p.contact_id} className="py-2 flex flex-wrap items-center gap-x-6 gap-y-2">
              <span className="font-bold w-40">{p.name}</span>
              {reach(p, "SMS")}
              {reach(p, "EMAIL")}
              <span className="ml-auto flex gap-2">
                <button className={lightBtn} onClick={() => setEditing(p)}>Change</button>
                <button className={lightBtn} disabled={remove.isPending} onClick={() => remove.mutate(p.contact_id)}>Remove</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-slate-500">Alerts go only to a confirmed phone or email. Give each person both: when the carrier is down, only email arrives.</p>
      {editing && <PersonForm person={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {confirming && <ConfirmCode {...confirming} onClose={() => setConfirming(null)} />}
    </section>
  );
}

function PersonForm({ person, onClose }: { person: Person | null; onClose: () => void }) {
  const [f, setF] = useState({ name: person?.name ?? "", phone: person?.phone ?? "", email: person?.email ?? "" });
  const save = useChange(
    () => person ? api.put("integration", `/v1/oncall/contacts/${person.contact_id}`, { ...f, version: person.version }) : api.post("integration", "/v1/oncall/contacts", f),
    "The person could not be saved.", "Saved", onClose);
  return (
    <Modal title={person ? "Change a person" : "Add a person"} onClose={onClose}
      footer={<ModalActions onCancel={onClose} onConfirm={() => save.mutate(undefined)} confirmLabel="Save" pending={save.isPending} disabled={!f.name.trim() || !(f.phone.trim() || f.email.trim())} />}>
      <Field label="Name"><input aria-label="Name" maxLength={100} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputClass} /></Field>
      <Field label="Mobile phone" hint="A line of this brand, such as +15005550123. Texts go through your own carrier and reach no other number."><input aria-label="Mobile phone" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className={inputClass} /></Field>
      <Field label="Email"><input aria-label="Email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={inputClass} /></Field>
      {person && <p className="text-slate-500">A new phone or email must be confirmed again.</p>}
    </Modal>
  );
}

function ConfirmCode({ person, channel, onClose }: { person: Person; channel: Channel; onClose: () => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const path = `/v1/oncall/contacts/${person.contact_id}`;
  const send = useChange(() => api.post("integration", `${path}/code`, { channel }), "The code could not be sent.", "Code sent", () => setSent(true));
  const confirm = useChange(() => api.post("integration", `${path}/confirm`, { channel, code: code.trim() }), "The code was not accepted.", "Confirmed", onClose);
  return (
    <Modal title={`Confirm ${person.name}'s ${channel === "SMS" ? "phone" : "email"}`} subtitle={channel === "SMS" ? person.phone : person.email} onClose={onClose}
      footer={sent
        ? <ModalActions onCancel={onClose} onConfirm={() => confirm.mutate(undefined)} confirmLabel="Confirm" pending={confirm.isPending} disabled={!/^\d{6}$/.test(code.trim())} />
        : <ModalActions onCancel={onClose} onConfirm={() => send.mutate(undefined)} confirmLabel="Send a code" pending={send.isPending} />}>
      {sent
        ? <Field label="Code" hint={`${person.name} reads it out to you. It works for 10 minutes.`}><input aria-label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} className={inputClass} /></Field>
        : <p>We send a code there. It proves that alerts reach {person.name}.</p>}
    </Modal>
  );
}

function Shifts({ v, now }: { v: OnCall; now: number }) {
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState<Shift | null>(null);
  const end = useChange((id: string) => api.del("integration", `/v1/oncall/shifts/${id}`), "The shift could not be changed.", "Done", () => setEnding(null));
  const ready = v.contacts.filter((c) => c.phone_confirmed_at || c.email_confirmed_at);
  const started = ending && new Date(ending.starts_at).getTime() <= now;
  return (
    <section className={card}>
      <div className="flex items-center gap-2">
        <h3 className="text-slate-800 text-sm font-bold">Shifts, next 4 weeks</h3>
        <button className={`${lightBtn} ml-auto`} disabled={ready.length === 0} onClick={() => setAdding(true)}>Add a shift</button>
      </div>
      {ready.length === 0 && <p className="text-slate-500">Add a person and confirm their phone or email first.</p>}
      {v.shifts.length > 0 && (
        <ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
          {v.shifts.map((s) => (
            <li key={s.shift_id} className="py-2 flex flex-wrap items-center gap-3">
              <span className="w-16">Level {s.level}</span><span className="font-bold w-40">{nameOf(v, s.contact_id)}</span>
              <span>{when(s.starts_at)} to {when(s.ends_at)}</span>
              <button className={`${lightBtn} ml-auto`} onClick={() => setEnding(s)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-slate-500">Level 1 is told first. If they do not take the incident in time, level 2 is told, then level 3, then everybody.</p>
      {adding && <ShiftForm people={ready} onClose={() => setAdding(false)} />}
      {ending && (
        <Modal title={started ? "End this shift now?" : "Remove this shift?"} subtitle={`Level ${ending.level}, ${nameOf(v, ending.contact_id)}`} onClose={() => setEnding(null)}
          footer={<ModalActions onCancel={() => setEnding(null)} onConfirm={() => end.mutate(ending.shift_id)} confirmLabel={started ? "End it now" : "Remove"} pending={end.isPending} destructive />}>
          <p>{when(ending.starts_at)} to {when(ending.ends_at)}. Put somebody else in its place, or this time has nobody.</p>
        </Modal>
      )}
    </section>
  );
}

function ShiftForm({ people, onClose }: { people: Person[]; onClose: () => void }) {
  const [f, setF] = useState(() => {
    const from = new Date(), to = new Date();
    from.setSeconds(0, 0);
    to.setDate(to.getDate() + 7);
    return { level: "1", contact: people.length === 1 ? people[0].contact_id : "", from: localInput(from), to: localInput(to), every: "1", times: "0" };
  });
  const set = (change: Partial<typeof f>) => setF({ ...f, ...change });
  const every = Number(f.every), times = Number(f.times);
  const bad = !f.from || !f.to ? "Choose both times."
    : new Date(f.to) <= new Date(f.from) ? "The shift must end after it starts."
    : !Number.isInteger(times) || times < 0 || times > 52 ? "Repeat from 0 to 52 times."
    : !Number.isInteger(every) || every < 1 || every > 12 ? "Repeat every 1 to 12 weeks." : "";
  const add = useChange(
    () => api.post("integration", "/v1/oncall/shifts", { shifts: repeated(f.from, f.to, every, times).map((s) => ({ ...s, level: Number(f.level), contact_id: f.contact })) }),
    "The shift could not be added.", "Added", onClose);
  return (
    <Modal title="Add a shift" subtitle={`Times are in your own time zone, ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`} onClose={onClose}
      footer={<ModalActions onCancel={onClose} onConfirm={() => add.mutate(undefined)} confirmLabel="Add" pending={add.isPending} disabled={!!bad || !f.contact} />}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Who"><Choice label="Who" value={f.contact} empty="Choose" options={Object.fromEntries(people.map((p) => [p.contact_id, p.name]))} onChange={(contact) => set({ contact })} /></Field>
        <Field label="Level"><Choice label="Level" value={f.level} options={LEVELS} onChange={(level) => set({ level })} /></Field>
        <Field label="From"><input aria-label="From" type="datetime-local" value={f.from} onChange={(e) => set({ from: e.target.value })} className={inputClass} /></Field>
        <Field label="To"><input aria-label="To" type="datetime-local" value={f.to} onChange={(e) => set({ to: e.target.value })} className={inputClass} /></Field>
        <Field label="Repeat every, in weeks"><input aria-label="Repeat every" inputMode="numeric" value={f.every} onChange={(e) => set({ every: e.target.value })} className={inputClass} /></Field>
        <Field label="How many more times"><input aria-label="How many more times" inputMode="numeric" value={f.times} onChange={(e) => set({ times: e.target.value })} className={inputClass} /></Field>
      </div>
      <p className="text-slate-500">Two people who swap each week: give each a week, repeated every 2 weeks.</p>
      {bad && <p role="alert" className="text-rose-600">{bad}</p>}
    </Modal>
  );
}

function Switch({ v, tenantName }: { v: OnCall; tenantName: string }) {
  const saved = v.settings;
  const person = usePeople();
  const [f, setF] = useState({
    team_name: saved?.team_name ?? tenantName.slice(0, 60),
    page_severities: saved?.page_severities ?? ["P1"],
    ack: saved ? String(saved.ack_minutes) : "",
    recovery_contact_id: saved?.recovery_contact_id ?? "",
  });
  const [asking, setAsking] = useState<{ enabled: boolean } | null>(null);
  const ack = Number(f.ack);
  const bad = !Number.isInteger(ack) || ack < 2 || ack > 60;
  const save = useChange(
    (reason: string) => api.put("integration", "/v1/oncall/settings", {
      team_name: f.team_name, page_severities: f.page_severities, ack_minutes: ack, recovery_contact_id: f.recovery_contact_id || undefined,
      enabled: asking?.enabled ?? false, reason, version: saved?.version ?? 0,
    } satisfies OnCallSettings),
    "It could not be saved.", "Saved", () => setAsking(null));
  const toggle = (s: string) => setF({ ...f, page_severities: f.page_severities.includes(s) ? f.page_severities.filter((x) => x !== s) : [...f.page_severities, s] });
  return (
    <section className={card}>
      <div className="flex items-center gap-2">
        <h3 className="text-slate-800 text-sm font-bold">Alerts</h3>
        <StatusPill status={saved?.enabled ? "ON" : "OFF"} size="xs" />
      </div>
      <div className="grid sm:grid-cols-2 gap-4 max-w-2xl">
        <Field label="Name in the alert" hint="So the person woken knows which business it is.">
          <input aria-label="Name in the alert" maxLength={60} value={f.team_name} onChange={(e) => setF({ ...f, team_name: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Minutes to take it" hint="After this the next person is told. From 2 to 60.">
          <input aria-label="Minutes to take it" inputMode="numeric" value={f.ack} onChange={(e) => setF({ ...f, ack: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Who decides on a rollback or on stopping sales" hint="Named in every alert email.">
          <Choice label="Who decides" value={f.recovery_contact_id} empty="Choose" options={Object.fromEntries(v.contacts.map((p) => [p.contact_id, p.name]))} onChange={(recovery_contact_id) => setF({ ...f, recovery_contact_id })} />
        </Field>
        <Field label="Tell people about">
          <div className="flex flex-col gap-1">
            {Object.entries(SEVERITIES).map(([s, name]) => (
              <label key={s} className="flex items-center gap-2"><input type="checkbox" checked={f.page_severities.includes(s)} disabled={s === "P1"} onChange={() => toggle(s)} />{name}{s === "P1" && " (always)"}</label>
            ))}
          </div>
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {saved?.enabled
          ? <><button className={primaryBtn} disabled={bad || !f.team_name.trim()} onClick={() => setAsking({ enabled: true })}>Save</button><button className={lightBtn} disabled={bad} onClick={() => setAsking({ enabled: false })}>Switch off</button></>
          : <button className={primaryBtn} disabled={bad || !f.team_name.trim() || !f.recovery_contact_id} onClick={() => setAsking({ enabled: true })}>Switch on</button>}
        {saved?.updated_by && <span className="text-slate-500">Last set by {person(saved.updated_by)}: {saved.reason}</span>}
      </div>
      {asking && <ReasonDialog title={asking.enabled ? (saved?.enabled ? "Save the alert settings" : "Switch on-call alerts on") : "Switch on-call alerts off"} subtitle={asking.enabled ? undefined : "Nobody will be told when an incident opens."} confirmLabel={asking.enabled ? (saved?.enabled ? "Save" : "Switch on") : "Switch off"} destructive={!asking.enabled} pending={save.isPending} onClose={() => setAsking(null)} onConfirm={(r) => save.mutate(r)} />}
    </section>
  );
}
