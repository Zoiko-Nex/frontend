"use client";

/**
 * Provider integrations in the super-admin console.
 *
 * Replaces the MVNO module that lived inline in page.tsx, which showed
 * fabricated connectors whenever the list was empty or failed, read connectors
 * as the platform tenant (so a newly registered one "disappeared"), and spread
 * one carrier's setup over a dozen unordered buttons and modals. Here a tenant
 * is chosen first, every list is real or says why it is not, and a connector's
 * setup is one page of ordered steps whose state comes from the backend.
 *
 * Deep-linkable: ?module=integrations&tenant=<id>&connector=<id>&step=<step>.
 */

import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiException } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { integrationApi, integrationKeys, type Connector } from "@/lib/admin/integration";
import { Disclosure, StatusChip, TableState, TenantPicker, useVocabulary, type TenantOption } from "./console";
import { ConnectPanel, ConnectProviderModal } from "./ConnectProvider";
import { presetForProvider } from "./providerPresets";
import { RegisterConnectorModal } from "./RegisterConnector";
import { TopologyPanel, CredentialsPanel, TOPOLOGY } from "./panels/Setup";
import { CarrierRulesPanel } from "./panels/CarrierRules";
import { CallbacksPanel, fetchCallbackEndpoint } from "./panels/Callbacks";
import { OperationsPanel } from "./panels/Operations";
import { ReadinessPanel, ActivationPanel, CallsPanel } from "./panels/Lifecycle";

const readParam = (name: string) =>
  typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get(name) ?? "";

