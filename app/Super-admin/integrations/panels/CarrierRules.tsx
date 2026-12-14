"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ApiException } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { integrationApi, integrationKeys, type Connector, type CreatedCallbackEndpoint } from "@/lib/admin/integration";
import { Chip, Field, Modal, StatusChip, TableState, VocabSelect, inputStyle } from "../console";
import { presetForProvider, shipsReferenceData } from "../providerPresets";
import { CallbackUrlDialog } from "./Callbacks";

/** Reads a JSON file the operator picked (a provider reference document). */
function useJsonFile(onLoaded: (doc: unknown, name: string) => void) {
  const ref = useRef<HTMLInputElement>(null);
  const input = (
    <input
      ref={ref}
      type="file"
      accept="application/json,.json"
      style={{ display: "none" }}
      onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        try {
          onLoaded(JSON.parse(await file.text()), file.name);
        } catch {
          toast.error(`${file.name} is not valid JSON`);
        }
      }}
    />
  );
  return { input, open: () => ref.current?.click() };
}

/**
 * Step 3 — the carrier's rules, held as data: what its result codes mean, its
 * rate limits, the SIMs UAT may touch, and which sub-brands it has approved.
 */
export interface BrandOption {
  id: string;
  name: string;
}

export function CarrierRulesPanel({ tenant, connector, brands }: { tenant: string; connector: Connector; brands: BrandOption[] }) {
  return (
    <>
      {shipsReferenceData(connector.provider_name) && <ApplyProviderSetup tenant={tenant} connector={connector} />}
      {shipsReferenceData(connector.provider_name) && <ProviderDefaults tenant={tenant} connector={connector} />}
      <ResultCodes tenant={tenant} connector={connector} />
      <RatePolicies tenant={tenant} connector={connector} />
      <TestSubscribers tenant={tenant} connector={connector} />
      <BrandAuthorizations tenant={tenant} connector={connector} brands={brands} />
    </>
  );
}

type SetupStepState = "pending" | "running" | "ok" | "present" | "error";
interface SetupStep {
  label: string;
  state: SetupStepState;
  detail?: string;
}

const SETUP_STEP_CHIP: Record<SetupStepState, { tone: string; text: string }> = {
  pending: { tone: "c-grey", text: "waiting" },
  running: { tone: "c-grey", text: "running…" },
  ok: { tone: "c-green", text: "done" },
  present: { tone: "c-green", text: "already present" },
  error: { tone: "c-red", text: "error" },
};

/**
 * One click for the provider's standard first steps, each an existing action
 * run in order: carrier rules (result codes and rate limits), the operation
 * catalogue, and the callback endpoint. Nothing already there is changed:
 * loaded carrier rules are left as they are (reloading resets hand
 * corrections; that stays a separate, confirmed action), the catalogue
 * registers only what is missing, and an existing endpoint is never rotated.
 * A step that fails does not stop the next. The individual buttons stay.
 */
