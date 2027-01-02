"use client";

/** Support tickets: the list, a new one, and each brand's queues and time targets. */

import React, { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { listOf } from "@/lib/admin/envelope";
import { CATEGORIES, CHANNELS, PRIORITIES, STATUSES, customerOf, nextTarget, when, type Ticket, type TicketDetail, type TicketSettings } from "@/lib/admin/tickets";
import { Field, Modal, ModalActions, StatusPill, inputClass } from "@/components/admin/primitives";
import { useBrand } from "@/components/admin/revenue/brands";
import { RevenueProvider, report } from "@/components/admin/revenue/context";
import { Cell, DataTable, Notice, PAGE, ReasonDialog, Tabs, card, lightBtn, newKey, primaryBtn } from "@/components/admin/revenue/shared";
import { TicketPage } from "./TicketPage";

const VIEWS: Record<string, [label: string, query: string]> = {
  open: ["Not solved", "status=OPEN_ONLY"],
  mine: ["Mine", "status=OPEN_ONLY&assignee=me"],
  nobody: ["Nobody has it", "status=OPEN_ONLY&unassigned=true"],
  escalated: ["Escalated", "status=OPEN_ONLY&escalated=true"],
  solved: ["Solved", "status=SOLVED"],
  closed: ["Closed", "status=CLOSED"],
  all: ["All", ""],
};

export function Choice({ label, value, options, onChange, empty }: { label: string; value: string; options: Record<string, string>; onChange: (v: string) => void; empty?: string }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
      {empty !== undefined && <option value="">{empty}</option>}
      {Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

export const same = (names: string[]) => Object.fromEntries(names.map((n) => [n, n]));

export function useTicketSettings(brand: string) {
  return useQuery({
    queryKey: ["tickets", "settings", brand],
    queryFn: () => api.get<TicketSettings>("customer", `/v1/trouble-ticket-settings?brand_id=${brand}`),
    enabled: !!brand,
  });
}

function useTickets(query: string, enabled = true) {
  return useQuery({
    queryKey: ["tickets", "list", query],
    queryFn: async () => listOf<Ticket>(await api.get("customer", `/v1/trouble-tickets?${query}`), "trouble_tickets"),
    placeholderData: keepPreviousData,
    enabled,
  });
}

function State({ t }: { t: Ticket }) {
  const target = nextTarget(t);
  return (
    <>
      <div className="flex flex-wrap gap-1"><StatusPill status={STATUSES[t.status].toUpperCase()} size="xs" />{t.escalated_at && <StatusPill status="ESCALATED" size="xs" />}</div>
      {target && <p className={`mt-1 ${target.late ? "text-rose-600 font-bold" : "text-slate-500"}`}>{target.text}{target.late && ", late"}</p>}
    </>
  );
}

export default function Tickets() {
  return <RevenueProvider><Screen /></RevenueProvider>;
}

function Screen() {
  const { brand, picker, notice } = useBrand();
  const [tab, setTab] = useState<"tickets" | "settings">("tickets");
  const [open, setOpen] = useState("");
  if (open) return <div className="self-stretch flex flex-col gap-5 w-full font-sans"><TicketPage id={open} onBack={() => setOpen("")} /></div>;
  return (
    <div className="self-stretch flex flex-col gap-5 w-full font-sans text-xs text-slate-700">
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={tab} onChange={setTab} tabs={[["tickets", "Tickets"], ["settings", "Queues and targets"]]} />
        {picker}
      </div>
      {notice}
      {brand && tab === "tickets" && <List key={brand} brand={brand} onOpen={setOpen} />}
      {brand && tab === "settings" && <Settings key={brand} brand={brand} />}
    </div>
  );
}

function List({ brand, onOpen }: { brand: string; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState({ view: "open", queue: "", number: "", page: 0 });
  const [typed, setTyped] = useState("");
  const [adding, setAdding] = useState(false);
  const settings = useTicketSettings(brand);
  // A number is looked for in every status.
  const q = useTickets(`brand_id=${brand}&${filter.number ? `ticket_number=${encodeURIComponent(filter.number)}` : `${VIEWS[filter.view][1]}&queue=${encodeURIComponent(filter.queue)}`}&limit=${PAGE}&offset=${filter.page * PAGE}`);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-40"><Choice label="Show" value={filter.view} options={Object.fromEntries(Object.entries(VIEWS).map(([k, v]) => [k, v[0]]))} onChange={(view) => { setTyped(""); setFilter({ ...filter, view, number: "", page: 0 }); }} /></div>
        {!!settings.data?.queues.length && <div className="w-40"><Choice label="Queue" value={filter.queue} options={same(settings.data.queues)} empty="Every queue" onChange={(queue) => setFilter({ ...filter, queue, page: 0 })} /></div>}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setFilter({ ...filter, number: typed.trim(), page: 0 }); }}>
          <input aria-label="Ticket number" placeholder="T-1001" value={typed} onChange={(e) => setTyped(e.target.value)} className={`${inputClass} w-28`} />
          <button type="submit" className={lightBtn}>Find</button>
        </form>
        <button className={`${lightBtn} ml-auto`} onClick={() => void q.refetch()}>Refresh</button>
        <button className={primaryBtn} onClick={() => setAdding(true)}>New ticket</button>
      </div>
      <DataTable
        heads={["Ticket", "Customer", "About", "Priority", "Who", "Status"]}
        rows={q.data ?? []}
        loading={q.isLoading}
        error={q.error}
        empty="No ticket here."
        page={filter.page}
        onPage={(page) => setFilter({ ...filter, page })}
        render={(t) => (
          <tr key={t.ticket_id}>
            <Cell><button className="text-left cursor-pointer" onClick={() => onOpen(t.ticket_id)}><span className="font-bold text-sky-700">{t.ticket_number}</span><br /><span className="font-semibold text-slate-800">{t.subject}</span></button></Cell>
            <Cell>{customerOf(t)}</Cell>
            <Cell>{CATEGORIES[t.category] ?? t.category}{t.queue && <p className="text-slate-500">{t.queue}</p>}</Cell>
            <Cell>{PRIORITIES[t.priority] ?? t.priority}</Cell>
            <Cell className="break-all">{t.assignee || "Nobody"}</Cell>
            <Cell><State t={t} /></Cell>
          </tr>
        )}
      />
      {adding && <NewTicket brand={brand} onClose={() => setAdding(false)} onDone={onOpen} />}
    </>
  );
}

export const useCustomerTickets = (customerId: string) => useTickets(`customer_id=${customerId}&limit=${PAGE}`);

/** The tickets of one customer. Shown before the identity check: they hide what is protected. */
export function CustomerTickets({ customerId, onOpen }: { customerId: string; onOpen: (id: string) => void }) {
  const [adding, setAdding] = useState(false);
  const q = useCustomerTickets(customerId);
  return (
    <section className={card}>
      <div className="flex items-center gap-2">
        <h4 className="text-slate-800 text-sm font-bold">Support tickets</h4>
        <button className={`${lightBtn} ml-auto`} onClick={() => setAdding(true)}>New ticket</button>
      </div>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <p className="text-rose-600">The tickets could not be read.</p>}
      {q.data?.length === 0 && <p className="text-slate-500">No ticket yet.</p>}
      {!!q.data?.length && (
        <ul className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
          {q.data.map((t) => (
            <li key={t.ticket_id} className="py-2 flex items-start gap-3">
              <button className="min-w-0 flex-1 text-left cursor-pointer" onClick={() => onOpen(t.ticket_id)}>
                <span className="font-semibold text-slate-800">{t.ticket_number}: {t.subject}</span>
                <span className="block text-slate-500">{when(t.created_at)}</span>
              </button>
              <div><State t={t} /></div>
            </li>
          ))}
        </ul>
      )}
      {q.data?.length === PAGE && <p className="text-slate-500">Only the first {PAGE} are shown.</p>}
      {adding && <NewTicket customerId={customerId} onClose={() => setAdding(false)} onDone={onOpen} />}
    </section>
  );
}

