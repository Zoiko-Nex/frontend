"use client";

/** What a brand needs before it can sell: who is behind it, its terms, and the setup kept on other screens. */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listOf } from "@/lib/admin/envelope";
import {
  COMPANY_FIELDS, CONTACTS, CONTACT_FIELDS, DOCUMENTS, ROLES, TERMS_FIELDS, lines, missingName,
  type BrandSetupView, type SetupContent, type SetupVersion,
} from "@/lib/admin/brand-setup";
import type { ReportForm } from "@/lib/admin/fraud-report";
import type { BillDetailsVersion } from "@/lib/admin/revenue";
import { DetailList, Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { useBrand } from "@/components/admin/revenue/brands";
import { RevenueProvider, report, usePeople, useRevenue } from "@/components/admin/revenue/context";
import { useSender } from "@/components/admin/revenue/MessageSender";
import { Notice, ReasonDialog, card, day, lightBtn, primaryBtn } from "@/components/admin/revenue/shared";

export default function BrandSetup({ onOpen }: { onOpen: (tab: string) => void }) {
  return <RevenueProvider><Screen onOpen={onOpen} /></RevenueProvider>;
}

function Screen({ onOpen }: { onOpen: (tab: string) => void }) {
  const { brand, name, picker, notice } = useBrand();
  return (
    <div className="self-stretch flex flex-col gap-5 w-full font-sans text-xs text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-slate-800 text-2xl font-extrabold font-['Plus_Jakarta_Sans'] leading-9">Brand Setup</h2>
        {picker}
      </div>
      {notice}
      {brand && <OneBrand key={brand} brand={brand} name={name} onOpen={onOpen} />}
    </div>
  );
}

function OneBrand({ brand, name, onOpen }: { brand: string; name: string; onOpen: (tab: string) => void }) {
  const { client, tenant } = useRevenue();
  const [draft, setDraft] = useState<SetupContent | null>(null);
  const q = useQuery({ queryKey: ["brand-setup", tenant, brand], queryFn: () => client.get<BrandSetupView>("identity", `/v1/brands/${brand}/setup`) });
  const bill = useQuery({
    queryKey: ["revenue", tenant, "bill-details", brand],
    queryFn: async () => listOf<BillDetailsVersion>(await client.get("billing", `/v1/bill-details?brand_id=${brand}`), "data"),
  });
  if (q.isLoading) return <p className="text-slate-500">Loading…</p>;
  if (!q.data) return <Notice>The setup of this brand could not be read. You may not have the right to see it.</Notice>;
  const v = q.data;
  const details = bill.data?.[0];
  if (draft) return <Editor brand={brand} start={draft} onDone={() => setDraft(null)} />;
  const seller = v.in_force?.content.companies.SELLER?.legal_name;
  return (
    <>
      <Ready brand={brand} v={v} details={bill.isError ? null : details} onOpen={onOpen} />
      {seller && details && seller !== details.legal_name && (
        <Notice>The bills say {details.legal_name} sells the service, but the approved seller is {seller}. Correct one of them before the next bill.</Notice>
      )}
      {v.proposed && <Proposal brand={brand} v={v} change={v.proposed} />}
      <section className={card}>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-slate-800 text-sm font-bold mr-auto">Companies, contacts and terms of {name}</h3>
          <button className={lightBtn} disabled={!!v.proposed || bill.isLoading} onClick={() => setDraft(startFrom(v.in_force, details))}>{v.in_force ? "Change" : "Fill in"}</button>
        </div>
        {v.in_force ? (
          <>
            <DetailList rows={Object.entries(lines(v.in_force.content))} />
            {v.missing.length > 0 && <Notice>Still missing: {v.missing.map(missingName).join(", ")}.</Notice>}
            <History s={v.in_force} />
          </>
        ) : <Notice>Nothing is approved yet.</Notice>}
      </section>
      {v.selling && <Selling brand={brand} name={name} selling={v.selling} />}
      <Rule v={v} />
      {v.earlier.length > 0 && (
        <details className={card}>
          <summary className="cursor-pointer font-bold text-slate-800">Earlier versions ({v.earlier.length})</summary>
          {v.earlier.map((s) => (
            <div key={s.setup_id} className="flex flex-col gap-2 border-t border-slate-200 pt-3">
              <div className="flex items-center gap-2"><b>Version {s.version}</b><StatusPill status={s.status} /></div>
              <DetailList rows={Object.entries(lines(s.content))} />
              <History s={s} />
            </div>
          ))}
        </details>
      )}
    </>
  );
}

function History({ s }: { s: SetupVersion }) {
  const who = usePeople();
  return (
    <p className="text-slate-500">
      Version {s.version}, proposed by {who(s.proposed_by)} on {day(s.proposed_at)}: {s.reason}.
      {s.decided_by && ` ${s.status === "REJECTED" ? "Rejected" : "Approved"} by ${who(s.decided_by)} on ${day(s.decided_at)}${s.decision_note ? `: ${s.decision_note}` : ""}.`}
    </p>
  );
}

/** What is typed already on the bills is not asked for again; the proof is. */
function startFrom(now: SetupVersion | null, bill?: BillDetailsVersion): SetupContent {
  if (now) return structuredClone(now.content);
  if (!bill) return { companies: {}, contacts: {}, documents: {} };
  return {
    companies: { SELLER: { legal_name: bill.legal_name, address: bill.address.replace(/\s*\n\s*/g, ", "), registration: "", proof: "" } },
    contacts: { SUPPORT: { phone: bill.support_phone, email: bill.support_email } },
    documents: {},
  };
}

/** The setup kept by each area. undefined: not there yet. null: it could not be read. */
function Ready({ brand, v, details, onOpen }: { brand: string; v: BrandSetupView; details?: BillDetailsVersion | null; onOpen: (tab: string) => void }) {
  const { client, tenant } = useRevenue();
  const sender = useSender(brand);
  const carrier = useQuery({
    queryKey: ["brand-setup", tenant, "connectors"],
    queryFn: async () => (await client.get<{ connectors?: { brand_id: string; status: string; provider_name: string }[] }>("integration", "/v1/connectors")).connectors ?? [],
  });
  const forms = useQuery({ queryKey: ["fraud", "report-forms"], queryFn: async () => (await client.get<{ forms: ReportForm[] | null }>("fraud", "/v1/fraud-report-forms")).forms ?? [] });
  const live = carrier.data?.find((c) => c.brand_id === brand && c.status === "ACTIVE");
  const items: { label: string; done: boolean | null; note: string; tab?: string }[] = [
    { label: "Companies, contacts and terms", done: !!v.in_force && v.missing.length === 0, note: v.in_force ? `${v.missing.length} missing` : "Not approved yet" },
    { label: "Bill details", done: details === null ? null : !!details, note: "No bill can be issued without them", tab: "MonthlyBilling" },
    { label: "Email sender", done: sender.isError ? null : !!sender.data?.verified_at, note: sender.data ? "The address is not confirmed" : "No email goes to customers", tab: "CustomerMessages" },
    { label: "Carrier connection", done: carrier.isError ? null : !!live, note: "No active connection for this brand", tab: "Integration" },
    { label: "Public fraud report page", done: forms.isError ? null : !!forms.data?.some((f) => f.brand_id === brand && f.enabled), note: "The page is closed", tab: "FraudRisk" },
  ];
  if (sender.isLoading || carrier.isLoading || forms.isLoading) return <p className="text-slate-500">Checking what is ready…</p>;
  const left = items.filter((i) => !i.done).length;
  return (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">{left === 0 ? "Everything here is set up" : `${left} of ${items.length} not ready`}</h3>
      <ul className="flex flex-col gap-2">
        {items.map((i) => (
          <li key={i.label} className="flex flex-wrap items-center gap-2">
            <StatusPill status={i.done === null ? "UNKNOWN" : i.done ? "READY" : "NOT READY"} />
            <span className="font-bold text-slate-800">{i.label}</span>
            {!i.done && <span className="text-slate-500">{i.done === null ? "Could not be read" : i.note}</span>}
            {i.tab && !i.done && <button className={lightBtn} onClick={() => onOpen(i.tab!)}>Open</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Editor({ brand, start, onDone }: { brand: string; start: SetupContent; onDone: () => void }) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const [c, setC] = useState(start);
  const [asking, setAsking] = useState(false);
  const save = useMutation({
    mutationFn: (reason: string) => client.post("identity", `/v1/brands/${brand}/setup`, { content: c, reason }),
    onSuccess: async () => { toast.success("Sent for approval"); await qc.invalidateQueries({ queryKey: ["brand-setup", tenant, brand] }); onDone(); },
    onError: (e) => { setAsking(false); report("The change could not be saved.")(e); },
  });
  const group = <G extends keyof SetupContent>(g: G, title: string, names: Record<string, { label: string; hint?: string }>, fields: { key: string; label: string; type?: string }[]) => (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">{title}</h3>
      {Object.entries(names).map(([k, n]) => {
        const entry = (c[g][k] ?? Object.fromEntries(fields.map((f) => [f.key, ""]))) as unknown as Record<string, string>;
        return (
          <fieldset key={k} className="flex flex-col gap-2 border-t border-slate-200 pt-3">
            <legend className="sr-only">{n.label}</legend>
            <p><b className="text-slate-800">{n.label}</b>{n.hint && <span className="text-slate-500"> {n.hint}</span>}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {fields.map((f) => (
                <Field key={f.key} label={f.label}>
                  <input aria-label={`${n.label}: ${f.label}`} type={f.type ?? "text"} maxLength={500} className={inputClass} value={entry[f.key]}
                    onChange={(e) => setC({ ...c, [g]: { ...c[g], [k]: { ...entry, [f.key]: e.target.value } } })} />
                </Field>
              ))}
            </div>
          </fieldset>
        );
      })}
    </section>
  );
  const plain = (names: Record<string, string>) => Object.fromEntries(Object.entries(names).map(([k, label]) => [k, { label }]));
  return (
    <>
      <Notice tone="slate">Write each company from a signed document. Leave out what you do not know yet: it is then listed as missing.</Notice>
      {group("companies", "Companies", ROLES, COMPANY_FIELDS)}
      {group("contacts", "Contacts", plain(CONTACTS), CONTACT_FIELDS)}
      {group("documents", "Terms", plain(DOCUMENTS), TERMS_FIELDS)}
      <div className="flex gap-2">
        <button className={primaryBtn} onClick={() => setAsking(true)}>Send for approval</button>
        <button className={lightBtn} onClick={onDone}>Cancel</button>
      </div>
      {asking && <ReasonDialog title="Send for approval" subtitle="Nothing changes until it is approved." label="Why it changes" confirmLabel="Send" pending={save.isPending} onClose={() => setAsking(false)} onConfirm={(r) => save.mutate(r)} />}
    </>
  );
}

function Proposal({ brand, v, change }: { brand: string; v: BrandSetupView; change: SetupVersion }) {
  const { client, tenant, userId, superAdmin } = useRevenue();
  const who = usePeople();
  const qc = useQueryClient();
  const [asking, setAsking] = useState<"approve" | "reject" | null>(null);
  const decide = useMutation({
    mutationFn: (note: string) => client.post("identity", `/v1/brands/${brand}/setup/${change.setup_id}/${asking}`, { note }),
    onSuccess: () => { toast.success(asking === "approve" ? "Approved and in force" : "Rejected"); setAsking(null); return qc.invalidateQueries({ queryKey: ["brand-setup", tenant, brand] }); },
    onError: (e) => { setAsking(null); report("The decision could not be saved.")(e); },
  });
  const before = v.in_force ? lines(v.in_force.content) : {};
  const after = lines(change.content);
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => before[k] !== after[k]);
  const own = v.rule.second_person_required && !superAdmin && change.proposed_by === userId;
  return (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">A change waits for approval</h3>
      <p>{who(change.proposed_by)}, {day(change.proposed_at)}: {change.reason}</p>
      {changed.length === 0 ? <p>It changes nothing.</p> : (
        <ul className="flex flex-col gap-2">
          {changed.map((k) => (
            <li key={k}><b className="text-slate-800">{k}</b><br />{before[k] && <><span className="text-slate-500">Now: {before[k]}</span><br /></>}New: {after[k] ?? "removed"}</li>
          ))}
        </ul>
      )}
      {own && <Notice tone="slate">You proposed it, so another person must approve it. You can still reject it.</Notice>}
      <div className="flex gap-2">
        {!own && <button className={primaryBtn} onClick={() => setAsking("approve")}>Approve</button>}
        <button className={lightBtn} onClick={() => setAsking("reject")}>Reject</button>
      </div>
      {asking && (
        <ReasonDialog title={asking === "approve" ? "Approve this change" : "Reject this change"} label={asking === "approve" ? "Note" : "Why"} optional={asking === "approve"}
          subtitle={asking === "approve" ? "Check each company against its signed document first." : undefined}
          confirmLabel={asking === "approve" ? "Approve" : "Reject"} destructive={asking === "reject"} pending={decide.isPending} onClose={() => setAsking(null)} onConfirm={(n) => decide.mutate(n)} />
      )}
    </section>
  );
}

function Rule({ v }: { v: BrandSetupView }) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const next = !v.rule.second_person_required;
  const save = useMutation({
    mutationFn: (reason: string) => client.post("identity", "/v1/brand-setup-rule", { second_person_required: next, reason }),
    onSuccess: () => { toast.success("Saved"); setAsking(false); return qc.invalidateQueries({ queryKey: ["brand-setup", tenant] }); },
    onError: (e) => { setAsking(false); report("The rule could not be saved.")(e); },
  });
  return (
    <section className={card}>
      <h3 className="text-slate-800 text-sm font-bold">Who approves</h3>
      <p>{v.rule.second_person_required ? "A second person must approve each change." : "One person may propose and approve a change."} This applies to all your brands.</p>
      <button className={`${lightBtn} w-fit`} onClick={() => setAsking(true)}>{next ? "Ask for a second person" : "Let one person approve"}</button>
      {asking && <ReasonDialog title={next ? "Ask for a second person" : "Let one person approve"} confirmLabel="Save" pending={save.isPending} onClose={() => setAsking(false)} onConfirm={(r) => save.mutate(r)} />}
    </section>
  );
}

function Selling({ brand, name, selling }: { brand: string; name: string; selling: NonNullable<BrandSetupView["selling"]> }) {
  const { client, tenant } = useRevenue();
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const { setup_required: waits, not_ready: notReady } = selling;
  const title = waits ? "Sell without a complete setup" : "Stop selling until the setup is complete";
  const save = useMutation({
    mutationFn: (reason: string) => client.post("identity", `/v1/brands/${brand}/selling`, { setup_required: !waits, reason }),
    onSuccess: () => { toast.success("Saved"); setAsking(false); return qc.invalidateQueries({ queryKey: ["brand-setup", tenant] }); },
    onError: (e) => { setAsking(false); report("The choice could not be saved.")(e); },
  });
  const missing = notReady.map(missingName).join(", ");
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-slate-800 text-sm font-bold">New sales</h3>
        <StatusPill status={waits && notReady.length > 0 ? "STOPPED" : "ACTIVE"} />
      </div>
      <p>{waits ? `${name} sells only while its companies, contacts and terms are complete.` : `${name} sells even when its companies, contacts and terms are not complete.`} This covers new lines, add-ons and upgrades. Lines customers already have keep working, and can still be changed or closed.</p>
      {notReady.length > 0 && <Notice>{waits ? "New orders are refused now." : "If you stop selling, new orders are refused until this is ready."} Not ready: {missing}.</Notice>}
      <button className={`${lightBtn} w-fit`} onClick={() => setAsking(true)}>{title}</button>
      {asking && <ReasonDialog title={title} confirmLabel="Save" pending={save.isPending} onClose={() => setAsking(false)} onConfirm={(r) => save.mutate(r)} />}
    </section>
  );
}