function ApplyProviderSetup({ tenant, connector }: { tenant: string; connector: Connector }) {
  const qc = useQueryClient();
  const id = connector.connector_id;
  const providerLabel = presetForProvider(connector.provider_name)?.namePrefix ?? connector.provider_name;
  const [steps, setSteps] = useState<SetupStep[] | null>(null);
  const [running, setRunning] = useState(false);
  // The new callback URL carries a secret: it lives only here until the dialog closes.
  const [created, setCreated] = useState<CreatedCallbackEndpoint | null>(null);

  const run = async () => {
    setRunning(true);
    const out: SetupStep[] = [
      { label: "Carrier rules (result codes and rate limits)", state: "pending" },
      { label: "Provider operation catalogue", state: "pending" },
      { label: "Callback endpoint", state: "pending" },
    ];
    const mark = (i: number, state: SetupStepState, detail?: string) => {
      out[i] = { ...out[i], state, detail };
      setSteps([...out]);
    };

    mark(0, "running");
    try {
      const [codes, policies] = await Promise.all([integrationApi.listResultCodes(tenant, id), integrationApi.listRatePolicies(tenant, id)]);
      if (codes.length > 0 || policies.length > 0) {
        mark(0, "present", `${codes.length} result codes and ${policies.length} rate limits already loaded; left as they are. ` +
          "Use Reload carrier rules below to reset them to the shipped values.");
      } else {
        const r = await integrationApi.applyReferenceData(tenant, id);
        mark(0, "ok", `Loaded from ${r.source_document} ${r.source_version}: ${r.result_codes.created} result codes, ` +
          `${r.rate_policies.set} rate limits.`);
      }
    } catch (e) {
      mark(0, "error", errMessage(e, "Could not load the carrier rules"));
    }

    mark(1, "running");
    try {
      const r = await integrationApi.seedOperations(tenant, id);
      // The backend sends a Go nil slice as null when nothing is new.
      const registered = r.result?.registered?.length ?? 0;
      const present = r.result?.already_present?.length ?? 0;
      if (r.status === "PARTIAL") mark(1, "error", `Partly registered (${registered} new, ${present} already present): ${r.error ?? "some operations failed"}`);
      else if (registered === 0 && present > 0) mark(1, "present", `All ${present} operations were already registered.`);
      else mark(1, "ok", `${registered} operations registered${present ? `, ${present} already present` : ""}; each starts UNCERTIFIED.`);
    } catch (e) {
      mark(1, "error", errMessage(e, "Could not register the catalogue"));
    }

    mark(2, "running");
    try {
      let exists = true;
      try {
        await integrationApi.getCallbackEndpoint(tenant, id);
      } catch (e) {
        // Only the API's own "no endpoint yet" means create; anything else is an error.
        if (e instanceof ApiException && e.status === 404 && e.code === "NOT_FOUND") exists = false;
        else throw e;
      }
      if (exists) {
        mark(2, "present", "An endpoint already exists; it was left as it is (rotate it in step 4 if needed).");
      } else {
        // No settings are sent, as with Create endpoint when nothing is typed in step 4.
        const r = await integrationApi.createCallbackEndpoint(tenant, id, {});
        setCreated(r);
        mark(2, "ok", "Created. Copy the URL now and give it to the provider; add its source addresses in step 4, " +
          "until then every callback is refused.");
      }
    } catch (e) {
      mark(2, "error", errMessage(e, "Could not create the endpoint"));
    }

    for (const part of ["result-codes", "rate-policies", "operations", "callback-endpoint", "readiness"]) {
      qc.invalidateQueries({ queryKey: integrationKeys.part(tenant, id, part) });
    }
    setRunning(false);
  };

  return (
    <div className="panel">
      <h3>Apply {providerLabel} setup</h3>
      <p className="psub" style={{ margin: "4px 0 10px" }}>
        Runs, in order: load carrier rules, register the provider catalogue (operations), create the callback endpoint if
        there is none. Anything already in place is left as it is. Credentials, test SIMs and the commercial topology are
        still entered by you.
      </p>
      <button type="button" className="btn btn-primary btn-sm" disabled={running} onClick={run}>
        {running ? "Applying…" : `Apply ${providerLabel} setup`}
      </button>
      {steps && (
        <ul style={{ listStyle: "none", padding: 0, margin: "12px 0 0", display: "flex", flexDirection: "column", gap: 8 }}>
          {steps.map((st) => (
            <li key={st.label} style={{ fontSize: 12 }}>
              <Chip tone={SETUP_STEP_CHIP[st.state].tone}>{SETUP_STEP_CHIP[st.state].text}</Chip>{" "}
              <span className="strong">{st.label}</span>
              {st.detail && <div style={{ opacity: 0.75, marginTop: 2, color: st.state === "error" ? "var(--danger)" : undefined }}>{st.detail}</div>}
            </li>
          ))}
        </ul>
      )}
      {created && <CallbackUrlDialog created={created} onClose={() => setCreated(null)} />}
    </div>
  );
}

/**
 * One click instead of finding two files in the backend repository: applies
 * the result codes and rate limits the integration service ships for this
 * provider. Re-applying resets hand corrections to the shipped values.
 */
