"use client";

// Everyday Transatel (EE, UK) actions as plain forms. Each one is a catalogue
// call on the connector, sent through the platform: in testing mode only the
// registered test SIMs can be used. Writes are accepted by Transatel and
// confirmed a moment later (its event, or a look-up), so their result says
// "accepted", not "done".
//
// A new line is two steps (founder, 2026-12-16): activate on the account's
// activation profile (Commercial Zoiko), then apply the customer's bundle
// profile. Both come from the connector's approved code list.

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";

import { errMessage } from "@/lib/admin/envelope";
import { platformApi } from "@/lib/admin/platform/client";
import { integrationApi, integrationKeys, type Connector, type InvokeResult } from "@/lib/admin/integration";
import { Field, Modal, inputStyle } from "../console";
import { ActionResult, toneOf } from "./ActionResult";

/** Line states in plain words: every value of SubscriptionDetailsResponse.status in the subscribers API 1.43. */
const STATUS_WORDS: Record<string, string> = {
  Active: "Active",
  Suspended: "Paused",
  Operator_Barred: "Barred by the network",
  Tariff_Holiday: "On a plan holiday",
  Terminated: "Turned off for good",
  Available: "Not activated yet",
  Loaded: "Not activated yet",
  "Pre-Activated": "Ready, not yet in use",
  TestMode: "In Transatel test mode",
};

/** eSIM profile states in plain words: every value of ESimDetails.status in the SIM management API 1.17. */
const ESIM_WORDS: Record<string, string> = {
  available: "Not given out yet",
  allocated: "Reserved",
  released: "Ready to download to a phone",
  downloaded: "Downloaded to a phone",
  installed: "Installed on a phone",
  enabled: "In use on a phone",
  disabled: "Turned off on the phone",
  deleted: "Removed from the phone",
};

type ActionId = "lookup" | "esim" | "activate" | "bundle" | "change";
const ACTIONS: { id: ActionId; title: string; hint: string }[] = [
  { id: "lookup", title: "Look up a line", hint: "Status, bundle and number." },
  { id: "esim", title: "Check an eSIM", hint: "Is the eSIM ready to download or installed?" },
  { id: "activate", title: "Activate a SIM", hint: "Give a SIM a number on a bundle." },
  { id: "bundle", title: "Change the bundle", hint: "Move an active line to another data bundle." },
  { id: "change", title: "Change a line", hint: "Pause, resume or turn off." },
];

const CHANGES = [
  { id: "suspend", op: "transatel_subscriber_suspend_by_iccid", title: "Pause", note: "The line stops working until it is resumed." },
  { id: "reactivate", op: "transatel_subscriber_reactivate_by_iccid", title: "Resume", note: "A paused line works again." },
  { id: "terminate", op: "transatel_subscriber_terminate_by_iccid", title: "Turn off for good", note: "This cannot be undone. The SIM can never be used again." },
] as const;

function bodyOf(r: InvokeResult): Record<string, unknown> | null {
  if (r.response && typeof r.response === "object") return r.response as Record<string, unknown>;
  if (r.response_text) { try { return JSON.parse(r.response_text); } catch { return null; } }
  return null;
}

