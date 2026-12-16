"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { errMessage } from "@/lib/admin/envelope";
import { integrationApi, integrationKeys, type Connector, type Invocation } from "@/lib/admin/integration";
import { getPlatformSession } from "@/lib/admin/platform/session";
import { LoginForm } from "./ConnectProvider";
import { Chip, Field, KV, Lead, Modal, PanelError, inputStyle } from "./console";
import { CallbackUrlDialog, fetchCallbackEndpoint } from "./panels/Callbacks";
import { NexusActions } from "./panels/NexusActions";
import { TransatelActions } from "./panels/TransatelActions";
import { ProgressList, useProviderConnect } from "./panels/ProviderSetup";
import type { ProviderPreset } from "./providerPresets";

const STATUS_WORDS: Record<string, { tone: string; text: string }> = {
  DRAFT: { tone: "c-grey", text: "Not started" },
  CONTRACTED: { tone: "c-grey", text: "Not started" },
  SANDBOX: { tone: "c-amber", text: "Testing" },
  CERTIFIED: { tone: "c-amber", text: "Tested, not live" },
  ACTIVE: { tone: "c-green", text: "Live" },
  SUSPENDED: { tone: "c-red", text: "Paused" },
  RETIRED: { tone: "c-grey", text: "Closed" },
};

