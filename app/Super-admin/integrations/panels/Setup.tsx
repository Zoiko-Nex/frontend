"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { errMessage } from "@/lib/admin/envelope";
import { integrationApi, integrationKeys, type Connector, type ConnectorVocabulary } from "@/lib/admin/integration";
import { Disclosure, Field, KV, Lead, Modal, PanelError, StatusChip, VocabSelect, inputStyle, useVocabulary } from "../console";
import { environmentForUatMode, usePresetForProvider } from "../providerPresets";

export const TOPOLOGY: { key: keyof Connector; label: string; list?: keyof ConnectorVocabulary; hint?: string; max?: number }[] = [
  { key: "tenancy_mode", label: "Tenancy mode", list: "tenancy_modes", hint: "Whose provider account is used." },
  { key: "contracting_entity", label: "Contracting entity", hint: "The company that signed with the provider.", max: 255 },
  { key: "credential_scope", label: "Credential scope", list: "credential_scopes", hint: "Whose login it is." },
  { key: "funds_flow_mode", label: "Funds flow", hint: "How money moves, in the words Finance uses. Up to 50 characters.", max: 50 },
  { key: "merchant_or_payee_role", label: "Merchant / payee role", list: "merchant_or_payee_roles", hint: "Who the customer pays." },
  { key: "regulated_role", label: "Regulated role", hint: "As classified by Legal.", max: 120 },
  { key: "data_processing_role", label: "Data processing role", list: "data_processing_roles", hint: "Our role for personal data." },
  { key: "revenue_presentation", label: "Revenue presentation", list: "revenue_presentations", hint: "As decided by Finance." },
  { key: "arrangement_version", label: "Arrangement version", hint: "Version of the agreement this describes.", max: 120 },
];