function ProviderDefaults({ tenant, connector }: { tenant: string; connector: Connector }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const refresh = () => {
    for (const part of ["result-codes", "rate-policies", "readiness"]) {
      qc.invalidateQueries({ queryKey: integrationKeys.part(tenant, connector.connector_id, part) });
    }
  };
  const codes = useQuery({
    queryKey: integrationKeys.part(tenant, connector.connector_id, "result-codes"),
    queryFn: () => integrationApi.listResultCodes(tenant, connector.connector_id),
  });
  const policies = useQuery({
    queryKey: integrationKeys.part(tenant, connector.connector_id, "rate-policies"),
    queryFn: () => integrationApi.listRatePolicies(tenant, connector.connector_id),
  });
  // Ask before applying whenever anything may already be there, including when
  // either list failed to load: applying resets hand corrections.
  const loaded = !codes.isSuccess || !policies.isSuccess || codes.data.length > 0 || policies.data.length > 0;

  const apply = useMutation({
    mutationFn: () => integrationApi.applyReferenceData(tenant, connector.connector_id),
    onSuccess: (r) => {
      const rc = r.result_codes;
      toast.success(`Carrier rules loaded from ${r.source_document} ${r.source_version}: ` +
        `${rc.created} codes new, ${rc.updated} changed, ${rc.unchanged} unchanged; ` +
        `${r.rate_policies.set} rate limits set, ${r.rate_policies.unchanged} unchanged`);
      refresh();
    },
    // A PARTIAL answer means the codes landed and the limits did not, so refresh either way.
    onError: (e) => { toast.error(errMessage(e, "Could not load the carrier rules")); refresh(); },
  });

  return (
    <div className="panel">
      <h3>Carrier rules for {connector.provider_name}</h3>
      <p className="psub" style={{ margin: "4px 0 10px" }}>
        Loads this provider&apos;s result codes and rate limits, as shipped with the integration service. No files needed.
        {loaded && " Loading again resets any code or limit corrected by hand to the shipped values."}
      </p>
      <button type="button" className="btn btn-primary btn-sm" disabled={apply.isPending || codes.isLoading || policies.isLoading}
        onClick={() => (loaded ? setConfirm(true) : apply.mutate())}>
        {apply.isPending ? "Loading…" : loaded ? "Reload carrier rules" : "Load carrier rules"}
      </button>
      {confirm && (
        <Modal title="Reload carrier rules" subtitle="Hand corrections are replaced by the shipped values." onClose={() => setConfirm(false)}
          footer={<button type="button" className="btn btn-primary" disabled={apply.isPending} onClick={() => { setConfirm(false); apply.mutate(); }}>Reload</button>}>
          <p style={{ fontSize: 13 }}>Result codes and rate limits that match the shipped values are left as they are. Codes not in the shipped list are kept.</p>
          {(codes.isError || policies.isError) && <p style={{ fontSize: 13 }}>The current rules could not be read, so any hand corrections there may be replaced.</p>}
        </Modal>
      )}
    </div>
  );
}