/** Readable headline and facts for an answer. Only fields Transatel returned are shown. */
function summarise(action: ActionId, r: InvokeResult): { headline: string; lines: [string, string][] } {
  if (r.provider_code === "INSUFFICIENT_PERMISSION") {
    return { headline: "Transatel has not enabled this for our account yet.", lines: [["What to do", "Ask Transatel to enable this API for our login."]] };
  }
  if (r.outcome === "PENDING") {
    return { headline: "Accepted by Transatel. It is confirmed in a moment.", lines: [["What to do", "Look up the line to see the result."]] };
  }
  if (r.outcome === "OUTCOME_UNKNOWN") {
    return { headline: "We could not confirm what happened.", lines: [["What to do", "Look up the line before trying again, so the same change is not made twice."]] };
  }
  if (r.outcome !== "SUCCESS") {
    return { headline: r.provider_message || r.outcome.replace(/_/g, " ").toLowerCase(), lines: r.action_to_fix ? [["What to do", r.action_to_fix]] : [] };
  }
  const b = bodyOf(r) ?? {};
  const pick = (pairs: [string, unknown][]) => pairs.filter((p): p is [string, string] => typeof p[1] === "string" && p[1] !== "");
  if (action === "esim") {
    return { headline: ESIM_WORDS[String(b.status)] ?? `eSIM ${String(b.status ?? "state unknown")}`,
      lines: pick([["Since", typeof b.statusDate === "string" ? b.statusDate.slice(0, 10) : undefined]]) };
  }
  return { headline: STATUS_WORDS[String(b.status)] ?? `Line ${String(b.status ?? "state unknown")}`,
    lines: pick([
      ["Bundle", b.serviceProfile],
      ["Phone number", typeof b.msisdn === "string" ? `+${b.msisdn}` : undefined],
      ["Activated", typeof b.activationDate === "string" ? b.activationDate.slice(0, 10) : undefined],
    ]) };
}

