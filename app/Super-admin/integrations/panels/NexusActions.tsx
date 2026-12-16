"use client";

// Everyday Nexus (MVNOC / T-Mobile) actions as plain forms: no operation names,
// no JSON. Each action builds the provider request from a few fields and shows
// the answer in words. The raw call tool is in the technical view.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ApiException } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { platformApi } from "@/lib/admin/platform/client";
import { integrationApi, integrationKeys, type Connector, type InvokeResult, type MappingEntry, type NewMappingEntry, type ProviderCodes } from "@/lib/admin/integration";
import { Disclosure, Field, Modal, inputStyle } from "../console";

type Action = "check" | "activate" | "lookup" | "manage" | "plan";
type LineChange = "suspend" | "restore" | "wifi" | "deactivate" | "reactivate";

const ACTIONS: { id: Action; title: string; blurb: string }[] = [
  { id: "check", title: "Check a SIM", blurb: "Is this SIM ours and ready to activate?" },
  { id: "activate", title: "Activate a SIM", blurb: "Give a SIM a phone number on a plan." },
  { id: "lookup", title: "Look up a line", blurb: "Status, plan and number of an active line." },
  { id: "manage", title: "Change a line", blurb: "Pause, resume, turn off or turn back on." },
  { id: "plan", title: "Create a plan", blurb: "Define a plan customers can be put on." },
];

const LINE_CHANGES: { id: LineChange; title: string; done: string; effect: string; operation: string }[] = [
  { id: "suspend", title: "Pause", done: "The line is paused.", effect: "Calls, texts and data stop until you resume it.", operation: "nexus_subscriber_suspend" },
  { id: "restore", title: "Resume", done: "The line is working again.", effect: "A paused line starts working again.", operation: "nexus_subscriber_restore" },
  { id: "wifi", title: "Wi-Fi calling on", done: "Wi-Fi calling is on.", effect: "Adds Wi-Fi calling to the line. Emergency services are sent to the address below.", operation: "nexus_subscriber_feature_add" },
  { id: "deactivate", title: "Turn off", done: "The line is turned off.", effect: "The line is closed with the carrier. The number could be lost if it is not turned back on.", operation: "nexus_subscriber_deactivate" },
  { id: "reactivate", title: "Turn back on", done: "The line is turned back on.", effect: "A line that was turned off starts again on the plan below.", operation: "nexus_subscriber_reactivate" },
];

const digits = (s: string) => s.replace(/\D/g, "");
const todayIso = () => new Date().toISOString().slice(0, 10) + "T00:00:00Z";
// Plan codes: Nexus allows up to 10 letters and digits; ours stay within 8.
const planCodeFrom = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);

function str(v: unknown): string | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  return typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : undefined;
}

function resultOf(r: InvokeResult): Record<string, unknown> {
  const body = r.response as { result?: unknown } | undefined;
  const res = body && typeof body === "object" ? body.result : undefined;
  return res && typeof res === "object" && !Array.isArray(res) ? (res as Record<string, unknown>) : {};
}

const yesNo = (v: unknown) => (v === true ? "Yes" : v === false ? "No" : undefined);
const words = (v: unknown) => str(v)?.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** Nexus answers success even when it left Wi-Fi calling off for want of an emergency address. */
const wifiSkipped = (r: InvokeResult): [string, string | undefined] =>
  ["Wi-Fi calling", /WFC is not provisioned/i.test(r.provider_message ?? "") ? "Off, because no emergency address was given. You can turn it on under Change a line." : undefined];

