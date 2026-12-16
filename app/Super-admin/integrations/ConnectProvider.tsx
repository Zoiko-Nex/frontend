"use client";

import { useState } from "react";

import type { Connector } from "@/lib/admin/integration";
import { Field, Lead, Modal, inputStyle } from "./console";
import { CallbackUrlDialog } from "./panels/Callbacks";
import { ProgressList, useProviderConnect } from "./panels/ProviderSetup";
import { loginKind, useProviderPresets, type ProviderLogin, type ProviderPreset } from "./providerPresets";

/**
 * The login a provider issued: a username and password, or a client ID and
 * secret. The only things the platform does not already know about a known
 * provider.
 */
export function LoginForm({ preset, busy, label, onSubmit, children }: {
  preset: ProviderPreset;
  busy: boolean;
  label: string;
  onSubmit: (login: ProviderLogin) => void;
  children?: React.ReactNode;
}) {
  const client = loginKind(preset) === "client";
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const ready = id.trim() !== "" && secret !== "";
  const login = (): ProviderLogin => client
    ? { kind: "client", clientId: id.trim(), clientSecret: secret }
    : { kind: "password", username: id.trim(), password: secret };
  return (
    <form autoComplete="off" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) onSubmit(login()); }}>
      <Field label={`${preset.namePrefix} ${client ? "client ID" : "username"}`}><input style={inputStyle} disabled={busy} value={id} onChange={(e) => setId(e.target.value)} /></Field>
      <Field label={`${preset.namePrefix} ${client ? "client secret" : "password"}`}>
        <input style={inputStyle} disabled={busy} type="password" autoComplete="new-password" value={secret} onChange={(e) => setSecret(e.target.value)} />
      </Field>
      <div className="ix-row">
        <button type="submit" className="btn btn-primary btn-sm" disabled={!ready || busy}>{busy ? "Connecting…" : label}</button>
        {children}
      </div>
    </form>
  );
}

/** Connects a tenant to a known provider. Anything else goes through the full registration form. */
export function ConnectProviderModal(props: {
  tenant: string;
  tenantName: string;
  existing: Connector[];
  onClose: () => void;
  onDone: (connectorId: string) => void;
  onManual: () => void;
}) {
  const { presets, loading, error } = useProviderPresets();
  if (presets.length === 0) {
    return (
      <Modal title="Connect a provider" subtitle={`For ${props.tenantName}`} onClose={props.onClose} closeLabel="Cancel">
        {loading
          ? <p style={{ fontSize: 12, opacity: 0.6 }}>Loading providers…</p>
          : <p role="alert" style={{ color: "var(--danger)" }}>{error ? "The provider list could not be loaded. Try again." : "No known providers."}</p>}
        <button type="button" className="btn btn-ghost btn-sm" onClick={props.onManual}>Other provider</button>
      </Modal>
    );
  }
  return <ConnectKnownProvider {...props} presets={presets} />;
}

function ConnectKnownProvider({ presets, tenant, tenantName, existing, onClose, onDone, onManual }: {
  presets: ProviderPreset[];
  tenant: string;
  tenantName: string;
  /** Connectors the tenant already has, to warn before a second one is made by accident. */
  existing: Connector[];
  onClose: () => void;
  onDone: (connectorId: string) => void;
  onManual: () => void;
}) {
  const [preset, setPreset] = useState(presets[0]);
  const c = useProviderConnect({ tenant, tenantName, preset });
  const same = existing.find((x) => x.provider_name.trim().toLowerCase() === preset.fields.provider_name && x.status !== "RETIRED");

  if (c.created) return <CallbackUrlDialog created={c.created} onClose={c.clearCreated} />;
  return (
    <Modal title={`Connect ${preset.label}`} subtitle={`For ${tenantName}`} dismissible={!c.running && !c.connectorId}
      closeLabel={c.connectorId ? "Close" : "Cancel"}
      onClose={() => { if (c.running) return; if (c.connectorId) onDone(c.connectorId); else onClose(); }}
      footer={c.succeeded ? <button type="button" className="btn btn-primary" onClick={() => onDone(c.connectorId)}>Continue</button> : undefined}>
      {!c.steps && same && (
        <p className="ix-warn">{tenantName} already has {same.connector_name}. Continue only if this is for another brand.</p>
      )}
      {presets.length > 1 && !c.steps && (
        <Field label="Provider">
          <select style={inputStyle} value={preset.id} onChange={(e) => setPreset(presets.find((p) => p.id === e.target.value) ?? preset)}>
            {presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Field>
      )}
      {!c.loginSaved && (
        <>
          <Lead>Enter the login {preset.namePrefix} gave you. Everything else is set up for you.</Lead>
          <LoginForm key={preset.id} preset={preset} busy={c.running} label={c.failed ? "Try again" : "Connect"} onSubmit={c.run}>
            {!c.steps && <button type="button" className="btn btn-ghost btn-sm" onClick={onManual}>Other provider</button>}
          </LoginForm>
        </>
      )}
      {c.steps && <ProgressList steps={c.steps} />}
      {c.loginSaved && c.failed && (
        <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 12 }} onClick={() => c.run()}>Try again</button>
      )}
    </Modal>
  );
}