/** Sets or clears query parameters in one history entry. */
function writeParams(values: Record<string, string>) {
  const url = new URL(window.location.href);
  for (const [name, v] of Object.entries(values)) {
    if (v) url.searchParams.set(name, v);
    else url.searchParams.delete(name);
  }
  window.history.pushState(null, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/** A query parameter as state, kept in step with Back/Forward. */
function useUrlParam(name: string): string {
  const [value, setValue] = useState(() => readParam(name));
  useEffect(() => {
    const onPop = () => setValue(readParam(name));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [name]);
  return value;
}

export default function IntegrationsModule({
  tenants,
  tenantsLoading,
  tenantsError,
  focusTenant,
  onTenantChange,
}: {
  tenants: TenantOption[];
  tenantsLoading?: boolean;
  tenantsError?: unknown;
  focusTenant?: string;
  onTenantChange?: (v: string) => void;
}) {
  const urlTenant = useUrlParam("tenant");
  const tenant = urlTenant || focusTenant || "";
  const connectorId = useUrlParam("connector");
  const openConnector = useCallback((id: string) => writeParams({ connector: id, step: "" }), []);
  // "connect" asks only for a login (known providers); "manual" is the full form.
  const [adding, setAdding] = useState<"connect" | "manual" | null>(null);
  const qc = useQueryClient();

  const tenantInfo = tenants.find((t) => t.tenant_id === tenant);
  const connectors = useQuery({
    queryKey: integrationKeys.connectors(tenant),
    queryFn: () => integrationApi.listConnectors(tenant),
    enabled: !!tenantInfo,
  });

  return (
    <section className="module active ix">
      <div className="headrow">
        <div>
          <div className="crumb">Platform / <b>Integrations</b>{connectorId && <> / <b>Connector</b></>}</div>
          <div className="ptitle">Provider integrations</div>
          {!connectorId && <div className="psub">Connect a tenant to its carrier or provider. Pick a tenant, then open a connector to set it up step by step.</div>}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <TenantPicker
            tenants={tenants}
            value={tenant}
            onChange={(v) => {
              onTenantChange?.(v);
              writeParams({ tenant: v, connector: "", step: "" });
            }}
          />
          {tenantInfo && !connectorId && (
            <button type="button" className="btn btn-primary" disabled={!connectors.isSuccess} onClick={() => setAdding("connect")}>+ Connect a provider</button>
          )}
        </div>
      </div>

      {tenantsError ? (
        <div className="empty" role="alert">{errMessage(tenantsError, "Could not load the tenant list from identity-tenancy.")}</div>
      ) : tenantsLoading ? (
        <div className="empty">Loading tenants…</div>
      ) : !tenant ? (
        <div className="empty">Select a tenant to see its connectors.</div>
      ) : !tenantInfo ? (
        <div className="empty" role="alert">The tenant in this link is not one you can see. Choose a tenant above.</div>
      ) : connectorId ? (
        <ConnectorWorkspace tenant={tenant} connectorId={connectorId} brands={tenantInfo.brands ?? []} onBack={() => writeParams({ connector: "", step: "" })} />
      ) : (
        <div className="tablewrap">
          <table>
            <thead><tr><th>Connector</th><th>Provider</th><th>Status</th><th /></tr></thead>
            <tbody>
              <TableState colSpan={4} loading={connectors.isLoading} error={connectors.error}
                empty={(connectors.data ?? []).length === 0} emptyLabel={`No connectors in ${tenantInfo.name} yet. Connect a provider to start.`} />
              {(connectors.data ?? []).map((c) => (
                <tr key={c.connector_id}>
                  <td className="strong"><button type="button" className="linkish" onClick={() => openConnector(c.connector_id)}>{c.connector_name}</button></td>
                  <td className="mono">{c.provider_name}</td>
                  <td><StatusChip status={c.status} /></td>
                  <td style={{ textAlign: "right" }}>
                    <button type="button" className="btn btn-sec btn-sm" onClick={() => openConnector(c.connector_id)}>Open</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adding === "connect" && tenantInfo && (
        <ConnectProviderModal
          tenant={tenant}
          tenantName={tenantInfo.name}
          existing={connectors.data ?? []}
          onClose={() => setAdding(null)}
          onManual={() => setAdding("manual")}
          onDone={(id) => { setAdding(null); openConnector(id); }}
        />
      )}
      {adding === "manual" && tenantInfo && (
        <RegisterConnectorModal
          tenant={tenant}
          tenantName={tenantInfo.name}
          onClose={() => setAdding(null)}
          onCreated={(id) => {
            setAdding(null);
            qc.invalidateQueries({ queryKey: integrationKeys.connectors(tenant) });
            openConnector(id);
          }}
        />
      )}
    </section>
  );
}

const STEPS = [
  { id: "connector", label: "Connector" },
  { id: "credentials", label: "Credentials" },
  { id: "rules", label: "Carrier rules" },
  { id: "callbacks", label: "Callbacks" },
  { id: "operations", label: "Operations" },
  { id: "readiness", label: "Readiness" },
  { id: "activation", label: "Activation" },
  { id: "calls", label: "Calls" },
] as const;

/** A known provider needs only these; the steps above stay reachable under Advanced. */
const simpleSteps = (provider: string) => [
  { id: "connect", label: "Connect" },
  { id: "activation", label: "Start testing" },
  { id: "calls", label: `Use ${provider}` },
] as const;

type StepId = (typeof STEPS)[number]["id"] | "connect";

function ConnectorWorkspace({ tenant, connectorId, brands, onBack }: {
  tenant: string;
  connectorId: string;
  brands: { id: string; name: string }[];
  onBack: () => void;
}) {
  const step = useUrlParam("step");

  const connector = useQuery({
    queryKey: integrationKeys.connector(tenant, connectorId),
    queryFn: () => integrationApi.getConnector(tenant, connectorId),
    // A 404 (wrong tenant, deleted connector) will not fix itself on retry.
    retry: (count, e) => !(e instanceof ApiException && e.status === 404) && count < 2,
  });
  const vocab = useVocabulary();
  const readiness = useQuery({
    queryKey: integrationKeys.part(tenant, connectorId, "readiness"),
    queryFn: () => integrationApi.readiness(tenant, connectorId),
    retry: false,
  });
  // How many gates the readiness report says are blocked. Which step clears a
  // gate is the report's business, so the count is shown on Readiness only.
  const blockedGates = (readiness.data?.readiness.gates ?? []).filter((g) => (g.blockers?.length ?? 0) > 0).length;
  const done = useStepsDone(tenant, connectorId, connector.data, readiness.data?.readiness.activatable);

  if (connector.isLoading) return <div className="panel"><p style={{ fontSize: 12, opacity: 0.6 }}>Loading connector…</p></div>;
  if (connector.error || !connector.data) {
    return (
      <div className="panel">
        <p role="alert" style={{ color: "var(--danger)" }}>{errMessage(connector.error, "This connector could not be loaded in the selected tenant.")}</p>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>← All connectors</button>
      </div>
    );
  }
  const c: Connector = connector.data;
  const preset = presetForProvider(c.provider_name);
  const main: readonly { id: StepId; label: string }[] = preset ? simpleSteps(preset.namePrefix) : STEPS;
  const advanced: readonly { id: StepId; label: string }[] = preset ? STEPS.filter((s) => !main.some((m) => m.id === s.id)) : [];
  const current: StepId = [...main, ...advanced].find((s) => s.id === step)?.id ?? main[0].id;
  const at = main.findIndex((s) => s.id === current);
  const nextStep = at >= 0 ? main[at + 1] : undefined;

  const stepButton = (s: { id: StepId; label: string }, i?: number) => (
    <button key={s.id} type="button" onClick={() => writeParams({ step: s.id })} aria-current={current === s.id ? "step" : undefined}
      className={`btn btn-sm ${current === s.id ? "btn-primary" : "btn-ghost"}`}
      style={{ display: "flex", width: "100%", marginBottom: 4 }}>
      <span className={`ix-dot${done[s.id] ? " done" : ""}`} aria-hidden>{done[s.id] ? <CheckIcon /> : i === undefined ? "" : i + 1}</span>
      <span style={{ flex: 1, textAlign: "left" }}>{s.label}{done[s.id] && <span className="sr-only"> (done)</span>}</span>
      {s.id === "readiness" && blockedGates > 0 && (
        <span className="chip c-amber" style={{ fontSize: 10 }}>
          {blockedGates}<span className="sr-only"> gates blocked</span>
        </span>
      )}
    </button>
  );

  return (
    <div style={{ display: "grid", gridTemplateColumns: "210px 1fr", gap: 16, alignItems: "start" }}>
      <nav aria-label="Connector setup steps" className="panel ix-steps" style={{ position: "sticky", top: 12 }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onBack} style={{ marginBottom: 12 }}>← All connectors</button>
        <div className="strong" style={{ marginBottom: 6, lineHeight: 1.3 }}>{c.connector_name}</div>
        <div style={{ marginBottom: 12 }}><StatusChip status={c.status} /></div>
        {main.map((s, i) => stepButton(s, i))}
        {advanced.length > 0 && (
          <Disclosure label="Advanced" open={at < 0}>{advanced.map((s) => stepButton(s))}</Disclosure>
        )}
      </nav>
      <div>
        {current === "connect" && preset && <ConnectPanel tenant={tenant} connector={c} preset={preset} />}
        {current === "connector" && <TopologyPanel tenant={tenant} connector={c} />}
        {current === "credentials" && <CredentialsPanel tenant={tenant} connector={c} />}
        {current === "rules" && <CarrierRulesPanel tenant={tenant} connector={c} brands={brands} />}
        {current === "callbacks" && <CallbacksPanel tenant={tenant} connector={c} />}
        {current === "operations" && <OperationsPanel tenant={tenant} connector={c} />}
        {current === "readiness" && <ReadinessPanel tenant={tenant} connector={c} />}
        {current === "activation" && <ActivationPanel tenant={tenant} connector={c} approvalRoles={vocab.data?.approval_roles ?? []} onGoToStep={(s) => writeParams({ step: s })} />}
        {current === "calls" && <CallsPanel tenant={tenant} connector={c} />}
        {nextStep && (
          <div className="ix-foot">
            <button type="button" className="btn btn-sec btn-sm" onClick={() => writeParams({ step: nextStep.id })}>Next: {nextStep.label} →</button>
          </div>
        )}
      </div>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

/**
 * Which steps already hold what they need, from the same lists the step panels
 * read (shared query keys, so nothing is fetched twice). A list that is still
 * loading or failed counts as not done: a check mark is only ever shown on data.
 */
function useStepsDone(tenant: string, id: string, c: Connector | undefined, activatable: boolean | undefined): Partial<Record<StepId, boolean>> {
  const part = (p: string) => integrationKeys.part(tenant, id, p);
  const uatOnProduction = c?.uat_mode === "PRODUCTION_TEST_SUBSCRIBERS";
  const creds = useQuery({ queryKey: part("credentials"), queryFn: () => integrationApi.listCredentials(tenant, id), enabled: !!c });
  const codes = useQuery({ queryKey: part("result-codes"), queryFn: () => integrationApi.listResultCodes(tenant, id), enabled: !!c });
  const policies = useQuery({ queryKey: part("rate-policies"), queryFn: () => integrationApi.listRatePolicies(tenant, id), enabled: !!c });
  const subs = useQuery({ queryKey: part("test-subscribers"), queryFn: () => integrationApi.listTestSubscribers(tenant, id), enabled: !!c && uatOnProduction });
  const endpoint = useQuery({ queryKey: part("callback-endpoint"), queryFn: () => fetchCallbackEndpoint(tenant, id), enabled: !!c });
  const ops = useQuery({ queryKey: part("operations"), queryFn: () => integrationApi.listOperations(tenant, id), enabled: !!c });
  if (!c) return {};
  return {
    connect: (creds.data ?? []).some((x) => x.status === "ACTIVE") && (codes.data?.length ?? 0) > 0 && (policies.data?.length ?? 0) > 0
      && (ops.data?.length ?? 0) > 0 && !!endpoint.data && (!uatOnProduction || (subs.data?.length ?? 0) > 0),
    connector: TOPOLOGY.every((f) => !!c[f.key]),
    credentials: (creds.data ?? []).some((x) => x.status === "ACTIVE"),
    rules: (codes.data?.length ?? 0) > 0 && (policies.data?.length ?? 0) > 0 && (!uatOnProduction || (subs.data?.length ?? 0) > 0),
    callbacks: (endpoint.data?.allowed_source_cidrs.length ?? 0) > 0,
    operations: (ops.data?.length ?? 0) > 0,
    readiness: activatable === true,
    activation: c.status === "ACTIVE",
  };
}
