"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

import { errMessage } from "@/lib/admin/envelope";
import { integrationApi } from "@/lib/admin/integration";
import { platformApi } from "@/lib/admin/platform/client";
import { Disclosure, Field, Modal, PanelError, inputStyle, useVocabulary } from "./console";
import { PROVIDER_PRESETS, findPreset, type ProviderPreset } from "./providerPresets";

const EMPTY = {
  connector_name: "", provider_name: "", connector_type: "", auth_type: "", base_url: "", api_version: "",
  timeout_ms: "", uat_mode: "", tenancy_mode: "", contracting_entity: "", credential_scope: "", funds_flow_mode: "",
  merchant_or_payee_role: "", regulated_role: "", data_processing_role: "", revenue_presentation: "", arrangement_version: "",
};

const ONLY_PRESET: ProviderPreset | undefined = PROVIDER_PRESETS.length === 1 ? PROVIDER_PRESETS[0] : undefined;

/** The fields shown as a select, keyed to the vocabulary list their options come from. */
const SELECTS = {
  connector_type: "connector_types", auth_type: "auth_types", uat_mode: "uat_modes", tenancy_mode: "tenancy_modes",
  credential_scope: "credential_scopes", merchant_or_payee_role: "merchant_or_payee_roles",
  data_processing_role: "data_processing_roles", revenue_presentation: "revenue_presentations",
} as const;

/**
 * Registers a connector in the selected tenant. Every option comes from the
 * backend's vocabulary — the wizard this replaces offered tenancy modes the
 * API refused. A known provider can be picked from PROVIDER_PRESETS, which
 * fills its transport settings only; the commercial topology is never
 * pre-filled: it is a legal declaration, and production activation is refused
 * until it is complete.
 */
