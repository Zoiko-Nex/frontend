"use client";

/**
 * Alerts to a customer when someone asks to move their number away or change
 * their SIM (backend #196): the text message, the email used when the text
 * fails, and what became of each alert.
 */

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { ENVELOPE, listOf } from "@/lib/admin/envelope";
import type { Connector } from "@/lib/admin/integration";
import { mayDo, type Me } from "@/lib/admin/permissions";
import { when } from "@/lib/admin/tickets";
import { Field, StatusPill, inputClass } from "@/components/admin/primitives";
import { RevenueProvider, nullIfMissing, report, usePeople } from "@/components/admin/revenue/context";
import { Cell, DataTable, Notice, Tabs, card, lightBtn, primaryBtn } from "@/components/admin/revenue/shared";

/** The provider that carries these alerts. */
const PROVIDER = "nexus";
const LAST4 = "{last4}";

interface Alert {
  alert_id: string;
  connector_id: string;
  request_type: "PORT_OUT" | "SIM_CHANGE";
  msisdn_last4: string;
  status: "PENDING" | "SENDING" | "SENT" | "FAILED" | "UNKNOWN" | "WITHHELD";
  detail?: string;
  created_at: string;
  sent_at?: string;
  fallback_status?: string;
  fallback_detail?: string;
}

interface Saved { version: number; updated_by?: string; updated_at: string }
type Values = Record<string, string>;
interface Part { path: string; title: string; missing: string; fields: { name: string; label: string; hint?: string; max: number; lines?: number; names?: boolean }[] }

const SMS: Part = {
  path: "line-alert-settings", title: "Text message", missing: "Not set up, so no customer is alerted by text.",
  fields: [
    { name: "service_grade", label: "Service grade", hint: "The code MVNO-C gave this account for these texts. Do not guess it.", max: 50 },
    { name: "language", label: "Language code", hint: "As MVNO-C writes it.", max: 10 },
    { name: "port_out_message", label: "When someone asks to move the number away", max: 320, lines: 3, names: true },
    { name: "sim_change_message", label: "When someone asks for a new SIM", max: 320, lines: 3, names: true },
  ],
};
const EMAIL: Part = {
  path: "line-alert-email-settings", title: "Email, when the text fails", missing: "Not set up, so nothing follows a text that failed.",
  fields: [
    { name: "port_out_subject", label: "Number moving away: subject", max: 200 },
    { name: "port_out_body", label: "Number moving away: text", max: 2000, lines: 5, names: true },
    { name: "sim_change_subject", label: "New SIM: subject", max: 200 },
    { name: "sim_change_body", label: "New SIM: text", max: 2000, lines: 5, names: true },
  ],
};

const RESULTS: Record<Alert["status"], string> = {
  PENDING: "Waiting to be sent", SENDING: "Being sent", SENT: "The carrier took it", FAILED: "Not sent",
  UNKNOWN: "Not known. It is not sent twice", WITHHELD: "",
};
const EMAIL_RESULTS: Record<string, string> = { SENDING: "Being sent", SENT: "The mail server took it", FAILED: "Not sent", NOT_AVAILABLE: "Not possible" };

export default function LineAlerts({ me }: { me: Me | null | undefined }) {
  return <RevenueProvider><Screen canChange={mayDo(me, "integration:connector:write")} /></RevenueProvider>;
}

function Screen({ canChange }: { canChange: boolean }) {
  const [tab, setTab] = useState<"sent" | "settings">("sent");
  const [chosen, setChosen] = useState("");
  const q = useQuery({
    queryKey: ["line-alerts", "connectors"],
    queryFn: async () => listOf<Connector>(await api.get("integration", "/v1/connectors"), ENVELOPE.connectors).filter((c) => c.provider_name.toLowerCase() === PROVIDER && c.status !== "RETIRED"),
  });
  const list = q.data ?? [];
  const connector = list.find((c) => c.connector_id === chosen) ?? list[0];
  return (
    <div className="self-stretch flex flex-col gap-4 w-full font-sans text-xs text-slate-700">
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={tab} onChange={setTab} tabs={[["sent", "Alerts"], ["settings", "Wording"]]} />
        {list.length > 1 && (
          <label className="flex items-center gap-2 ml-auto">Connection
            <select value={connector?.connector_id} onChange={(e) => setChosen(e.target.value)} className={inputClass}>
              {list.map((c) => <option key={c.connector_id} value={c.connector_id}>{c.connector_name}</option>)}
            </select>
          </label>
        )}
      </div>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <Notice>Your carrier connections could not be read.</Notice>}
      {q.isSuccess && !connector && <Notice>You have no MVNO-C connection, so there are no such alerts.</Notice>}
      {connector && (tab === "sent" ? <Sent key={connector.connector_id} connector={connector.connector_id} /> : (
        <React.Fragment key={connector.connector_id}>
          <Notice tone="slate">Say what was asked and what to do if it was not the customer. Write {LAST4} where the last four digits of the number go. No other placeholder is allowed. The wording must be approved by the brand first.</Notice>
          {[SMS, EMAIL].map((p) => <Settings key={p.path} connector={connector.connector_id} part={p} canChange={canChange} />)}
        </React.Fragment>
      ))}
    </div>
  );
}