const DID: Record<string, string> = {
  nexus_device_sim: "Checked a SIM", nexus_subscriber_sim: "Activated a SIM", nexus_subscriber_information: "Looked up a line",
  nexus_subscriber_suspend: "Paused a line", nexus_subscriber_restore: "Resumed a line", nexus_subscriber_deactivate: "Turned off a line",
  nexus_subscriber_reactivate: "Turned a line back on", nexus_plan_create: "Created a plan",
  nexus_network_activation_footprint: "Checked coverage for a ZIP code",
};
const didWhat = (op: string) => DID[op] ?? op.replace(/^nexus_/, "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const howItWent = (i: Invocation): { tone: string; text: string } =>
  i.outcome === "SUCCESS" ? { tone: "c-green", text: "Done" }
    : i.outcome === "OUTCOME_UNKNOWN" ? { tone: "c-amber", text: "Not confirmed" }
    : /PENDING|ACCEPTED|PROGRESS/.test(i.outcome) ? { tone: "c-amber", text: "In progress" }
    : { tone: "c-red", text: "Not done" };

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return "sha256:" + Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The whole of a known provider on one page: what is set up, the one thing to
 * do next, and what can be done with it. Nothing here needs a technical term;
 * the step-by-step screens are the technical view.
 */
export function ProviderHome({ tenant, connector, preset, onBack, onTechnicalView }: {
  tenant: string;
  connector: Connector;
  preset: ProviderPreset;
  onBack: () => void;
  onTechnicalView: () => void;
}) {
  const id = connector.connector_id;
  const qc = useQueryClient();
  const part = (p: string) => integrationKeys.part(tenant, id, p);
  const connect = useProviderConnect({ tenant, preset, connector });
  const creds = useQuery({ queryKey: part("credentials"), queryFn: () => integrationApi.listCredentials(tenant, id) });
  const codes = useQuery({ queryKey: part("result-codes"), queryFn: () => integrationApi.listResultCodes(tenant, id) });
  const policies = useQuery({ queryKey: part("rate-policies"), queryFn: () => integrationApi.listRatePolicies(tenant, id) });
  const ops = useQuery({ queryKey: part("operations"), queryFn: () => integrationApi.listOperations(tenant, id) });
  const endpoint = useQuery({ queryKey: part("callback-endpoint"), queryFn: () => fetchCallbackEndpoint(tenant, id) });
  const sims = useQuery({ queryKey: part("test-subscribers"), queryFn: () => integrationApi.listTestSubscribers(tenant, id) });
  const history = useQuery({ queryKey: part("invocations"), queryFn: () => integrationApi.listInvocations(tenant, id) });

  const [iccid, setIccid] = useState("");
  const [changeLogin, setChangeLogin] = useState(false);
  const [addSim, setAddSim] = useState(false);
  const iccidDigits = iccid.replace(/\D/g, "");
  const iccidOk = /^\d{19,20}$/.test(iccidDigits);

  const lists = [creds, codes, policies, ops, endpoint, sims];
  const error = lists.find((q) => q.error)?.error;
  const loading = lists.some((q) => q.isLoading);
  const login = creds.data?.find((c) => c.status === "ACTIVE");
  // Carrier rules count only for a provider that ships them (Nexus); a
  // provider whose answers the platform reads itself (Transatel) has none.
  const rulesLoaded = !preset.shipsReferenceData || (!!codes.data?.length && !!policies.data?.length);
  const setUp = rulesLoaded && !!ops.data?.length && !!endpoint.data;
  const needsSims = connector.uat_mode === "PRODUCTION_TEST_SUBSCRIBERS";
  const testSims = (sims.data ?? []).filter((s) => s.identifier_type === "ICCID");
  const notStarted = connector.status === "DRAFT" || connector.status === "CONTRACTED";
  const usable = connector.status === "SANDBOX" || connector.status === "ACTIVE";
  const isSuperAdmin = !!getPlatformSession()?.roles?.some((r) => r === "role_platform_admin" || r === "super_admin");
  const next = !login ? "login" : !setUp ? "setup" : needsSims && testSims.length === 0 && connector.status !== "ACTIVE" ? "sim" : notStarted ? "start" : null;

  const saveSim = useMutation({
    mutationFn: () => integrationApi.addTestSubscriber(tenant, id, { identifier_type: "ICCID", identifier: iccidDigits, label: `Test SIM ${iccidDigits.slice(-4)}` }),
    onSuccess: () => { toast.success("Test SIM added"); setAddSim(false); qc.invalidateQueries({ queryKey: part("test-subscribers") }); },
    onError: (e) => toast.error(errMessage(e, "The SIM could not be added")),
  });

  /**
   * Opens testing in one go. The backend's stages are all kept (request,
   * evidence, each approval, activation) and recorded as one super-admin
   * acting alone. The evidence is a fingerprint of the setup actually found on
   * this page, named as a setup check, not as a test result. Continues an
   * unfinished request instead of opening a second one; never touches a
   * request to go live.
   */
  const start = useMutation({
    mutationFn: async () => {
      const reason = "Testing started from the console by one super-admin after the setup check. Limited to registered test SIMs.";
      const { activations, required_approvals } = await integrationApi.listActivations(tenant, id);
      let act = (activations ?? []).find((a) => !["ACTIVATED", "REJECTED", "WITHDRAWN"].includes(a.state));
      if (act && act.environment !== "SANDBOX") throw new Error("A request to go live is already open. Finish or withdraw it in the technical view first.");
      if (!act) act = (await integrationApi.requestActivation(tenant, id, "SANDBOX")).activation;
      if (act.qualification_status !== "PASSED") {
        const digest = await sha256(JSON.stringify({
          connector_id: id, credential_fingerprint: login?.fingerprint, result_codes: codes.data?.length, rate_limits: policies.data?.length,
          operations: ops.data?.length, callback_endpoint: !!endpoint.data, test_sims: testSims.length, checked_at: new Date().toISOString(),
        }));
        await integrationApi.recordQualification(tenant, act.activation_id, { suite: "Console setup check", digest, passed: true, override_reason: reason });
      }
      for (const role of required_approvals ?? []) {
        const decided = act.approvals?.find((a) => a.approval_role === role);
        if (decided?.decision === "REJECTED") throw new Error("Testing was refused by an approver. See the technical view.");
        if (!decided) await integrationApi.approve(tenant, act.activation_id, { role, decision: "APPROVED", override_reason: reason });
      }
      return integrationApi.activate(tenant, act.activation_id, reason);
    },
    onSuccess: () => toast.success("Testing is on"),
    onSettled: () => qc.invalidateQueries({ queryKey: integrationKeys.all(tenant) }),
  });

  const simForm = (
    <form onSubmit={(e) => { e.preventDefault(); if (iccidOk && !saveSim.isPending) saveSim.mutate(); }}>
      <Field label="SIM number" hint="The 19 or 20 digits printed on the SIM card. Spaces are fine.">
        <input style={inputStyle} inputMode="numeric" value={iccid} onChange={(e) => setIccid(e.target.value)} placeholder="8901 2403 ..." />
      </Field>
      <button type="submit" className="btn btn-primary btn-sm" disabled={!iccidOk || saveSim.isPending}>{saveSim.isPending ? "Adding…" : "Add test SIM"}</button>
    </form>
  );
  const status = STATUS_WORDS[connector.status] ?? { tone: "c-grey", text: connector.status };

  return (
    <div style={{ maxWidth: 860 }}>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onBack} style={{ marginBottom: 12, width: "auto" }}>← Back</button>

      <div className="panel">
        <h3>{connector.connector_name} <Chip tone={status.tone}>{status.text}</Chip></h3>
        {error ? <PanelError error={error} fallback="Could not read what is already set up." /> : loading ? <p className="ix-note">Loading…</p> : (
          <>
            {next === "login" && (
              <>
                <Lead>Enter the login {preset.namePrefix} gave you. Everything else is set up for you.</Lead>
                <LoginForm preset={preset} busy={connect.running} label={connect.failed ? "Try again" : "Connect"} onSubmit={connect.run} />
              </>
            )}
            {next === "setup" && (
              <>
                <Lead>The login is saved, but the setup did not finish.</Lead>
                <button type="button" className="btn btn-primary btn-sm" disabled={connect.running} onClick={() => connect.run()}>{connect.running ? "Working…" : "Finish setup"}</button>
              </>
            )}
            {next === "sim" && (
              <>
                <Lead>Connected. Now add the SIM you want to test with. Until you go live, only your test SIMs can be used.</Lead>
                {simForm}
              </>
            )}
            {next === "start" && (isSuperAdmin ? (
              <>
                <Lead>Everything is ready. Testing uses the real {preset.fields.provider_name === "transatel" ? "EE" : "T-Mobile"} network, but only with your test SIMs. It is recorded under your name.</Lead>
                <button type="button" className="btn btn-primary" disabled={start.isPending} onClick={() => start.mutate()}>{start.isPending ? "Starting…" : "Start testing"}</button>
                {start.error ? <PanelError error={start.error} fallback="Testing could not be started." /> : null}
              </>
            ) : <Lead>Everything is ready. Ask a super-admin to start testing.</Lead>)}
            {connect.steps && <ProgressList steps={connect.steps} />}

            {login && (
              <div style={{ marginTop: next ? 16 : 0 }}>
                <KV k="Login">Saved <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 8 }} onClick={() => setChangeLogin(true)}>Change</button></KV>
                {needsSims && next !== "sim" && (
                  <KV k="Test SIMs">{testSims.map((s) => `ending ${s.identifier_last4}`).join(", ") || "None"} <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 8 }} onClick={() => setAddSim(true)}>Add</button></KV>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {usable && (
        <div className="panel">
          <h3>What do you want to do?</h3>
          {preset.fields.provider_name === "transatel"
            ? <TransatelActions tenant={tenant} connector={connector} iccid={iccid} setIccid={setIccid} />
            : <NexusActions tenant={tenant} connector={connector} iccid={iccid} setIccid={setIccid} />}
        </div>
      )}

      {(history.data?.length ?? 0) > 0 && (
        <div className="panel">
          <h3>Recent activity</h3>
          <div className="tablewrap" style={{ maxHeight: 320, overflow: "auto" }}>
            <table>
              <thead><tr><th>When</th><th>What</th><th>Result</th></tr></thead>
              <tbody>
                {history.data!.map((i) => {
                  const r = howItWent(i);
                  return (
                    <tr key={i.invocation_id}>
                      <td style={{ whiteSpace: "nowrap" }}>{new Date(i.created_at).toLocaleString()}</td>
                      <td>{didWhat(i.operation_name)}</td>
                      <td><Chip tone={r.tone}>{r.text}</Chip></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <p className="ix-note" style={{ textAlign: "right" }}><button type="button" className="linkish" onClick={onTechnicalView}>Technical view (for engineers)</button></p>

      {changeLogin && !connect.created && (
        <Modal title={`Change the ${preset.namePrefix} login`} onClose={() => setChangeLogin(false)} closeLabel="Close" dismissible={!connect.running}>
          <LoginForm key={connect.saves} preset={preset} busy={connect.running} label="Save" onSubmit={connect.run} />
          {connect.steps && <ProgressList steps={connect.steps} />}
        </Modal>
      )}
      {addSim && <Modal title="Add a test SIM" onClose={() => setAddSim(false)}>{simForm}</Modal>}
      {connect.created && <CallbackUrlDialog created={connect.created} onClose={connect.clearCreated} />}
    </div>
  );
}