function NewTicket({ brand, customerId, onClose, onDone }: { brand?: string; customerId?: string; onClose: () => void; onDone: (id: string) => void }) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const [f, setF] = useState({ subject: "", body: "", channel: "PHONE", category: "", priority: "NORMAL", queue: "", protected: false });
  const settings = useTicketSettings(brand ?? "");
  const set = (change: Partial<typeof f>) => setF({ ...f, ...change });
  const save = useMutation({
    mutationFn: () => api.post<TicketDetail>("customer", "/v1/trouble-tickets", { ...f, brand_id: brand, customer_id: customerId }, { idempotencyKey: key }),
    onSuccess: (t) => {
      toast.success(`${t.ticket_number} opened`);
      void qc.invalidateQueries({ queryKey: ["tickets"] });
      onClose();
      onDone(t.ticket_id);
    },
    onError: report("The ticket could not be opened."),
  });
  return (
    <Modal title="New ticket" subtitle={customerId ? undefined : "If you know the customer, open the ticket from their page. You can also link them afterwards."} onClose={onClose} width="w-[560px]"
      footer={<ModalActions onCancel={onClose} onConfirm={() => save.mutate()} confirmLabel="Open ticket" pending={save.isPending} disabled={!f.subject.trim() || !f.body.trim() || !f.category} />}>
      <Field label="In a few words" hint="Everyone who sees tickets reads this. No bill, call or usage details.">
        <input aria-label="In a few words" maxLength={150} value={f.subject} onChange={(e) => set({ subject: e.target.value })} className={inputClass} />
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="About"><Choice label="About" value={f.category} options={CATEGORIES} empty="Choose" onChange={(category) => set({ category })} /></Field>
        <Field label="How they reached you"><Choice label="How they reached you" value={f.channel} options={CHANNELS} onChange={(channel) => set({ channel })} /></Field>
        <Field label="Priority"><Choice label="Priority" value={f.priority} options={PRIORITIES} onChange={(priority) => set({ priority })} /></Field>
        {!!settings.data?.queues.length && <Field label="Queue"><Choice label="Queue" value={f.queue} options={same(settings.data.queues)} empty="None" onChange={(queue) => set({ queue })} /></Field>}
      </div>
      <Field label="What the customer says">
        <textarea aria-label="What the customer says" rows={4} maxLength={4000} value={f.body} onChange={(e) => set({ body: e.target.value })} className={inputClass} />
      </Field>
      {customerId && <Protect value={f.protected} onChange={(v) => set({ protected: v })} />}
      <p className="text-slate-500">Never write a card number or a password. If someone needs their line separated because of abuse, do not open a ticket: use Safe Connections.</p>
    </Modal>
  );
}