/** Step 1 — what this connector is, exactly as the backend holds it. */
export function TopologyPanel({ tenant, connector }: { tenant: string; connector: Connector }) {
  const qc = useQueryClient();
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [reason, setReason] = useState("");
  const missing = TOPOLOGY.filter((f) => !connector[f.key]);
  const editable = ["DRAFT", "CONTRACTED", "SANDBOX"].includes(connector.status);
  // null = closed. Only fields that differ from the stored value are sent.
  const [details, setDetails] = useState<Record<string, string> | null>(null);
  const changed = Object.fromEntries(Object.entries(details ?? {}).map(([k, v]) => [k, v.trim()])
    .filter(([k, v]) => v !== "" && v !== String(connector[k as keyof Connector] ?? "")));
  const declare = useMutation({
    mutationFn: () => integrationApi.declareCommercialDetails(tenant, connector.connector_id, changed),
    onSuccess: () => { toast.success("Commercial details saved"); setDetails(null); qc.invalidateQueries({ queryKey: integrationKeys.all(tenant) }); },
    onError: (e) => toast.error(errMessage(e, "The commercial details could not be saved")),
  });

  const suspend = useMutation({
    mutationFn: () => integrationApi.suspendConnector(tenant, connector.connector_id, reason.trim()),
    onSuccess: () => {
      toast.success("Connector suspended");
      setSuspendOpen(false);
      setReason("");
      qc.invalidateQueries({ queryKey: integrationKeys.all(tenant) });
    },
    onError: (e) => toast.error(errMessage(e, "Could not suspend the connector")),
  });

  const refresh = () => qc.invalidateQueries({ queryKey: integrationKeys.all(tenant) });
  const resume = useMutation({
    mutationFn: () => integrationApi.resumeConnector(tenant, connector.connector_id),
    onSuccess: () => { toast.success("Connector resumed. Calls work again."); refresh(); },
    onError: (e) => toast.error(errMessage(e, "Could not resume the connector")),
  });
  // null = not editing. Shown in seconds, stored in milliseconds.
  const [seconds, setSeconds] = useState<string | null>(null);
  const timeoutMs = Math.round(Number(seconds) * 1000);
  const timeoutValid = seconds !== null && timeoutMs >= 1000 && timeoutMs <= 50000 && timeoutMs !== connector.timeout_ms;
  const saveTimeout = useMutation({
    mutationFn: () => integrationApi.setConnectorTimeout(tenant, connector.connector_id, timeoutMs),
    onSuccess: () => { toast.success("Time limit saved"); setSeconds(null); refresh(); },
    onError: (e) => toast.error(errMessage(e, "The time limit could not be saved")),
  });

  const uatLabel = connector.uat_mode === "PRODUCTION_TEST_SUBSCRIBERS"
    ? "On production, test SIMs only (no provider sandbox)"
    : connector.uat_mode === "PROVIDER_SANDBOX" ? "Provider sandbox" : connector.uat_mode;

  return (
    <div className="panel">
      <h3>Connector</h3>
      <Lead>What this connector is and where it connects.</Lead>
      <KV k="Provider"><span className="mono">{connector.provider_name}</span></KV>
      <KV k="Base URL">
        {connector.base_url ? <span className="mono">{connector.base_url}</span> : <span style={{ color: "var(--danger)" }}>not set, so the connector cannot be called</span>}
      </KV>
      <KV k="Testing (UAT)">{uatLabel}</KV>
      <Disclosure label="Technical details">
        <KV k="Type"><span className="mono">{connector.connector_type}</span></KV>
        <KV k="Auth"><span className="mono">{connector.auth_type}</span></KV>
        <KV k="UAT mode"><span className="mono">{connector.uat_mode}</span></KV>
      </Disclosure>
      <KV k="Time limit per call">
        {seconds === null ? (
          <>{connector.timeout_ms / 1000} seconds{" "}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSeconds(String(connector.timeout_ms / 1000))}>Change</button></>
        ) : (
          <form style={{ display: "inline-flex", gap: 6, alignItems: "center" }} onSubmit={(e) => { e.preventDefault(); if (timeoutValid) saveTimeout.mutate(); }}>
            <input aria-label="Time limit in seconds" type="number" min={1} max={50} style={{ ...inputStyle, width: 80 }} value={seconds} onChange={(e) => setSeconds(e.target.value)} />
            <span className="ix-note" style={{ margin: 0 }}>1 to 50 seconds</span>
            <button type="submit" className="btn btn-primary btn-sm" disabled={!timeoutValid || saveTimeout.isPending}>{saveTimeout.isPending ? "Saving..." : "Save"}</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSeconds(null)}>Cancel</button>
          </form>
        )}
      </KV>

      <div className="sectitle" style={{ marginTop: 20 }}>
        Commercial details <span className={`chip ${missing.length ? "c-amber" : "c-green"}`}>{TOPOLOGY.length - missing.length} of {TOPOLOGY.length} declared</span>
      </div>
      {missing.length > 0 && (
        <p className="ix-warn" style={{ marginTop: 0 }}>
          Production activation is refused until all {TOPOLOGY.length} are declared. Nothing is filled in for you.
        </p>
      )}
      <Disclosure label={missing.length ? `Show all fields (${missing.length} missing)` : "Show all fields"}>
        {TOPOLOGY.map((f) => (
          <KV key={f.key} k={f.label}>
            {connector[f.key] ? <span className="mono">{String(connector[f.key])}</span> : <span style={{ color: "var(--danger)" }}>not declared</span>}
          </KV>
        ))}
      </Disclosure>

      {editable && (
        <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 10 }}
          onClick={() => setDetails(Object.fromEntries(TOPOLOGY.map((f) => [f.key, String(connector[f.key] ?? "")])))}>
          {missing.length ? "Add commercial details" : "Change commercial details"}
        </button>
      )}
      {details && (
        <Modal title="Commercial details" subtitle="From Finance and Legal. They are fixed once a go-live request is open." maxWidth={720} onClose={() => setDetails(null)}
          footer={<button type="button" className="btn btn-primary" disabled={declare.isPending || Object.keys(changed).length === 0} onClick={() => declare.mutate()}>
            {declare.isPending ? "Saving..." : "Save"}</button>}>
          <p className="ix-note" style={{ marginTop: 0 }}>Save what you know now and add the rest later. A blank field keeps its current value.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 12px" }}>
            {TOPOLOGY.map((f) => (
              <Field key={f.key} label={f.label} hint={f.hint}>
                {f.list
                  ? <VocabSelect list={f.list} label={f.label} style={inputStyle} value={details[f.key]} onChange={(v) => setDetails({ ...details, [f.key]: v })} />
                  : <input style={inputStyle} maxLength={f.max} value={details[f.key]} onChange={(e) => setDetails({ ...details, [f.key]: e.target.value })} />}
              </Field>
            ))}
          </div>
        </Modal>
      )}

      {connector.status === "SUSPENDED" && (
        <div style={{ marginTop: 20, paddingTop: 14, borderTop: "1px solid var(--line)" }} className="ix-row">
          <button type="button" className="btn btn-primary btn-sm" disabled={resume.isPending} onClick={() => resume.mutate()}>
            {resume.isPending ? "Resuming..." : "Resume"}
          </button>
          <span className="ix-note" style={{ margin: 0 }}>
            Every call is stopped. Resuming puts the connector back {connector.suspended_from === "SANDBOX" ? "in test mode" : connector.suspended_from === "CERTIFIED" ? "to certified, not yet live" : "live"}.
          </span>
        </div>
      )}

      {["SANDBOX", "CERTIFIED", "ACTIVE"].includes(connector.status) && (
        <div style={{ marginTop: 20, paddingTop: 14, borderTop: "1px solid var(--line)" }} className="ix-row">
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setSuspendOpen(true)}>
            Emergency suspend
          </button>
          <span className="ix-note" style={{ margin: 0 }}>Stops every call through this connector at once.</span>
        </div>
      )}

      {suspendOpen && (
        <Modal
          title="Suspend connector"
          subtitle="Every call through this connector stops immediately. SIMs that are already active keep working. You can resume it later."
          onClose={() => setSuspendOpen(false)}
          footer={
            <button type="button" className="btn btn-danger" disabled={!reason.trim() || suspend.isPending} onClick={() => suspend.mutate()}>
              {suspend.isPending ? "Suspending…" : "Suspend"}
            </button>
          }
        >
          <Field label="Reason" hint="Recorded on the connector's evidence trail.">
            <textarea style={inputStyle} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </Modal>
      )}
    </div>
  );
}