export function TransatelActions({ tenant, connector, iccid, setIccid }: {
  tenant: string;
  connector: Connector;
  iccid: string;
  setIccid: (v: string) => void;
}) {
  const id = connector.connector_id;
  const [action, setAction] = useState<ActionId>("lookup");
  const [bundle, setBundle] = useState("");
  const [change, setChange] = useState<(typeof CHANGES)[number]["id"]>("suspend");
  const [confirm, setConfirm] = useState(false);
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<{ action: ActionId; r: InvokeResult } | null>(null);

  const codes = useQuery({ queryKey: integrationKeys.part(tenant, id, "provider-codes"), queryFn: () => integrationApi.listProviderCodes(tenant, id) });
  const bundles = codes.data?.plans ?? [];
  const setting = (key: string) => codes.data?.billingCodes.find((e) => e.canonical_value === key)?.provider_value ?? "";
  const activationProfile = setting("transatel.activation_profile");
  const ratePlan = setting("transatel.rate_plan");
  const approved = !!codes.data?.mapping?.is_registered;

  const digits = iccid.replace(/\D/g, "");
  const simOk = /^\d{19,20}$/.test(digits);
  const chosenBundle = bundles.find((b) => b.canonical_value === bundle);

  const call = useMutation({
    mutationFn: async (a: ActionId) => {
      const p = { iccid: digits };
      const key = platformApi.uuid();
      switch (a) {
        case "lookup": return integrationApi.invoke(tenant, id, "transatel_subscriber_get_by_iccid", undefined, key, p);
        case "esim": return integrationApi.invoke(tenant, id, "transatel_esim_get_by_iccid", undefined, key, p);
        case "activate": return integrationApi.invoke(tenant, id, "transatel_sim_activate_by_iccid",
          { serviceProfile: activationProfile, ...(ratePlan ? { ratePlan } : {}), externalReference: key }, key, p);
        case "bundle": return integrationApi.invoke(tenant, id, "transatel_subscriber_modify_by_iccid",
          { serviceProfile: chosenBundle?.provider_value }, key, p);
        case "change": return integrationApi.invoke(tenant, id, CHANGES.find((c) => c.id === change)!.op, {}, key, p);
      }
    },
    onSuccess: (r, a) => { setResult({ action: a, r }); setConfirm(false); setTyped(""); },
  });

  const writes = action === "activate" || action === "bundle" || action === "change";
  const ready = simOk && (action !== "activate" || (!!activationProfile && approved))
    && (action !== "bundle" || (!!chosenBundle && approved));
  const run = () => (writes ? setConfirm(true) : call.mutate(action));
  const shown = result && result.action === action ? result.r : null;
  const summary = shown ? summarise(action, shown) : null;
  const terminating = action === "change" && change === "terminate";

  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 8, marginBottom: 12 }}>
        {ACTIONS.map((a) => (
          <button key={a.id} type="button" onClick={() => { setAction(a.id); setResult(null); }}
            className={`btn btn-sm ${action === a.id ? "btn-primary" : "btn-ghost"}`} style={{ textAlign: "left", whiteSpace: "normal" }}>
            <span className="strong">{a.title}</span><br /><span style={{ opacity: 0.75, fontSize: 11 }}>{a.hint}</span>
          </button>
        ))}
      </div>
      {connector.uat_mode === "PRODUCTION_TEST_SUBSCRIBERS" && connector.status !== "ACTIVE" && (
        <p className="ix-note">Testing mode: only the registered test SIMs can be used.</p>
      )}
      <form onSubmit={(e) => { e.preventDefault(); if (ready && !call.isPending) run(); }}>
        <Field label="SIM number" hint="The 19 or 20 digits printed on the SIM card. Spaces are fine.">
          <input style={inputStyle} value={iccid} onChange={(e) => { setIccid(e.target.value); setResult(null); }} inputMode="numeric" />
        </Field>
        {action === "activate" && (
          <p className="ix-note">
            {activationProfile
              ? <>The SIM is activated on <span className="strong">{activationProfile}</span>. Choose its data bundle afterwards with Change the bundle.</>
              : "The activation profile is not in the approved code list yet."}
          </p>
        )}
        {action === "bundle" && (
          <Field label="Data bundle">
            <select style={inputStyle} value={bundle} onChange={(e) => setBundle(e.target.value)}>
              <option value="">— choose —</option>
              {bundles.map((b) => <option key={b.entry_id} value={b.canonical_value}>{b.canonical_value} ({b.provider_value})</option>)}
            </select>
          </Field>
        )}
        {action === "change" && (
          <Field label="Change">
            <select style={inputStyle} value={change} onChange={(e) => setChange(e.target.value as typeof change)}>
              {CHANGES.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </Field>
        )}
        {writes && !approved && codes.data && <p className="ix-note">The code list is not approved yet, so activation and bundle changes are off.</p>}
        <button type="submit" className="btn btn-primary btn-sm" disabled={!ready || call.isPending}>
          {call.isPending ? "Working…" : ACTIONS.find((a) => a.id === action)!.title}
        </button>
      </form>

      {call.error && <p role="alert" style={{ color: "var(--danger)" }}>{errMessage(call.error, "The request could not be made")}</p>}
      {summary && shown && <ActionResult tone={toneOf(shown)} headline={summary.headline} lines={summary.lines} result={shown} />}

      {confirm && (
        <Modal title={terminating ? "Turn this line off for good?" : `${ACTIONS.find((a) => a.id === action)!.title}?`}
          subtitle={`SIM ending ${digits.slice(-4)}. This is a real change on the EE network.`}
          onClose={() => { setConfirm(false); setTyped(""); }}
          footer={
            <button type="button" className={`btn ${terminating ? "btn-danger" : "btn-primary"}`}
              disabled={call.isPending || (terminating && typed.trim().toUpperCase() !== "TURN OFF")}
              onClick={() => call.mutate(action)}>
              {call.isPending ? "Working…" : "Yes, do it"}
            </button>
          }>
          {action === "activate" && <p>Activate on <span className="strong">{activationProfile}</span>.</p>}
          {action === "bundle" && <p>Move to <span className="strong">{chosenBundle?.canonical_value}</span> ({chosenBundle?.provider_value}).</p>}
          {action === "change" && <p>{CHANGES.find((c) => c.id === change)!.note}</p>}
          {terminating && (
            <Field label='Type "TURN OFF" to confirm'>
              <input style={inputStyle} value={typed} onChange={(e) => setTyped(e.target.value)} />
            </Field>
          )}
        </Modal>
      )}
    </>
  );
}