function ResultCodes({ tenant, connector }: { tenant: string; connector: Connector }) {
  const qc = useQueryClient();
  const key = integrationKeys.part(tenant, connector.connector_id, "result-codes");
  const codes = useQuery({ queryKey: key, queryFn: () => integrationApi.listResultCodes(tenant, connector.connector_id) });
  const [filter, setFilter] = useState("");

  const importDoc = useMutation({
    mutationFn: (doc: unknown) => integrationApi.importResultCodes(tenant, connector.connector_id, doc),
    onSuccess: (r) => {
      toast.success(`Result codes imported: ${r.created} new, ${r.updated} changed, ${r.unchanged} unchanged`);
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: integrationKeys.part(tenant, connector.connector_id, "readiness") });
    },
    onError: (e) => toast.error(errMessage(e, "Import refused")),
  });
  const file = useJsonFile((doc) => importDoc.mutate(doc));

  const rows = (codes.data ?? []).filter((c) =>
    !filter || `${c.code} ${c.message} ${c.outcome_class}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="panel">
      <h3>Result codes <Chip tone="c-grey">{codes.data?.length ?? 0}</Chip></h3>
      <p className="psub" style={{ margin: "4px 0 10px" }}>
        What each provider code means. Nexus answers refusals with HTTP 200, so without these every answer is UNMAPPED.
        {shipsReferenceData(connector.provider_name)
          ? "Load them with the button above, or import a provider document."
          : "Import the provider's result-code document."}
      </p>
      {file.input}
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <button type="button" className="btn btn-primary btn-sm" disabled={importDoc.isPending} onClick={file.open}>
          {importDoc.isPending ? "Importing…" : "Import document…"}
        </button>
        <input aria-label="Filter result codes" placeholder="Filter: code, message, class" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ flex: 1 }} />
      </div>
      <div className="tablewrap" style={{ maxHeight: 320, overflow: "auto" }}>
        <table>
          <thead><tr><th>Code</th><th>Class</th><th>Message</th><th>What to do</th></tr></thead>
          <tbody>
            <TableState colSpan={4} loading={codes.isLoading} error={codes.error} empty={rows.length === 0}
              emptyLabel={filter ? "No code matches." : "No result codes imported."} />
            {rows.map((c) => (
              <tr key={c.code + (c.message_match ?? "")}>
                <td className="mono">{c.code}{c.message_match && <div style={{ fontSize: 10, opacity: 0.6 }}>when “{c.message_match}”</div>}</td>
                <td><StatusChip status={c.outcome_class} />{c.requires_escalation && <Chip tone="c-red">escalate</Chip>}</td>
                <td style={{ fontSize: 12 }}>{c.message}</td>
                <td style={{ fontSize: 12 }}>{c.action_to_fix}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RatePolicies({ tenant, connector }: { tenant: string; connector: Connector }) {
  const qc = useQueryClient();
  const key = integrationKeys.part(tenant, connector.connector_id, "rate-policies");
  const policies = useQuery({ queryKey: key, queryFn: () => integrationApi.listRatePolicies(tenant, connector.connector_id) });
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: integrationKeys.part(tenant, connector.connector_id, "readiness") });
  };

  const apply = useMutation({
    mutationFn: (doc: unknown) => integrationApi.setRatePolicies(tenant, connector.connector_id, doc),
    onSuccess: (r) => { toast.success(`${r.rate_policies.length} rate polic${r.rate_policies.length === 1 ? "y" : "ies"} applied`); invalidate(); },
    onError: (e) => toast.error(errMessage(e, "Rate policies refused")),
  });
  const remove = useMutation({
    mutationFn: (id: string) => integrationApi.removeRatePolicy(tenant, connector.connector_id, id),
    onSuccess: () => { toast.success("Rate policy removed"); invalidate(); },
    onError: (e) => toast.error(errMessage(e, "Could not remove the policy")),
  });
  const file = useJsonFile((doc) => apply.mutate(doc));
  const [confirm, setConfirm] = useState<string | null>(null);

  return (
    <div className="panel">
      <h3>Rate limits</h3>
      <p className="psub" style={{ margin: "4px 0 10px" }}>
        The provider&apos;s limits, enforced before every call and across every server.
        {shipsReferenceData(connector.provider_name) ? " Load them with the button above, or apply a policy document." : " Apply the provider's policy document."}
        {" "}Re-applying keeps budgets already spent.
      </p>
      {file.input}
      <button type="button" className="btn btn-primary btn-sm" style={{ marginBottom: 10 }} disabled={apply.isPending} onClick={file.open}>
        {apply.isPending ? "Applying…" : "Apply policy document…"}
      </button>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Policy</th><th>Limit</th><th>Applies to</th><th>Source</th><th /></tr></thead>
          <tbody>
            <TableState colSpan={5} loading={policies.isLoading} error={policies.error} empty={(policies.data ?? []).length === 0}
              emptyLabel="No rate policies — the provider's limits are not enforced." />
            {(policies.data ?? []).map((p) => (
              <tr key={p.rate_policy_id}>
                <td className="strong">{p.policy_name}<div className="mono" style={{ fontSize: 10, opacity: 0.6 }}>v{p.version} · {p.scope}</div></td>
                <td className="mono">{p.max_requests} / {p.window_seconds}s{p.min_interval_seconds > 0 && ` · ≥${p.min_interval_seconds}s apart`}</td>
                <td className="mono" style={{ fontSize: 11 }}>{p.applies_to.join(", ")}</td>
                <td style={{ fontSize: 11 }}>{p.source_reference}</td>
                <td style={{ textAlign: "right" }}><button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirm(p.rate_policy_id)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {confirm && (
        <Modal title="Remove rate policy" subtitle="The provider's limit stops being enforced." onClose={() => setConfirm(null)}
          footer={<button type="button" className="btn btn-danger" disabled={remove.isPending} onClick={() => { remove.mutate(confirm); setConfirm(null); }}>Remove</button>}>
          <p style={{ fontSize: 13 }}>Calls will no longer be held to this limit. Remove it only if the provider has withdrawn it.</p>
        </Modal>
      )}
    </div>
  );
}

function TestSubscribers({ tenant, connector }: { tenant: string; connector: Connector }) {
  const qc = useQueryClient();
  const key = integrationKeys.part(tenant, connector.connector_id, "test-subscribers");
  const subs = useQuery({ queryKey: key, queryFn: () => integrationApi.listTestSubscribers(tenant, connector.connector_id) });
  const [form, setForm] = useState({ identifier_type: "", identifier: "", label: "", expires_at: "" });
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: integrationKeys.part(tenant, connector.connector_id, "readiness") });
  };

  const add = useMutation({
    mutationFn: () => integrationApi.addTestSubscriber(tenant, connector.connector_id, {
      identifier_type: form.identifier_type, identifier: form.identifier.trim(), label: form.label.trim(),
      // The end of the chosen day in the operator's own timezone. A bare
      // date parses as UTC midnight, which in the Americas is the evening before.
      expires_at: form.expires_at ? new Date(`${form.expires_at}T23:59:59`).toISOString() : undefined,
    }),
    onSuccess: () => { toast.success("Test SIM registered"); setForm({ ...form, identifier: "", label: "" }); invalidate(); },
    onError: (e) => toast.error(errMessage(e, "Could not register the test SIM")),
  });
  const remove = useMutation({
    mutationFn: (id: string) => integrationApi.removeTestSubscriber(tenant, connector.connector_id, id),
    onSuccess: () => { toast.success("Test SIM removed"); invalidate(); },
    onError: (e) => toast.error(errMessage(e, "Could not remove the test SIM")),
  });

  const isUAT = connector.uat_mode === "PRODUCTION_TEST_SUBSCRIBERS";
  return (
    <div className="panel">
      <h3>UAT test SIMs</h3>
      <p className="psub" style={{ margin: "4px 0 10px" }}>
        {isUAT
          ? "This provider has no test environment: before go-live, calls may only change these SIMs. Register Zoiko inventory SIMs by MSISDN and ICCID."
          : "Used only when the connector's UAT mode is PRODUCTION_TEST_SUBSCRIBERS."}
        {" "}The number is stored as a keyed hash; only the last four digits are shown.
      </p>
      <form style={{ display: "grid", gridTemplateColumns: "120px 1fr 1fr 160px auto", gap: 8, alignItems: "end", marginBottom: 10 }}
        onSubmit={(e) => { e.preventDefault(); if (form.identifier_type && form.identifier.trim() && form.label.trim()) add.mutate(); }}>
        <VocabSelect list="subscriber_identifier_types" label="Identifier type" value={form.identifier_type} onChange={(v) => setForm({ ...form, identifier_type: v })} />
        <input aria-label="Identifier" placeholder="number" value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} />
        <input aria-label="Label" placeholder="label, e.g. UAT SIM 3" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
        <input aria-label="Expires (end of day, your time)" title="Expires at the end of this day, your time" type="date" value={form.expires_at} onChange={(e) => setForm({ ...form, expires_at: e.target.value })} />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!form.identifier_type || !form.identifier.trim() || !form.label.trim() || add.isPending}>Register</button>
      </form>
      <div className="tablewrap">
        <table>
          <thead><tr><th>Type</th><th>Ends</th><th>Label</th><th>Expires</th><th>Added by</th><th /></tr></thead>
          <tbody>
            <TableState colSpan={6} loading={subs.isLoading} error={subs.error} empty={(subs.data ?? []).length === 0}
              emptyLabel="No test SIMs registered." />
            {(subs.data ?? []).map((s) => (
              <tr key={s.test_subscriber_id}>
                <td className="mono">{s.identifier_type}</td>
                <td className="mono">…{s.identifier_last4}</td>
                <td>{s.label}</td>
                <td className="mono">{s.expires_at ? new Date(s.expires_at).toLocaleDateString() : "—"}</td>
                <td>{s.created_by}</td>
                <td style={{ textAlign: "right" }}><button type="button" className="btn btn-ghost btn-sm" disabled={remove.isPending} aria-label={`Remove test SIM ${s.label}`} onClick={() => remove.mutate(s.test_subscriber_id)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BrandAuthorizations({ tenant, connector, brands }: { tenant: string; connector: Connector; brands: BrandOption[] }) {
  const brandName = (id: string) => brands.find((b) => b.id === id)?.name ?? id;
  const qc = useQueryClient();
  const key = integrationKeys.part(tenant, connector.connector_id, "brand-authorizations");
  const auths = useQuery({ queryKey: key, queryFn: () => integrationApi.listBrandAuthorizations(tenant, connector.connector_id) });
  const [form, setForm] = useState({ authorized_brand: "", authorization_reference: "", authorized_on: "", expires_on: "" });

  const add = useMutation({
    mutationFn: () => integrationApi.addBrandAuthorization(tenant, connector.connector_id, {
      authorized_brand: form.authorized_brand.trim(), authorization_reference: form.authorization_reference.trim(),
      authorized_on: form.authorized_on, expires_on: form.expires_on || undefined,
    }),
    onSuccess: () => { toast.success("Carrier approval recorded"); setForm({ authorized_brand: "", authorization_reference: "", authorized_on: "", expires_on: "" }); qc.invalidateQueries({ queryKey: key }); },
    onError: (e) => toast.error(errMessage(e, "Could not record the approval")),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => integrationApi.revokeBrandAuthorization(tenant, connector.connector_id, id),
    onSuccess: () => { toast.success("Approval revoked"); setConfirmRevoke(null); qc.invalidateQueries({ queryKey: key }); },
    onError: (e) => toast.error(errMessage(e, "Could not revoke")),
  });
  const ready = form.authorized_brand.trim() && form.authorization_reference.trim() && form.authorized_on;
  const [confirmRevoke, setConfirmRevoke] = useState<{ id: string; brand: string } | null>(null);

  return (
    <div className="panel">
      <h3>Sub-brand approvals</h3>
      <p className="psub" style={{ margin: "4px 0 10px" }}>
        A sub-brand provisions through its parent brand&apos;s connector only once T-Mobile has approved its Third-Party Reseller application.
      </p>
      <details>
        <summary style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Record a sub-brand approval (only if a brand here sells under its own name)</summary>
        <form onSubmit={(e) => { e.preventDefault(); if (ready) add.mutate(); }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            <Field label="Sub-brand" hint={brands.length === 0 ? "This tenant has no brands registered in identity." : undefined}>
              <select style={inputStyle} value={form.authorized_brand} onChange={(e) => setForm({ ...form, authorized_brand: e.target.value })}>
                <option value="">— select a brand —</option>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Carrier approval reference"><input style={inputStyle} value={form.authorization_reference} onChange={(e) => setForm({ ...form, authorization_reference: e.target.value })} /></Field>
            <Field label="Approved on"><input style={inputStyle} type="date" value={form.authorized_on} onChange={(e) => setForm({ ...form, authorized_on: e.target.value })} /></Field>
            <Field label="Expires on (optional)"><input style={inputStyle} type="date" value={form.expires_on} onChange={(e) => setForm({ ...form, expires_on: e.target.value })} /></Field>
          </div>
          <button type="submit" className="btn btn-primary btn-sm" disabled={!ready || add.isPending}>Record approval</button>
        </form>
      </details>
      <div className="tablewrap" style={{ marginTop: 10 }}>
        <table>
          <thead><tr><th>Sub-brand</th><th>Reference</th><th>Approved</th><th>Expires</th><th /></tr></thead>
          <tbody>
            <TableState colSpan={5} loading={auths.isLoading} error={auths.error} empty={(auths.data ?? []).length === 0}
              emptyLabel="No sub-brand approvals: only the parent brand can provision." />
            {(auths.data ?? []).map((a) => (
              <tr key={a.brand_authorization_id}>
                <td>{brandName(a.authorized_brand)}</td>
                <td>{a.authorization_reference}</td>
                <td className="mono">{a.authorized_on}</td>
                <td className="mono">{a.expires_on ?? "—"}</td>
                <td style={{ textAlign: "right" }}><button type="button" className="btn btn-ghost btn-sm" aria-label={`Revoke approval for ${brandName(a.authorized_brand)}`} onClick={() => setConfirmRevoke({ id: a.brand_authorization_id, brand: brandName(a.authorized_brand) })}>Revoke</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {confirmRevoke && (
        <Modal title={`Revoke approval for ${confirmRevoke.brand}`} subtitle="The sub-brand stops being able to provision through this connector immediately." onClose={() => setConfirmRevoke(null)}
          footer={<button type="button" className="btn btn-danger" disabled={revoke.isPending} onClick={() => revoke.mutate(confirmRevoke.id)}>Revoke</button>}>
          <p style={{ fontSize: 13 }}>Revoke only when the carrier has withdrawn its approval. Restoring it means recording the carrier&apos;s approval again.</p>
        </Modal>
      )}
    </div>
  );
}