/** Readable lines for the answer, per action. Only fields Nexus actually returned are shown. */
function summarise(action: Action, r: InvokeResult, change: LineChange): { headline: string; lines: [string, string][] } {
  const ok = r.outcome === "SUCCESS";
  const res = resultOf(r);
  const pick = (pairs: [string, string | undefined][]) => pairs.filter((p): p is [string, string] => !!p[1]);
  if (r.outcome_class === "AUTH_FAILURE") {
    return {
      headline: "Nexus does not allow this login to do that.",
      lines: [["What to do", "Ask Nexus to allow this action for your login. If you were given a different login, change it under Connect."]],
    };
  }
  if (r.outcome === "PENDING") {
    return { headline: "The carrier accepted it and is still working on it.", lines: [["What to do", "Look up the line in a few minutes to see the result."]] };
  }
  if (r.outcome === "OUTCOME_UNKNOWN") {
    return { headline: "We could not confirm what happened.", lines: [["What to do", "Look up the line before trying again, so the same change is not made twice."]] };
  }
  if (!ok) {
    return { headline: r.provider_message || r.outcome.replace(/_/g, " ").toLowerCase(), lines: pick([["What to do", r.action_to_fix]]) };
  }
  switch (action) {
    case "check":
      return {
        headline: res.activationEligible === true ? "This SIM is ours and ready to activate." : "This SIM is ours, but it cannot be activated right now.",
        lines: pick([
          ["SIM status", words(res.iccidStatus)],
          ["Ready to activate", yesNo(res.activationEligible)],
          ["SIM type", [words(res.simType), res.embeddedSim === true ? "eSIM" : res.embeddedSim === false ? "physical SIM" : undefined].filter(Boolean).join(", ") || undefined],
          ["Wi-Fi calling", yesNo(res.wfcEligible)],
          ["SIM ends in", str(res.iccid)?.slice(-4)],
        ]),
      };
    case "activate": {
      const number = str(res.msisdn) ?? str(res.mdn);
      return {
        headline: number ? `Activated. The new number is ${number}.` : "Activation accepted. The number arrives when T-Mobile finishes, usually within minutes.",
        lines: pick([["Number", number], ["Plan", str(res.planId) ?? str(res.planCode)], wifiSkipped(r)]),
      };
    }
    case "lookup":
      return {
        headline: "Line found.",
        lines: pick([
          ["Number", str(res.msisdn)],
          ["Status", words(res.nexusSubscriberStatus) ?? words(res.status) ?? words(res.subscriberStatus)],
          ["Status at T-Mobile", words(res.carrierSubscriberStatus)],
          ["Plan", [str(res.planId) ?? str(res.planCode), str(res.planName)].filter(Boolean).join(", ") || undefined],
          ["Billing code", str(res.billingCode)],
          ["Ends on", str(res.expirationDate)?.slice(0, 10)],
          ["SIM ends in", str(res.iccid)?.slice(-4)],
        ]),
      };
    case "manage":
      return { headline: LINE_CHANGES.find((c) => c.id === change)!.done, lines: pick([wifiSkipped(r)]) };
    case "plan":
      return { headline: "Plan created. You can now activate SIMs on it.", lines: [] };
  }
}

/** One code per line, then its name: "ZM0001 Test plan". Commas, tabs and dashes after the code are fine. */
function parseCodes(text: string): { code: string; name: string }[] {
  return text.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const [, code = "", name = ""] = /^([^\s,|]+)[\s,|:-]*(.*)$/.exec(l) ?? [];
    return { code, name: name.trim() };
  });
}