/** Step 2 — the carrier credential. Only metadata ever comes back. */
export function CredentialsPanel({ tenant, connector }: { tenant: string; connector: Connector }) {
  const qc = useQueryClient();
  const key = integrationKeys.part(tenant, connector.connector_id, "credentials");
  const creds = useQuery({ queryKey: key, queryFn: () => integrationApi.listCredentials(tenant, connector.connector_id) });

  const isJwt = connector.auth_type === "JWT_PASSWORD_GRANT";
  const isClient = connector.auth_type === "OAUTH2_CLIENT_CREDENTIALS";
  const vocab = useVocabulary();
  const impliedEnvironment = environmentForUatMode(connector.uat_mode);
  const preset = usePresetForProvider(connector.provider_name);
  const templateLoginUrl = preset?.loginUrl ?? "";
  const templateTokenUrl = preset?.tokenUrl ?? "";
  // login_url and token_url stay null until the operator types one: until then
  // the provider template's URL is used, including once the provider list
  // finishes loading after the first render.
  const [form, setForm] = useState<{
    environment: string; username: string; password: string; login_url: string | null;
    client_id: string; client_secret: string; token_url: string | null; value: string;
  }>(() => ({
    environment: impliedEnvironment, username: "", password: "", login_url: null,
    client_id: "", client_secret: "", token_url: null, value: "",
  }));
  const loginUrl = form.login_url ?? (isJwt ? templateLoginUrl : "");
  const tokenUrl = form.token_url ?? (isClient ? templateTokenUrl : "");
  const [revoke, setRevoke] = useState<{ id: string; compromised: boolean } | null>(null);
  const [note, setNote] = useState("");

  const submit = useMutation({
    mutationFn: () =>
      integrationApi.submitCredential(tenant, connector.connector_id, isJwt
        ? { environment: form.environment, credential_type: connector.auth_type, username: form.username.trim(), password: form.password, login_url: loginUrl.trim() }
        : isClient
          ? { environment: form.environment, credential_type: connector.auth_type, client_id: form.client_id.trim(), client_secret: form.client_secret, token_url: tokenUrl.trim() }
          : { environment: form.environment, credential_type: connector.auth_type, value: form.value }),
    onSuccess: () => {
      toast.success("Credential stored in Vault");
      setForm((f) => ({ ...f, password: "", client_secret: "", value: "" }));
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: integrationKeys.connector(tenant, connector.connector_id) });
    },
    onError: (e) => toast.error(errMessage(e, "Could not store the credential")),
  });

  const doRevoke = useMutation({
    mutationFn: () => integrationApi.revokeCredential(tenant, revoke!.id, note.trim(), revoke!.compromised),
    onSuccess: () => {
      toast.success(revoke?.compromised ? "Credential marked compromised and revoked" : "Credential revoked");
      setRevoke(null);
      setNote("");
      qc.invalidateQueries({ queryKey: key });
    },
    onError: (e) => toast.error(errMessage(e, "Could not revoke the credential")),
  });

  // Why "Store credential" is disabled, in the order the form is filled in.
  const missing: string[] = [];
  // The select shows a value only once it is among the loaded options, so an
  // environment not yet visible there is never sent.
  if (!form.environment || !(vocab.data?.environments ?? []).includes(form.environment)) missing.push("choose an environment");
  if (isJwt) {
    if (!form.username.trim()) missing.push("enter the username");
    if (!form.password) missing.push("enter the password");
    if (!loginUrl.trim()) missing.push("enter the login URL");
    else if (!/^https:\/\/\S+$/.test(loginUrl.trim())) missing.push("make the login URL a single https:// address with no spaces");
  } else if (isClient) {
    if (!form.client_id.trim()) missing.push("enter the client ID");
    if (!form.client_secret) missing.push("enter the client secret");
    if (!tokenUrl.trim()) missing.push("enter the token URL");
    else if (!/^https:\/\/\S+$/.test(tokenUrl.trim())) missing.push("make the token URL a single https:// address with no spaces");
  } else if (!form.value) {
    missing.push("enter the secret");
  }
  const ready = missing.length === 0;
  const rows = creds.data ?? [];
  const hasActive = rows.some((c) => c.status === "ACTIVE");

  const credentialForm = (
      <form onSubmit={(e) => { e.preventDefault(); if (ready) submit.mutate(); }} autoComplete="off">
        <Field label="Environment" hint={connector.uat_mode === "PRODUCTION_TEST_SUBSCRIBERS" ? "No provider sandbox: testing uses the production credential." : undefined}>
          <VocabSelect list="environments" style={inputStyle} value={form.environment} onChange={(v) => setForm({ ...form, environment: v })} />
        </Field>
        {isJwt ? (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 12px" }}>
              <Field label="Username"><input style={inputStyle} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
              <Field label="Password"><input style={inputStyle} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            </div>
            <Field label="Login URL" hint={`Must be https: the password is sent to it on every token refresh.${templateLoginUrl && loginUrl === templateLoginUrl ? " Filled from the provider template." : ""}`}>
              <input style={inputStyle} value={loginUrl} placeholder="https://…/auth/login" onChange={(e) => setForm({ ...form, login_url: e.target.value })} />
            </Field>
          </>
        ) : isClient ? (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 12px" }}>
              <Field label="Client ID"><input style={inputStyle} value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })} /></Field>
              <Field label="Client secret"><input style={inputStyle} type="password" autoComplete="new-password" value={form.client_secret} onChange={(e) => setForm({ ...form, client_secret: e.target.value })} /></Field>
            </div>
            <Field label="Token URL" hint={`Must be https and on the same host as the connector's base URL.${templateTokenUrl && tokenUrl === templateTokenUrl ? " Filled from the provider template." : ""}`}>
              <input style={inputStyle} value={tokenUrl} placeholder="https://…/token" onChange={(e) => setForm({ ...form, token_url: e.target.value })} />
            </Field>
          </>
        ) : (
          <Field label="Secret"><input style={inputStyle} type="password" autoComplete="new-password" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} /></Field>
        )}
        <div className="ix-row">
          <button type="submit" className={`btn btn-sm ${hasActive ? "btn-sec" : "btn-primary"}`} disabled={!ready || submit.isPending}>
            {submit.isPending ? "Storing…" : hasActive ? "Store new credential" : "Store credential"}
          </button>
          {!ready && <span className="ix-note" style={{ margin: 0 }}>To store it: {missing.join(", ")}.</span>}
        </div>
      </form>
  );

  return (
    <div className="panel">
      <h3>Credentials</h3>
      <Lead>The provider login this connector uses. It is kept in Vault; only a fingerprint is ever shown.</Lead>
      {creds.isLoading ? <p className="ix-note">Loading…</p> : creds.error ? null : rows.length === 0 ? (
        <p className="ix-warn" style={{ marginBottom: 14 }}>No credential yet, so nothing can sign in to the provider.</p>
      ) : (
      <div className="tablewrap" style={{ marginBottom: 6 }}>
        <table>
          <thead><tr><th>Environment</th><th>Type</th><th>Fingerprint</th><th>Status</th><th>Submitted</th><th /></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.credential_id}>
                <td className="mono">{c.environment}</td>
                <td className="mono">{c.credential_type}</td>
                <td className="mono">{c.fingerprint} {c.hint}</td>
                <td><StatusChip status={c.status} /></td>
                <td>{c.submitted_by}<div className="mono" style={{ fontSize: 11, opacity: 0.6 }}>{new Date(c.created_at).toLocaleString()}</div></td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  {c.status === "ACTIVE" && (
                    <>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRevoke({ id: c.credential_id, compromised: false })}>Revoke</button>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => setRevoke({ id: c.credential_id, compromised: true })}>Compromised</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      {hasActive ? (
        <Disclosure label="Rotate: store a new credential">{credentialForm}</Disclosure>
      ) : (
        <>
          <div className="sectitle" style={{ marginTop: 6 }}>Add credential</div>
          {credentialForm}
        </>
      )}
      <Disclosure label="About provider accounts">
        <p className="ix-note" style={{ marginTop: 0 }}>The provider issues one account per parent brand; sub-brands use the parent&apos;s.</p>
      </Disclosure>

      {revoke && (
        <Modal
          title={revoke.compromised ? "Mark credential compromised" : "Revoke credential"}
          subtitle={revoke.compromised ? "Revokes it now and starts the one-hour rotation clock." : "Calls using it stop immediately."}
          onClose={() => { setRevoke(null); setNote(""); }}
          footer={<button type="button" className="btn btn-danger" disabled={!note.trim() || doRevoke.isPending} onClick={() => doRevoke.mutate()}>Confirm</button>}
        >
          <Field label="Note"><textarea style={inputStyle} rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </Modal>
      )}
      {creds.error ? <PanelError error={creds.error} fallback="Could not load credentials." /> : null}
    </div>
  );
}