export function Protect({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-2">
      <input type="checkbox" aria-label="Protected" checked={value} onChange={(e) => onChange(e.target.checked)} className="mt-0.5" />
      <span>This has bill, call, usage or account details. Show it only after the identity check.</span>
    </label>
  );
}

function Settings({ brand }: { brand: string }) {
  const q = useTicketSettings(brand);
  if (q.isLoading) return <p className="text-slate-500">Loading…</p>;
  if (q.isError || !q.data) return <Notice>The queues and targets could not be read.</Notice>;
  return <SettingsForm key={q.data.version} brand={brand} saved={q.data} />;
}

function SettingsForm({ brand, saved }: { brand: string; saved: TicketSettings }) {
  const qc = useQueryClient();
  const hours = (n: number | undefined) => (n ? String(n / 60) : "");
  const [queues, setQueues] = useState(saved.queues.join("\n"));
  const [rows, setRows] = useState(() => Object.fromEntries(Object.keys(PRIORITIES).map((p) => [p, { answer: hours(saved.targets[p]?.answer_minutes), solve: hours(saved.targets[p]?.solve_minutes) }])));
  const [asking, setAsking] = useState(false);
  const minutes = (v: string) => Math.round(Number(v) * 60);
  const bad = Object.values(rows).some((r) => [r.answer, r.solve].some((v) => v && !(minutes(v) > 0)));
  const save = useMutation({
    mutationFn: (reason: string) => api.post("customer", "/v1/trouble-ticket-settings", {
      brand_id: brand, reason, version: saved.version, queues: queues.split("\n").map((l) => l.trim()).filter(Boolean),
      targets: Object.fromEntries(Object.entries(rows).filter(([, r]) => r.answer || r.solve).map(([p, r]) => [p, { answer_minutes: minutes(r.answer), solve_minutes: minutes(r.solve) }])),
    }),
    onSuccess: () => { toast.success("Saved"); setAsking(false); void qc.invalidateQueries({ queryKey: ["tickets", "settings"] }); },
    onError: report("It could not be saved."),
  });
  return (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">Queues</h3>
      <Field label="One on each line" hint="Such as Bills or Network. Leave empty for one list.">
        <textarea aria-label="Queues" rows={4} value={queues} onChange={(e) => setQueues(e.target.value)} className={`${inputClass} max-w-md`} />
      </Field>
      <h3 className="text-slate-800 text-sm font-bold">Time targets, in hours</h3>
      <p className="text-slate-500">You decide these; ZoikoNex sets none. Nights and weekends count. The time to solve stands still while a ticket waits for the customer. New targets hold for new tickets.</p>
      <div className="grid grid-cols-[auto_1fr_1fr] gap-2 items-center max-w-md">
        <span /><span className="font-bold">First answer</span><span className="font-bold">Solved</span>
        {Object.entries(PRIORITIES).map(([p, name]) => (
          <React.Fragment key={p}>
            <span>{name}</span>
            {(["answer", "solve"] as const).map((k) => (
              <input key={k} aria-label={`${name} ${k}`} inputMode="decimal" placeholder="No target" value={rows[p][k]} onChange={(e) => setRows({ ...rows, [p]: { ...rows[p], [k]: e.target.value } })} className={inputClass} />
            ))}
          </React.Fragment>
        ))}
      </div>
      {bad && <p role="alert" className="text-rose-600">Write hours as a number, such as 4 or 0.5.</p>}
      <div className="flex items-center gap-3">
        <button className={primaryBtn} disabled={bad} onClick={() => setAsking(true)}>Save</button>
        {saved.updated_by && <span className="text-slate-500">Last set by {saved.updated_by}: {saved.reason}</span>}
      </div>
      {asking && <ReasonDialog title="Save the queues and targets" confirmLabel="Save" pending={save.isPending} onClose={() => setAsking(false)} onConfirm={(r) => save.mutate(r)} />}
    </section>
  );
}