function Sent({ connector }: { connector: string }) {
  const q = useQuery({
    queryKey: ["line-alerts", "sent", connector],
    queryFn: async () => listOf<Alert>(await api.get("integration", `/v1/line-alerts?connector_id=${connector}&limit=200`), "data"),
    // A held alert means a Safe Connections case, which may not show in a general list.
    select: (all) => all.filter((a) => a.status !== "WITHHELD"),
    refetchInterval: 30_000,
  });
  return (
    <>
      <DataTable
        heads={["Asked", "Line", "What was asked", "Text message", "Email"]}
        rows={q.data ?? []}
        loading={q.isLoading}
        error={q.error}
        empty="No alert yet."
        render={(a) => (
          <tr key={a.alert_id}>
            <Cell className="whitespace-nowrap">{when(a.created_at)}</Cell>
            <Cell className="whitespace-nowrap">ending {a.msisdn_last4}</Cell>
            <Cell>{a.request_type === "PORT_OUT" ? "Move the number away" : "New SIM"}</Cell>
            <Cell>
              <StatusPill status={a.status} size="xs" />
              <span className="block mt-1">{RESULTS[a.status]}{a.sent_at && `, ${when(a.sent_at)}`}</span>
              {a.detail && <span className="block text-slate-500 break-words">{a.detail}</span>}
            </Cell>
            <Cell>
              {a.fallback_status ? <>{EMAIL_RESULTS[a.fallback_status] ?? a.fallback_status}{a.fallback_detail && <span className="block text-slate-500 break-words">{a.fallback_detail}</span>}</> : a.status === "SENT" ? "Not needed" : "None"}
            </Cell>
          </tr>
        )}
      />
      <p className="text-slate-500">The newest alerts, up to 200. Alerts that may not be shown in a general list are left out.</p>
    </>
  );
}

function Settings({ connector, part, canChange }: { connector: string; part: Part; canChange: boolean }) {
  const qc = useQueryClient();
  const who = usePeople();
  const [draft, setDraft] = useState<Values | null>(null);
  const path = `/v1/connectors/${connector}/${part.path}`;
  const key = ["line-alerts", part.path, connector];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Values & Saved>("integration", path).catch(nullIfMissing) });
  const save = useMutation({
    mutationFn: (v: Values) => api.put("integration", path, { ...v, version: q.data?.version ?? 0 }),
    onSuccess: () => { toast.success("Saved"); setDraft(null); void qc.invalidateQueries({ queryKey: key }); },
    onError: report("That could not be saved."),
  });
  const wrong = (f: Part["fields"][number]) => {
    const v = draft?.[f.name].trim() ?? "";
    return !v || v.length > f.max || (f.names && !v.includes(LAST4)) || /[{}]/.test(v.replaceAll(LAST4, ""));
  };
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-slate-800 text-sm font-bold">{part.title}</h3>
        {canChange && !draft && q.isSuccess && (
          <button className={`${lightBtn} ml-auto`} onClick={() => setDraft(Object.fromEntries(part.fields.map((f) => [f.name, q.data?.[f.name] ?? ""])))}>{q.data ? "Change" : "Set up"}</button>
        )}
      </div>
      {q.isLoading && <p className="text-slate-500">Loading…</p>}
      {q.isError && <p className="text-rose-600">This could not be read.</p>}
      {q.isSuccess && !q.data && !draft && <p>{part.missing}</p>}
      {q.data && !draft && (
        <>
          <dl className="flex flex-col gap-2">
            {part.fields.map((f) => <div key={f.name}><dt className="text-[10px] text-slate-500">{f.label}</dt><dd className="whitespace-pre-wrap break-words">{q.data![f.name]}</dd></div>)}
          </dl>
          <p className="text-slate-500">Last changed {when(q.data.updated_at)}{q.data.updated_by && ` by ${who(q.data.updated_by)}`}.</p>
        </>
      )}
      {draft && (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(draft); }}>
          {part.fields.map((f) => {
            const props = { "aria-label": f.label, value: draft[f.name], maxLength: f.max, className: inputClass, onChange: (e: { target: { value: string } }) => setDraft({ ...draft, [f.name]: e.target.value }) };
            return <Field key={f.name} label={f.label} hint={f.hint ?? (f.names ? `Must contain ${LAST4}. At most ${f.max} characters.` : undefined)}>{f.lines ? <textarea rows={f.lines} {...props} /> : <input {...props} />}</Field>;
          })}
          <div className="flex gap-2">
            <button type="submit" className={primaryBtn} disabled={save.isPending || part.fields.some(wrong)}>{save.isPending ? "Saving…" : "Save"}</button>
            <button type="button" className={lightBtn} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