export function RegisterConnectorModal({ tenant, tenantName, onClose, onCreated }: {
  tenant: string;
  tenantName: string;
  onClose: () => void;
  onCreated: (connectorId: string) => void;
}) {
  const vocab = useVocabulary();
  // With exactly one known provider, its template is preselected: the operator
  // sees every value it fills and can switch to "Other provider".
  const [f, setF] = useState(() => ONLY_PRESET
    ? { ...EMPTY, ...ONLY_PRESET.fields, connector_name: `${ONLY_PRESET.namePrefix} — ${tenantName}` }
    : EMPTY);
  const [presetId, setPresetId] = useState(ONLY_PRESET?.id ?? "");
  const [registrationKey] = useState(() => platformApi.uuid());
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const register = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(f)) if (v.trim()) body[k] = k === "timeout_ms" ? Number(v) : v.trim();
      return integrationApi.registerConnector(tenant, registrationKey, body);
    },
    onSuccess: (r) => { toast.success("Connector registered (DRAFT)"); onCreated(r.connector_id); },
    onError: (e) => toast.error(errMessage(e, "Registration refused")),
  });

  // A template fills only fields that are empty or still hold what the previous
  // template put there, so a value the operator typed is never overwritten;
  // going back to "Other provider" removes what the template filled.
  const [keptOwn, setKeptOwn] = useState<string[]>([]);
  const applyPreset = (id: string) => {
    const previous = findPreset(presetId);
    const next = findPreset(id);
    const out = { ...f };
    const kept: string[] = [];
    const keys = new Set([...Object.keys(previous?.fields ?? {}), ...Object.keys(next?.fields ?? {})]) as Set<keyof ProviderPreset["fields"]>;
    for (const k of keys) {
      const filledByPrevious = !!previous && f[k] === previous.fields[k];
      const free = !f[k].trim() || filledByPrevious;
      if (next) {
        if (free) out[k] = next.fields[k];
        else if (f[k] !== next.fields[k]) kept.push(k);
      } else if (filledByPrevious) {
        out[k] = "";
      }
    }
    const previousName = previous ? `${previous.namePrefix} — ${tenantName}` : "";
    if (!f.connector_name.trim() || f.connector_name === previousName) {
      out.connector_name = next ? `${next.namePrefix} — ${tenantName}` : "";
    }
    setPresetId(id);
    setF(out);
    setKeptOwn(kept);
  };
  const preset = findPreset(presetId);

  // A select whose value is not among its options shows "— select —", so a
  // template value the backend does not list would be sent unseen: refuse it.
  const unlisted = (Object.keys(SELECTS) as (keyof typeof SELECTS)[])
    .filter((k) => f[k] && vocab.data && !(vocab.data[SELECTS[k]] ?? []).includes(f[k]));
  const ready = f.connector_name.trim() && f.provider_name.trim() && f.connector_type && f.auth_type && f.uat_mode && unlisted.length === 0;
  const select = (k: keyof typeof EMPTY, options: string[] | undefined) => (
    <select style={inputStyle} value={f[k]} onChange={set(k)}>
      <option value="">— select —</option>
      {(options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );

  return (
    <Modal
      title="Register connector"
      subtitle={`For ${tenantName}. One connector per parent brand.`}
      onClose={onClose}
      maxWidth={720}
      footer={<button type="button" className="btn btn-primary" disabled={!ready || register.isPending || !vocab.data} onClick={() => register.mutate()}>
        {register.isPending ? "Registering…" : "Register"}
      </button>}
    >
      {unlisted.length > 0 && (
        <p role="alert" style={{ color: "var(--danger)", fontSize: 12 }}>
          Not an allowed value, choose another: {unlisted.map((k) => `${k} (${f[k]})`).join(", ")}.
        </p>
      )}
      {vocab.error ? <PanelError error={vocab.error} fallback="Could not load the allowed values from integration-ecosystem." /> : null}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 12px" }}>
        <Field label="Provider" hint={preset
          ? `Technical settings filled from the template.${keptOwn.length ? ` Kept what you had entered for: ${keptOwn.join(", ")}.` : ""}`
          : "Pick a known provider to fill its settings."}>
          <select style={inputStyle} value={presetId} onChange={(e) => applyPreset(e.target.value)}>
            <option value="">Other provider — enter settings</option>
            {PROVIDER_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Field>
        <Field label="Name"><input style={inputStyle} value={f.connector_name} onChange={set("connector_name")} placeholder="e.g. Nexus — Zoiko Mobile" /></Field>
      </div>
      {/* With a template the technical settings are filled and only need a check, so they fold away;
          they open by themselves when a value needs attention. */}
      {(() => {
        const technical = (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 12px" }}>
            <Field label="Provider name" hint="Matches an adapter, e.g. nexus."><input style={inputStyle} value={f.provider_name} onChange={set("provider_name")} /></Field>
            <Field label="Connector type">{select("connector_type", vocab.data?.connector_types)}</Field>
            <Field label="Auth type">{select("auth_type", vocab.data?.auth_types)}</Field>
            <Field label="Base URL" hint="Without it the connector cannot be called."><input style={inputStyle} value={f.base_url} onChange={set("base_url")} placeholder="https://…" /></Field>
            <Field label="API version"><input style={inputStyle} value={f.api_version} onChange={set("api_version")} /></Field>
            <Field label="Timeout (ms)"><input style={inputStyle} inputMode="numeric" value={f.timeout_ms} onChange={set("timeout_ms")} /></Field>
            <Field label="UAT mode" hint="PRODUCTION_TEST_SUBSCRIBERS when the provider has no sandbox.">{select("uat_mode", vocab.data?.uat_modes)}</Field>
          </div>
        );
        if (!preset) return technical;
        const needsLook = unlisted.length > 0 || keptOwn.length > 0 || !f.provider_name.trim() || !f.connector_type || !f.auth_type || !f.uat_mode;
        return (
          <Disclosure label={`Technical settings (${f.base_url || "no base URL"}, ${f.uat_mode || "no UAT mode"})`} open={needsLook}>
            {technical}
          </Disclosure>
        );
      })()}
      <details className="ix-more">
        <summary>Commercial details: optional now, required before production</summary>
        <div className="ix-more-b" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 12px" }}>
          <Field label="Tenancy mode">{select("tenancy_mode", vocab.data?.tenancy_modes)}</Field>
          <Field label="Credential scope">{select("credential_scope", vocab.data?.credential_scopes)}</Field>
          <Field label="Contracting entity"><input style={inputStyle} value={f.contracting_entity} onChange={set("contracting_entity")} /></Field>
          <Field label="Funds flow"><input style={inputStyle} value={f.funds_flow_mode} onChange={set("funds_flow_mode")} /></Field>
          <Field label="Merchant / payee role">{select("merchant_or_payee_role", vocab.data?.merchant_or_payee_roles)}</Field>
          <Field label="Regulated role"><input style={inputStyle} value={f.regulated_role} onChange={set("regulated_role")} /></Field>
          <Field label="Data processing role">{select("data_processing_role", vocab.data?.data_processing_roles)}</Field>
          <Field label="Revenue presentation">{select("revenue_presentation", vocab.data?.revenue_presentations)}</Field>
          <Field label="Arrangement version"><input style={inputStyle} value={f.arrangement_version} onChange={set("arrangement_version")} /></Field>
        </div>
      </details>
    </Modal>
  );
}
