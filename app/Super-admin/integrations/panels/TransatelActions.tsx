"use client";

// Everyday Transatel (EE, UK) actions as plain forms. Starts with the one
// read every other action begins with: look a SIM up. Activation, bundle
// changes and line changes are added as they are tested on the test SIMs;
// until then they are in the technical view.

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";

import { errMessage } from "@/lib/admin/envelope";
import { platformApi } from "@/lib/admin/platform/client";
import { integrationApi, type Connector, type InvokeResult } from "@/lib/admin/integration";
import { Field, inputStyle } from "../console";

/** Transatel's line statuses in plain words (public spec, subscribers API 1.43). */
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

function bodyOf(r: InvokeResult): Record<string, unknown> | null {
  if (r.response && typeof r.response === "object") return r.response as Record<string, unknown>;
  if (r.response_text) { try { return JSON.parse(r.response_text); } catch { return null; } }
  return null;
}

export function TransatelActions({ tenant, connector, iccid, setIccid }: {
  tenant: string;
  connector: Connector;
  iccid: string;
  setIccid: (v: string) => void;
}) {
  const digits = iccid.replace(/\D/g, "");
  const ok = /^\d{19,20}$/.test(digits);
  const [result, setResult] = useState<InvokeResult | null>(null);
  const lookUp = useMutation({
    mutationFn: () => integrationApi.invoke(tenant, connector.connector_id, "transatel_subscriber_get_by_iccid", undefined,
      platformApi.uuid(), { iccid: digits }),
    onSuccess: setResult,
  });
  const line = result ? bodyOf(result) : null;
  const done = !!result && result.outcome === "SUCCESS" && !!line;

  return (
    <>
      <p className="ix-note">Look up a SIM on the Transatel network. More actions (activate, change the bundle, pause) are added here as they pass on the test SIMs; until then they are in the technical view.</p>
      {connector.uat_mode === "PRODUCTION_TEST_SUBSCRIBERS" && connector.status !== "ACTIVE" && (
        <p className="ix-note">Testing mode: only the registered test SIMs can be used.</p>
      )}
      <form onSubmit={(e) => { e.preventDefault(); if (ok && !lookUp.isPending) lookUp.mutate(); }}>
        <Field label="SIM number" hint="The 19 or 20 digits printed on the SIM card. Spaces are fine.">
          <input style={inputStyle} value={iccid} onChange={(e) => { setIccid(e.target.value); setResult(null); }} inputMode="numeric" />
        </Field>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!ok || lookUp.isPending}>{lookUp.isPending ? "Looking up…" : "Look up"}</button>
      </form>
      {lookUp.error && <p role="alert" style={{ color: "var(--danger)" }}>{errMessage(lookUp.error, "The look-up could not be made")}</p>}
      {result && !done && (
        <p role="alert" style={{ color: "var(--danger)" }}>
          Transatel did not answer with the line. {result.provider_message || result.action_to_fix || `Result: ${result.outcome}`}
        </p>
      )}
      {done && line && (
        <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "4px 16px", marginTop: 12, fontSize: 13 }}>
          <dt>Status</dt><dd className="strong">{STATUS_WORDS[String(line.status)] ?? String(line.status ?? "Unknown")}</dd>
          <dt>Product (service profile)</dt><dd>{String(line.serviceProfile ?? "None")}</dd>
          <dt>Phone number</dt><dd>{line.msisdn ? `+${String(line.msisdn)}` : "None yet"}</dd>
          {line.activationDate ? (<><dt>Activated</dt><dd>{String(line.activationDate).slice(0, 10)}</dd></>) : null}
        </dl>
      )}
    </>
  );
}