/** A code picked from the connection's list, or typed when the list is empty or does not have it. */
function CodeField({ label, hint, value, onChange, options }: {
  label: string; hint: string; value: string; onChange: (v: string) => void; options: MappingEntry[];
}) {
  const [other, setOther] = useState(false);
  const listed = options.some((o) => o.provider_value === value);
  const typing = options.length === 0 || other || (value !== "" && !listed);
  return (
    <Field label={label} hint={hint}>
      {options.length > 0 && (
        <select style={inputStyle} aria-label={label} value={typing ? "__other" : value}
          onChange={(e) => { const v = e.target.value; setOther(v === "__other"); onChange(v === "__other" ? "" : v); }}>
          <option value="">Choose...</option>
          {options.map((o) => (
            <option key={o.entry_id} value={o.provider_value}>{o.canonical_value === o.provider_value ? o.provider_value : `${o.provider_value} - ${o.canonical_value}`}</option>
          ))}
          <option value="__other">Another code</option>
        </select>
      )}
      {typing && <input style={{ ...inputStyle, marginTop: options.length ? 6 : 0 }} aria-label={`${label}, typed`} value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

function CodeListModal({ codes, saving, onSave, onClose }: {
  codes: ProviderCodes; saving: boolean; onSave: (entries: NewMappingEntry[]) => void; onClose: () => void;
}) {
  const [plans, setPlans] = useState("");
  const [billing, setBilling] = useState("");
  const planRows = parseCodes(plans);
  const billingRows = parseCodes(billing);
  const havePlan = new Set(codes.plans.map((p) => p.provider_value));
  const haveBilling = new Set(codes.billingCodes.map((b) => b.provider_value));
  const unnamed = planRows.find((p) => !p.name);
  const badPlan = planRows.find((p) => !/^[A-Za-z0-9]{1,10}$/.test(p.code));
  const badBilling = billingRows.find((b) => b.code.length > 13);
  const entries: NewMappingEntry[] = [
    ...planRows.filter((p) => !havePlan.has(p.code.toUpperCase())).map((p) => ({ entry_kind: "PLAN" as const, canonical_value: p.name, provider_value: p.code.toUpperCase() })),
    ...billingRows.filter((b) => !haveBilling.has(b.code)).map((b) => ({ entry_kind: "BILLING_CODE" as const, canonical_value: b.name || b.code, provider_value: b.code })),
  ];
  const problem = badPlan ? `"${badPlan.code}" is not a plan code.` : unnamed ? `Add a name after ${unnamed.code}.` : badBilling ? `"${badBilling.code}" is too long for a billing code.` : null;
  return (
    <Modal title="Plan and billing codes" subtitle="Saved for this connection only." onClose={onClose}
      footer={<button type="button" className="btn btn-primary" disabled={saving || !!problem || entries.length === 0} onClick={() => onSave(entries)}>
        {saving ? "Saving..." : entries.length ? `Add ${entries.length}` : "Add"}</button>}>
      <p style={{ fontSize: 13 }}>Saved now: {codes.plans.length} plans, {codes.billingCodes.length} billing codes. Codes already saved are skipped.</p>
      <Field label="Plans" hint="One per line: the code, then the name.">
        <textarea style={inputStyle} rows={7} value={plans} onChange={(e) => setPlans(e.target.value)} placeholder="CODE1 Plan name" />
      </Field>
      <Field label="Billing codes" hint="One per line. A name after the code is optional.">
        <textarea style={inputStyle} rows={4} value={billing} onChange={(e) => setBilling(e.target.value)} />
      </Field>
      {problem && <p role="alert" style={{ fontSize: 12, color: "var(--danger)" }}>{problem}</p>}
    </Modal>
  );
}

export function NexusActions({ tenant, connector, iccid, setIccid }: {
  tenant: string;
  connector: Connector;
  /** Held by the page, so a SIM typed once is filled in everywhere. The server keeps only its last digits. */
  iccid: string;
  setIccid: (v: string) => void;
}) {
  const qc = useQueryClient();
  const [action, setAction] = useState<Action>("check");
  const [change, setChange] = useState<LineChange>("suspend");
  const [number, setNumber] = useState("");
  const [planCode, setPlanCode] = useState("");
  const [typedBillingCode, setBillingCode] = useState<string | null>(null);
  const [zip, setZip] = useState("");
  const [address, setAddress] = useState({ street1: "", street2: "", city: "", state: "", zip: "" });
  // Phone or SIM number to look up; null until typed, so the SIM used above is suggested.
  const [lookup, setLookup] = useState<string | null>(null);
  const [plan, setPlan] = useState({ name: "", code: "", codeTouched: false, dataGb: "1", voicemail: true, wifiCalling: true, roaming: false, renewDays: "30", autoRenew: false });
  const [confirm, setConfirm] = useState(false);
  const [answer, setAnswer] = useState<{ action: Action; result: InvokeResult } | null>(null);
  // One key per logical call: pressing again after a lost answer replays it instead of sending a second write.
  const [callKey, setCallKey] = useState(() => platformApi.uuid());

  const codesKey = integrationKeys.part(tenant, connector.connector_id, "provider-codes");
  const codes = useQuery({ queryKey: codesKey, queryFn: () => integrationApi.listProviderCodes(tenant, connector.connector_id) });
  const [editCodes, setEditCodes] = useState(false);
  const saveCodes = useMutation({
    mutationFn: (entries: NewMappingEntry[]) => integrationApi.addProviderCodes(tenant, connector.connector_id, codes.data?.mappingId, entries),
    onSuccess: (_r, entries) => { toast.success(`${entries.length} codes added`); setEditCodes(false); },
    onError: (e) => toast.error(errMessage(e, "The codes could not be saved")),
    onSettled: () => qc.invalidateQueries({ queryKey: codesKey }),
  });
  // Approving the code list lets orders use it. When the same person added the
  // codes, the server asks for a reason (super-admin only) and stores it.
  const [approveReason, setApproveReason] = useState<string | null>(null);
  const approve = useMutation({
    mutationFn: () => integrationApi.registerMapping(tenant, codes.data!.mappingId!, approveReason?.trim() || undefined),
    onSuccess: () => { toast.success("Codes approved. Orders can use them now."); setApproveReason(null); },
    onError: (e) => {
      if (e instanceof ApiException && e.code === "SELF_REGISTRATION" && approveReason === null) {
        setApproveReason("Checked against the codes MVNOC sent us");
        return;
      }
      toast.error(errMessage(e, "The codes could not be approved"));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: codesKey }),
  });

  const testing = connector.status !== "ACTIVE";
  const iccidOk = /^\d{19,20}$/.test(digits(iccid));
  const zipOk = /^\d{5}$/.test(digits(zip));
  const numberOk = /^\d{10,11}$/.test(digits(number));
  // Any saved billing code works with any plan, so the lowest one is the default.
  const billingCode = typedBillingCode ?? (codes.data?.billingCodes ?? []).map((b) => b.provider_value).sort()[0] ?? "";
  const billingCodeOk = /^\S{1,13}$/.test(billingCode.trim());
  const planCodeOk = /^[A-Za-z0-9]{1,10}$/.test(planCode.trim());
  const addressEmpty = Object.values(address).every((v) => v.trim() === "");
  const addressOk = address.street1.trim() !== "" && address.city.trim() !== "" && /^[A-Za-z]{2}$/.test(address.state.trim()) && /^\d{5}$/.test(address.zip.trim());
  const e911Address = { street1: address.street1.trim(), ...(address.street2.trim() && { street2: address.street2.trim() }), city: address.city.trim(), state: address.state.trim().toUpperCase(), zip: address.zip.trim() };
  const withAddress = addressEmpty ? {} : { e911Address };
  const asksAddress = action === "activate" || (action === "manage" && (change === "reactivate" || change === "wifi"));
  const addressReady = addressOk || (addressEmpty && !(action === "manage" && change === "wifi"));
  const lookupDigits = digits(lookup ?? iccid);
  const lookupIsNumber = /^\d{10,11}$/.test(lookupDigits);
  const lookupOk = lookupIsNumber || /^\d{19,20}$/.test(lookupDigits);
  const effectivePlanCode = (plan.codeTouched ? plan.code : planCodeFrom(plan.name)).trim();
  const planOk = plan.name.trim() !== "" && /^[A-Za-z0-9]{1,8}$/.test(effectivePlanCode) && Number(plan.dataGb) > 0 && Number(plan.renewDays) >= 1;

  const registerNumber = useMutation({
    mutationFn: (msisdn: string) => integrationApi.addTestSubscriber(tenant, connector.connector_id,
      { identifier_type: "MSISDN", identifier: msisdn, label: `Number of test SIM ${digits(iccid).slice(-4)}` }),
    onSuccess: () => qc.invalidateQueries({ queryKey: integrationKeys.part(tenant, connector.connector_id, "test-subscribers") }),
    onError: (e) => toast.error(errMessage(e, "The new number could not be added to the test list, so changes to this line will be refused")),
  });

  const call = useMutation({
    mutationFn: (req: { action: Action; operation: string; payload: unknown; pathParams?: Record<string, string> }) =>
      integrationApi.invoke(tenant, connector.connector_id, req.operation, req.payload, callKey, req.pathParams).then((result) => ({ action: req.action, result })),
    onSuccess: (a) => {
      setAnswer(a);
      setCallKey(platformApi.uuid());
      qc.invalidateQueries({ queryKey: integrationKeys.part(tenant, connector.connector_id, "invocations") });
      if (a.result.outcome !== "SUCCESS") return;
      if (a.action === "plan") setPlanCode(effectivePlanCode);
      if (a.action === "activate" || a.action === "lookup") {
        // What the carrier just told us is filled in for the next action.
        const res = resultOf(a.result);
        const msisdn = digits(str(res.msisdn) ?? str(res.mdn) ?? "");
        if (msisdn) { setNumber(msisdn); setLookup(msisdn); }
        if (str(res.iccid)) setIccid(str(res.iccid)!);
        if (str(res.planId)) setPlanCode(str(res.planId)!);
        if (str(res.billingCode)) setBillingCode(str(res.billingCode)!);
        // While testing, every number in a request must be registered, so the
        // number a test SIM was just given is registered too.
        if (a.action === "activate" && testing && msisdn) registerNumber.mutate(msisdn);
      }
    },
    onError: (e) => toast.error(errMessage(e, "The request did not reach the carrier")),
  });

  const run = (a: Action) => {
    setAnswer(null);
    switch (a) {
      case "check":
        return call.mutate({ action: a, operation: "nexus_device_sim", payload: { iccid: digits(iccid) } });
      case "activate":
        // Nexus refuses a billing code it does not already know (result code 107).
        return call.mutate({ action: a, operation: "nexus_subscriber_sim", payload: { iccid: digits(iccid), planId: planCode.trim().toUpperCase(), billingCode: billingCode.trim(), zip: digits(zip), ...withAddress } });
      case "lookup":
        return call.mutate({ action: a, operation: "nexus_subscriber_information", payload: lookupIsNumber ? { msisdn: lookupDigits } : { iccid: lookupDigits } });
      case "manage": {
        const line = { iccid: digits(iccid), msisdn: digits(number) };
        return call.mutate({
          action: a, operation: LINE_CHANGES.find((c) => c.id === change)!.operation,
          payload: change === "reactivate" ? { ...line, planId: planCode.trim().toUpperCase(), billingCode: billingCode.trim(), zip: digits(zip), ...withAddress }
            : change === "wifi" ? { ...line, socs: [{ soc: "WFC" }], e911Address } : line,
        });
      }
      case "plan": {
        const socs: { productId: string; limit?: number }[] = [{ productId: "NC_DO_B", limit: Math.round(Number(plan.dataGb) * 1024) }];
        if (plan.voicemail) socs.push({ productId: "VM" });
        if (plan.wifiCalling) socs.push({ productId: "WFC" });
        if (!plan.roaming) socs.push({ productId: "NOROAM" });
        return call.mutate({
          action: a, operation: "nexus_plan_create", pathParams: { plan_code: effectivePlanCode.toUpperCase() },
          payload: {
            planName: plan.name.trim(), description: `${plan.name.trim()} (${plan.dataGb} GB)`, startDate: todayIso(),
            planType: "MAIN", autoRenew: plan.autoRenew, expirationType: "FIXED", expirationDay: Number(plan.renewDays), carrier: "TMOBILE", socs,
          },
        });
      }
    }
  };

  const shown = answer && answer.action === action ? summarise(answer.action, answer.result, change) : null;
  const success = answer?.result.outcome === "SUCCESS";
  const unsettled = answer?.result.outcome === "PENDING" || answer?.result.outcome === "OUTCOME_UNKNOWN";

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8, marginBottom: 12 }}>
        {ACTIONS.map((a) => (
          <button key={a.id} type="button" onClick={() => { setAction(a.id); setAnswer(null); }}
            className={`btn ${action === a.id ? "btn-primary" : "btn-ghost"}`}
            style={{ display: "block", textAlign: "left", padding: 10, height: "auto", whiteSpace: "normal" }}>
            <div className="strong">{a.title}</div>
            <div style={{ fontSize: 12, opacity: 0.8 }}>{a.blurb}</div>
          </button>
        ))}
      </div>

      {testing && <p className="ix-note" style={{ marginTop: 0 }}>Testing mode: only the registered test SIMs can be used.</p>}

      <form onSubmit={(e) => { e.preventDefault(); if (action === "activate" || action === "manage") setConfirm(true); else run(action); }}>
        {action === "manage" && (
          <>
            <div className="ix-row" role="radiogroup" aria-label="What to do with the line">
              {LINE_CHANGES.map((c) => (
                <button key={c.id} type="button" role="radio" aria-checked={change === c.id} className={`btn btn-sm ${change === c.id ? "btn-primary" : "btn-ghost"}`}
                  onClick={() => { setChange(c.id); setAnswer(null); }}>{c.title}</button>
              ))}
            </div>
            <p className="ix-note" style={{ marginBottom: 12 }}>{LINE_CHANGES.find((c) => c.id === change)!.effect}</p>
            <Field label="Phone number" hint="Filled in after you activate or look up a line.">
              <input style={inputStyle} inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} />
            </Field>
          </>
        )}
        {(action === "check" || action === "activate" || action === "manage") && (
          <Field label="SIM number" hint="The 19 or 20 digits printed on the SIM card. Spaces are fine.">
            <input style={inputStyle} inputMode="numeric" value={iccid} onChange={(e) => setIccid(e.target.value)} placeholder="8901 2403 ..." />
          </Field>
        )}
        {(action === "activate" || (action === "manage" && change === "reactivate")) && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0 12px" }}>
            <CodeField label="Plan" hint="A plan set up in Nexus." value={planCode} onChange={(v) => setPlanCode(v.toUpperCase())} options={codes.data?.plans ?? []} />
            <CodeField label="Billing code" hint="The code Nexus set up for your account." value={billingCode} onChange={setBillingCode} options={codes.data?.billingCodes ?? []} />
            <Field label="ZIP code" hint="The phone number is picked from this area.">
              <input style={inputStyle} inputMode="numeric" value={zip} onChange={(e) => setZip(e.target.value)} />
            </Field>
            <div style={{ gridColumn: "1 / -1", fontSize: 12, marginBottom: 12 }}>
              {codes.error ? <span role="alert" style={{ color: "var(--danger)" }}>{errMessage(codes.error, "The saved codes could not be loaded. You can still type them.")}</span>
                : <>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!codes.data} onClick={() => setEditCodes(true)}>Add plans or billing codes</button>
                  {codes.data?.mapping && (codes.data.mapping.is_registered
                    ? <span style={{ marginLeft: 8 }}>Approved for orders{codes.data.mapping.registration_override_reason ? " (approved alone by a super admin)" : ""}.</span>
                    : <span style={{ marginLeft: 8, display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                        Not approved yet, so orders cannot use these codes.
                        {approveReason !== null && (
                          <input aria-label="Reason for approving alone" style={{ ...inputStyle, width: 280, margin: 0 }} value={approveReason} onChange={(e) => setApproveReason(e.target.value)} />
                        )}
                        <button type="button" className="btn btn-primary btn-sm" disabled={approve.isPending || (approveReason !== null && approveReason.trim().length < 10)} onClick={() => approve.mutate()}>
                          {approve.isPending ? "Approving..." : approveReason !== null ? "Approve alone" : "Approve codes"}
                        </button>
                        {approveReason !== null && <span className="ix-note" style={{ margin: 0 }}>You added these codes, so give a reason. It is saved with the approval.</span>}
                      </span>)}
                </>}
            </div>
          </div>
        )}
        {asksAddress && (
          <fieldset style={{ border: 0, padding: 0, margin: "0 0 4px" }}>
            <legend style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Emergency (911) address{action === "manage" && change === "wifi" ? "" : ", optional"}</legend>
            <p className="ix-note" style={{ marginTop: 0 }}>The real US address where the phone is used. Wi-Fi calling stays off without it.</p>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "0 12px" }}>
              <Field label="Street"><input style={inputStyle} maxLength={100} value={address.street1} onChange={(e) => setAddress({ ...address, street1: e.target.value })} /></Field>
              <Field label="Suite or unit"><input style={inputStyle} maxLength={100} value={address.street2} onChange={(e) => setAddress({ ...address, street2: e.target.value })} /></Field>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: "0 12px" }}>
              <Field label="City"><input style={inputStyle} maxLength={35} value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} /></Field>
              <Field label="State" hint="Two letters."><input style={inputStyle} maxLength={2} value={address.state} onChange={(e) => setAddress({ ...address, state: e.target.value.toUpperCase() })} /></Field>
              <Field label="Address ZIP"><input style={inputStyle} inputMode="numeric" maxLength={5} value={address.zip} onChange={(e) => setAddress({ ...address, zip: e.target.value })} /></Field>
            </div>
            {!addressReady && !addressEmpty && <p role="alert" style={{ fontSize: 12, color: "var(--danger)" }}>Fill in street, city, state and ZIP{action === "manage" && change === "wifi" ? "." : ", or leave the whole address empty."}</p>}
          </fieldset>
        )}
        {action === "lookup" && (
          <Field label="Phone number, or SIM number" hint="Either one finds the line.">
            <input style={inputStyle} inputMode="numeric" value={lookup ?? iccid} onChange={(e) => setLookup(e.target.value)} />
          </Field>
        )}
        {action === "plan" && (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "0 12px" }}>
              <Field label="Plan name"><input style={inputStyle} value={plan.name} onChange={(e) => setPlan({ ...plan, name: e.target.value })} placeholder="ZM USA Test 1GB" /></Field>
              <Field label="Plan code" hint="Suggested from the name. Up to 8 letters or digits.">
                <input style={inputStyle} value={plan.codeTouched ? plan.code : planCodeFrom(plan.name)} onChange={(e) => setPlan({ ...plan, code: e.target.value.toUpperCase(), codeTouched: true })} />
              </Field>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 12px" }}>
              <Field label="Data (GB)"><input style={inputStyle} type="number" min="0" step="any" value={plan.dataGb} onChange={(e) => setPlan({ ...plan, dataGb: e.target.value })} /></Field>
              <Field label="Lasts (days)"><input style={inputStyle} type="number" min="1" value={plan.renewDays} onChange={(e) => setPlan({ ...plan, renewDays: e.target.value })} /></Field>
            </div>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13, marginBottom: 12 }}>
              {([["voicemail", "Voicemail"], ["wifiCalling", "Wi-Fi calling"], ["roaming", "Roaming"], ["autoRenew", "Renews automatically"]] as const).map(([k, label]) => (
                <label key={k} style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input type="checkbox" checked={plan[k]} onChange={(e) => setPlan({ ...plan, [k]: e.target.checked })} /> {label}
                </label>
              ))}
            </div>
          </>
        )}
        <button type="submit" className="btn btn-primary btn-sm" disabled={call.isPending || (asksAddress && !addressReady) ||
          (action === "check" && !iccidOk) || (action === "activate" && !(iccidOk && planCodeOk && billingCodeOk && zipOk)) ||
          (action === "manage" && !(iccidOk && numberOk && (change !== "reactivate" || (planCodeOk && billingCodeOk && zipOk)))) || (action === "lookup" && !lookupOk) || (action === "plan" && !planOk)}>
          {call.isPending ? "Working…" : action === "manage" ? LINE_CHANGES.find((c) => c.id === change)!.title : ACTIONS.find((a) => a.id === action)!.title}
        </button>
      </form>

      {shown && (
        <div role="status" style={{ marginTop: 12, padding: 12, borderRadius: 8, border: `1px solid ${success ? "var(--ok, #16a34a)" : unsettled ? "var(--warning, #b45309)" : "var(--danger, #dc2626)"}` }}>
          <div className="strong" style={{ marginBottom: shown.lines.length ? 8 : 0 }}>{success ? "Done: " : unsettled ? "" : "Not done: "}{shown.headline}</div>
          {shown.lines.map(([k, v]) => (
            <div key={k} style={{ display: "flex", gap: 8, fontSize: 13 }}><span style={{ minWidth: 140, opacity: 0.7 }}>{k}</span><span>{v}</span></div>
          ))}
          <Disclosure label="Details for support">
            <div style={{ fontSize: 12 }} className="mono">
              {answer!.result.provider_code && <div>Carrier code: {answer!.result.provider_code} {answer!.result.provider_message}</div>}
              <div>Reference: {answer!.result.provider_transaction_id ?? "none"}</div>
            </div>
          </Disclosure>
        </div>
      )}

      {editCodes && codes.data && (
        <CodeListModal codes={codes.data} saving={saveCodes.isPending} onSave={(e) => saveCodes.mutate(e)} onClose={() => setEditCodes(false)} />
      )}
      {confirm && action === "activate" && (
        <Modal title="Activate this SIM?" subtitle="This is a real T-Mobile activation." onClose={() => setConfirm(false)}
          footer={<button type="button" className="btn btn-primary" onClick={() => { setConfirm(false); run("activate"); }}>Activate</button>}>
          <p style={{ fontSize: 13 }}>SIM ending {digits(iccid).slice(-4)} gets a phone number from ZIP {digits(zip)} on plan {planCode.trim().toUpperCase()}. The line starts using the plan right away.</p>
        </Modal>
      )}
      {confirm && action === "manage" && (
        <Modal title={`${LINE_CHANGES.find((c) => c.id === change)!.title} this line?`} subtitle="This changes a real T-Mobile line." onClose={() => setConfirm(false)}
          footer={<button type="button" className={`btn ${change === "deactivate" ? "btn-danger" : "btn-primary"}`} onClick={() => { setConfirm(false); run("manage"); }}>{LINE_CHANGES.find((c) => c.id === change)!.title}</button>}>
          <p style={{ fontSize: 13 }}>Number ending {digits(number).slice(-4)}, SIM ending {digits(iccid).slice(-4)}. {LINE_CHANGES.find((c) => c.id === change)!.effect}</p>
        </Modal>
      )}
    </div>
  );
}
