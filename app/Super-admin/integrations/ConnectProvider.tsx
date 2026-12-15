"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { integrationApi, integrationKeys, type Connector } from "@/lib/admin/integration";
import { Disclosure, Field, Lead, Modal, PanelError, inputStyle } from "./console";
import { CallbackUrlDialog, fetchCallbackEndpoint } from "./panels/Callbacks";
import { TestSubscribers } from "./panels/CarrierRules";
import { ProgressList, useProviderConnect } from "./panels/ProviderSetup";
import { PROVIDER_PRESETS, type ProviderPreset } from "./providerPresets";

/** Username and password: the only things the platform does not already know about a known provider. */
function LoginForm({ preset, busy, label, onSubmit, children }: {
  preset: ProviderPreset;
  busy: boolean;
  label: string;
  onSubmit: (login: { username: string; password: string }) => void;
  children?: React.ReactNode;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const ready = username.trim() !== "" && password !== "";
  return (
    <form autoComplete="off" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) onSubmit({ username: username.trim(), password }); }}>
      <Field label={`${preset.namePrefix} username`}><input style={inputStyle} disabled={busy} value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
      <Field label={`${preset.namePrefix} password`}>
        <input style={inputStyle} disabled={busy} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <div className="ix-row">
        <button type="submit" className="btn btn-primary btn-sm" disabled={!ready || busy}>{busy ? "Connecting…" : label}</button>
        {children}
      </div>
    </form>
  );
}

/** Connects a tenant to a known provider. Anything else goes through the full registration form. */
export function ConnectProviderModal({ tenant, tenantName, existing, onClose, onDone, onManual }: {
  tenant: string;
  tenantName: string;
  /** Connectors the tenant already has, to warn before a second one is made by accident. */
  existing: Connector[];
  onClose: () => void;
  onDone: (connectorId: string) => void;
  onManual: () => void;
}) {
  const [preset, setPreset] = useState(PROVIDER_PRESETS[0]);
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
      {PROVIDER_PRESETS.length > 1 && !c.steps && (
        <Field label="Provider">
          <select style={inputStyle} value={preset.id} onChange={(e) => setPreset(PROVIDER_PRESETS.find((p) => p.id === e.target.value) ?? preset)}>
            {PROVIDER_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </Field>
      )}
      {!c.loginSaved && (
        <>
          <Lead>Enter the login {preset.namePrefix} gave you. Everything else is set up for you.</Lead>
          <LoginForm preset={preset} busy={c.running} label={c.failed ? "Try again" : "Connect"} onSubmit={c.run}>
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

/** First step for a known provider's connector: its login, its standard setup and its test SIMs. */
export function ConnectPanel({ tenant, connector, preset }: { tenant: string; connector: Connector; preset: ProviderPreset }) {
  const id = connector.connector_id;
  const part = (p: string) => integrationKeys.part(tenant, id, p);
  const c = useProviderConnect({ tenant, preset, connector });
  const creds = useQuery({ queryKey: part("credentials"), queryFn: () => integrationApi.listCredentials(tenant, id) });
  const codes = useQuery({ queryKey: part("result-codes"), queryFn: () => integrationApi.listResultCodes(tenant, id) });
  const policies = useQuery({ queryKey: part("rate-policies"), queryFn: () => integrationApi.listRatePolicies(tenant, id) });
  const ops = useQuery({ queryKey: part("operations"), queryFn: () => integrationApi.listOperations(tenant, id) });
  const endpoint = useQuery({ queryKey: part("callback-endpoint"), queryFn: () => fetchCallbackEndpoint(tenant, id) });

  const lists = [creds, codes, policies, ops, endpoint];
  const error = lists.find((q) => q.error)?.error;
  const login = creds.data?.find((x) => x.status === "ACTIVE");
  const setUp = !!codes.data?.length && !!policies.data?.length && !!ops.data?.length && !!endpoint.data;

  return (
    <>
      <div className="panel">
        <h3>Connect {preset.namePrefix}</h3>
        {error ? <PanelError error={error} fallback="Could not read what is already set up." />
          : lists.some((q) => q.isLoading) ? <p className="ix-note">Loading…</p>
          : !login ? (
            <>
              <Lead>Enter the login {preset.namePrefix} gave you. Everything else is set up for you.</Lead>
              <LoginForm preset={preset} busy={c.running} label={c.failed ? "Try again" : "Connect"} onSubmit={c.run} />
            </>
          ) : (
            <>
              <Lead>
                {setUp ? "The login is saved and the standard setup is done." : "The login is saved, but the standard setup is not finished."}
              </Lead>
              {!setUp && (
                <button type="button" className="btn btn-primary btn-sm" disabled={c.running} onClick={() => c.run()}>
                  {c.running ? "Working…" : "Finish setup"}
                </button>
              )}
              <Disclosure label="Change the username or password">
                <LoginForm key={c.saves} preset={preset} busy={c.running} label="Save new login" onSubmit={c.run} />
              </Disclosure>
            </>
          )}
        {c.steps && <ProgressList steps={c.steps} />}
      </div>
      {connector.uat_mode === "PRODUCTION_TEST_SUBSCRIBERS" && <TestSubscribers tenant={tenant} connector={connector} />}
      {c.created && <CallbackUrlDialog created={c.created} onClose={c.clearCreated} />}
    </>
  );
}
