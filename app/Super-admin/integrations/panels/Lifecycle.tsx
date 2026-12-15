"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ApiException } from "@/lib/admin/client";
import { errMessage } from "@/lib/admin/envelope";
import { platformApi } from "@/lib/admin/platform/client";
import { getPlatformSession } from "@/lib/admin/platform/session";
import { integrationApi, integrationKeys, type Activation, type Connector, type InvokeResult } from "@/lib/admin/integration";
import { Disclosure, Field, KV, Lead, Modal, PanelError, StatusChip, TableState, VocabSelect, inputStyle } from "../console";
import { ActivationChecklist, useActivationChecklist, type SetupStep } from "./ActivationChecklist";
import { NexusActions } from "./NexusActions";

/** Step 6 — what still stands between this connector and live service. */
export function ReadinessPanel({ tenant, connector }: { tenant: string; connector: Connector }) {
  const r = useQuery({
    queryKey: integrationKeys.part(tenant, connector.connector_id, "readiness"),
    queryFn: () => integrationApi.readiness(tenant, connector.connector_id),
  });
  if (r.isLoading) return <div className="panel"><h3>Readiness</h3><p style={{ fontSize: 12, opacity: 0.6 }}>Loading…</p></div>;
  if (r.error || !r.data) {
    return <div className="panel"><h3>Readiness</h3><PanelError error={r.error} fallback="No readiness report for this provider." /></div>;
  }
  const rep = r.data.readiness;
  const blocked = rep.gates.filter((g) => (g.blockers?.length ?? 0) > 0).length;
  return (
    <div className="panel">
      <h3>Readiness <StatusChip status={rep.activatable ? "READY_TO_ASSESS" : "BLOCKED"} /></h3>
      <Lead>
        What still stands between this connector and live service.{" "}
        {blocked > 0 ? `${blocked} of ${rep.gates.length} checks have something open.` : "No check has anything open."}
      </Lead>
      {rep.why_not && <KV k="First blocker"><span style={{ color: "var(--danger)" }}>{rep.why_not}</span></KV>}
      <KV k="Operations">{r.data.operations_certified} of {r.data.operations_registered} certified</KV>
      <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
        {rep.gates.map((g) => (
          <details key={g.id} style={{ border: "1px solid var(--line, #e2e8f0)", borderRadius: 8, padding: "8px 10px" }}>
            <summary style={{ cursor: "pointer", display: "flex", gap: 8, alignItems: "center" }}>
              <span className="mono" style={{ fontSize: 11, opacity: 0.55 }}>{g.id}</span>
              <span className="strong" style={{ fontSize: 13 }}>{g.name}</span> <StatusChip status={g.status} />
              {(g.blockers?.length ?? 0) > 0 && <span style={{ fontSize: 11, opacity: 0.7 }}>{g.blockers!.length} open</span>}
            </summary>
            {(g.blockers ?? []).map((b) => <p key={b} style={{ fontSize: 12, color: "var(--danger)", margin: "6px 0" }}>✗ {b}</p>)}
            {(g.done ?? []).map((d) => <p key={d} style={{ fontSize: 12, margin: "6px 0", opacity: 0.8 }}>✓ {d}</p>)}
          </details>
        ))}
      </div>
      <Disclosure label="How this is worked out">
        <p className="ix-note" style={{ marginTop: 0 }}>
          Computed from this connector&apos;s setup. Nothing here can mark a check passed: that takes evidence recorded against the
          provider. {rep.operations_catalogued} operations catalogued, {rep.verified_result_codes} verified result codes.
        </p>
      </Disclosure>
    </div>
  );
}

/**
 * Step 7 — the governed path to service (ED-2026-08 §10): request, automated
 * qualification, independent approvals, then a checker who is none of them.
 * Controls are shown only where the backend would accept the action.
 */
export function ActivationPanel({ tenant, connector, approvalRoles, onGoToStep }: {
  tenant: string;
  connector: Connector;
  approvalRoles: string[];
  onGoToStep: (step: SetupStep) => void;
}) {
  const qc = useQueryClient();
  const key = integrationKeys.part(tenant, connector.connector_id, "activations");
  const acts = useQuery({ queryKey: key, queryFn: () => integrationApi.listActivations(tenant, connector.connector_id) });
  const invalidate = () => qc.invalidateQueries({ queryKey: integrationKeys.all(tenant) });
  const fail = (what: string) => (e: unknown) => toast.error(errMessage(e, what));

  const open = (acts.data?.activations ?? []).find((a) => !["ACTIVATED", "REJECTED", "WITHDRAWN"].includes(a.state));
  const history = (acts.data?.activations ?? []).filter((a) => a !== open);
  const required = acts.data?.required_approvals ?? [];

  // Chosen explicitly every time: which environments a request may target is
  // the backend's rule, and a defaulted PRODUCTION is one click from live.
  const [env, setEnv] = useState("");
  const [qual, setQual] = useState({ suite: "", digest: "", passed: true });
  const [decision, setDecision] = useState<{ role: string; decision: "APPROVED" | "REJECTED" } | null>(null);
  const [note, setNote] = useState("");
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [reason, setReason] = useState("");
  const checklist = useActivationChecklist(tenant, connector, env);

  // Super-admin override: one person may run every stage, with a reason that
  // is stored on each stage. The backend accepts it only from a super-admin.
  const isSuperAdmin = !!getPlatformSession()?.roles?.some((r) => r === "role_platform_admin" || r === "super_admin");
  const [solo, setSolo] = useState(false);
  const [soloReason, setSoloReason] = useState("");
  const soloReasonOk = soloReason.trim().length >= 10 && soloReason.trim().length <= 500;
  const override = solo && soloReasonOk ? soloReason.trim() : undefined;
  const soloBlocked = solo && !soloReasonOk;

  const request = useMutation({ mutationFn: () => integrationApi.requestActivation(tenant, connector.connector_id, env),
    // A refusal is shown inline under the checklist, where it stays until the next attempt.
    onSuccess: () => { toast.success(`${env} activation requested`); invalidate(); } });
  const qualify = useMutation({ mutationFn: (a: Activation) => integrationApi.recordQualification(tenant, a.activation_id, { suite: qual.suite.trim(), digest: qual.digest.trim(), passed: qual.passed, override_reason: override }),
    onSuccess: () => { toast.success("Qualification recorded"); invalidate(); }, onError: fail("Qualification refused") });
  const approve = useMutation({ mutationFn: (a: Activation) => integrationApi.approve(tenant, a.activation_id, { role: decision!.role, decision: decision!.decision, note: note.trim() || undefined, override_reason: override }),
    onSuccess: () => { toast.success("Decision recorded"); setDecision(null); setNote(""); invalidate(); }, onError: fail("Decision refused") });
  const activate = useMutation({ mutationFn: (a: Activation) => integrationApi.activate(tenant, a.activation_id, override),
    onSuccess: (a) => { toast.success(a.environment === "SANDBOX" ? "UAT opened — the connector is in SANDBOX" : "Connector activated"); invalidate(); }, onError: fail("Activation refused") });
  const withdraw = useMutation({ mutationFn: (a: Activation) => integrationApi.withdraw(tenant, a.activation_id, reason.trim()),
    onSuccess: () => { toast.success("Request withdrawn"); setWithdrawOpen(false); setReason(""); invalidate(); }, onError: fail("Withdrawal refused") });

  const decided = (role: string) => open?.approvals?.find((a) => a.approval_role === role);
  const qualified = open?.qualification_status === "PASSED";
  const allApproved = !!open && required.every((r) => decided(r)?.decision === "APPROVED");

  return (
    <div className="panel">
      <h3>Activation</h3>
      {acts.error ? <PanelError error={acts.error} fallback="Could not load activation requests." /> : null}
      {acts.isLoading ? <p style={{ fontSize: 12, opacity: 0.6 }}>Loading…</p> : !open ? (
        <>
          <Lead>
            {connector.uat_mode === "PRODUCTION_TEST_SUBSCRIBERS"
              ? "SANDBOX opens testing on production, limited to the registered test SIMs. PRODUCTION puts the connector into live service."
              : "SANDBOX opens testing. PRODUCTION puts the connector into live service."}
          </Lead>
          <div className="ix-row">
            <VocabSelect list="environments" label="Environment" style={{ width: 200 }} value={env} onChange={(v) => { setEnv(v); request.reset(); }} />
            <button type="button" className="btn btn-primary btn-sm" disabled={!env || !checklist.ready || request.isPending} onClick={() => request.mutate()}>Request activation</button>
          </div>
          {!env && <p style={{ fontSize: 12, opacity: 0.7, marginTop: 8 }}>Choose an environment to see what it needs.</p>}
          {checklist.unchecked && (
            <p style={{ fontSize: 12, opacity: 0.7, marginTop: 8 }}>Some requirements could not be checked here; the request will tell you if anything is missing.</p>
          )}
          <ActivationChecklist checks={checklist.checks} onGoToStep={onGoToStep} />
          {request.error ? <PanelError error={request.error} fallback="Request refused." /> : null}
        </>
      ) : (
        <>
          <KV k="Request"><span className="mono">{open.environment}</span> · <StatusChip status={open.state} /> · opened by {open.maker_identity}</KV>

          {isSuperAdmin && (
            <div style={{ marginTop: 10, padding: 10, border: "1px solid var(--line, #e2e8f0)", borderRadius: 8 }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                <input type="checkbox" checked={solo} onChange={(e) => setSolo(e.target.checked)} />
                <span className="strong">Do every step myself (super-admin)</span>
              </label>
              {solo && (
                <Field label="Reason" hint="Saved on every step you do alone, and shown in the history. 10 to 500 characters.">
                  <input style={inputStyle} value={soloReason} maxLength={500} placeholder="e.g. Nexus UAT on the dev environment" onChange={(e) => setSoloReason(e.target.value)} />
                </Field>
              )}
            </div>
          )}

          <div className="sectitle" style={{ marginTop: 12 }}>1 · Qualification</div>
          {qualified ? (
            <KV k="Passed"><span className="mono">{open.qualification_suite} · {open.qualification_digest}</span>{open.qualification_override_reason && <div style={{ fontSize: 11 }}>Super-admin override: {open.qualification_override_reason}</div>}</KV>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); qualify.mutate(open); }}>
              <p style={{ fontSize: 12 }}>{solo ? "Recorded by you, with the evidence approvers will sign off." : `Recorded by someone other than ${open.maker_identity}, with the evidence approvers will sign off.`}</p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, alignItems: "end" }}>
                <Field label="Suite"><input style={inputStyle} value={qual.suite} onChange={(e) => setQual({ ...qual, suite: e.target.value })} /></Field>
                <Field label="Results digest"><input style={inputStyle} value={qual.digest} onChange={(e) => setQual({ ...qual, digest: e.target.value })} /></Field>
                <Field label="Result">
                  <select value={qual.passed ? "pass" : "fail"} onChange={(e) => setQual({ ...qual, passed: e.target.value === "pass" })}>
                    <option value="pass">Passed</option><option value="fail">Failed</option>
                  </select>
                </Field>
              </div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={!qual.suite.trim() || !qual.digest.trim() || soloBlocked || qualify.isPending}>Record qualification</button>
            </form>
          )}

          <div className="sectitle" style={{ marginTop: 12 }}>2 · Approvals {!qualified && <span style={{ fontWeight: 400, fontSize: 11 }}>(open once qualification has passed)</span>}</div>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Role</th><th>Decision</th><th>By</th><th /></tr></thead>
              <tbody>
                {required.map((role) => {
                  const d = decided(role);
                  return (
                    <tr key={role}>
                      <td className="mono">{role}</td>
                      <td>{d ? <StatusChip status={d.decision} /> : <span style={{ opacity: 0.6 }}>awaiting</span>}{d?.note && <div style={{ fontSize: 11 }}>{d.note}</div>}{d?.override_reason && <div style={{ fontSize: 11 }}>Super-admin override: {d.override_reason}</div>}</td>
                      <td>{d?.approver_identity ?? "—"}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {!d && qualified && (
                          <>
                            <button type="button" className="btn btn-ghost btn-sm" aria-label={`Approve as ${role}`} onClick={() => { setNote(""); setDecision({ role, decision: "APPROVED" }); }}>Approve</button>
                            <button type="button" className="btn btn-ghost btn-sm" aria-label={`Reject as ${role}`} onClick={() => { setNote(""); setDecision({ role, decision: "REJECTED" }); }}>Reject</button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="ix-note">{solo ? "Each role is decided once. With the override on, you can decide them all." : "Each role is decided once, by a different person; the person who opened the request cannot decide any."}</p>
          {approvalRoles.length > 0 && <Disclosure label="All approval roles"><p className="ix-note" style={{ marginTop: 0 }}>{approvalRoles.join(", ")}</p></Disclosure>}

          <div className="sectitle" style={{ marginTop: 12 }}>3 · Activate</div>
          <p className="ix-note" style={{ marginTop: 0, marginBottom: 10 }}>{solo ? "By you, with the override reason saved." : "By someone who neither opened the request nor approved it."}</p>
          <div className="ix-row">
            <button type="button" className="btn btn-primary btn-sm" disabled={!qualified || !allApproved || soloBlocked || activate.isPending} onClick={() => activate.mutate(open)}>
              {open.environment === "SANDBOX" ? "Open UAT" : "Activate"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setWithdrawOpen(true)}>Withdraw request…</button>
          </div>
        </>
      )}

      {history.length > 0 && (
        <Disclosure label={`Earlier requests (${history.length})`}>
          {history.map((a) => (
            <KV key={a.activation_id} k={new Date(a.created_at).toLocaleDateString()}>
              <span className="mono">{a.environment}</span> <StatusChip status={a.state} /> {a.reject_reason && <span style={{ fontSize: 11 }}>{a.reject_reason}</span>}
              {a.checker_override_reason && <span style={{ fontSize: 11 }}> · super-admin override: {a.checker_override_reason}</span>}
            </KV>
          ))}
        </Disclosure>
      )}

      {decision && open && (
        <Modal title={`${decision.decision === "APPROVED" ? "Approve" : "Reject"} as ${decision.role}`} subtitle="Final: it cannot be changed afterwards." onClose={() => setDecision(null)}
          footer={<button type="button" className={`btn ${decision.decision === "APPROVED" ? "btn-primary" : "btn-danger"}`} disabled={approve.isPending || soloBlocked} onClick={() => approve.mutate(open)}>Confirm</button>}>
          <Field label="Note"><textarea style={inputStyle} rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </Modal>
      )}
      {withdrawOpen && open && (
        <Modal title="Withdraw activation request" onClose={() => setWithdrawOpen(false)}
          footer={<button type="button" className="btn btn-danger" disabled={!reason.trim() || withdraw.isPending} onClick={() => withdraw.mutate(open)}>Withdraw</button>}>
          <Field label="Reason"><textarea style={inputStyle} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </Modal>
      )}
    </div>
  );
}

/** Step 8 — calls made through the connector, and a way to make one. */
export function CallsPanel({ tenant, connector }: { tenant: string; connector: Connector }) {
  const qc = useQueryClient();
  const key = integrationKeys.part(tenant, connector.connector_id, "invocations");
  const calls = useQuery({ queryKey: key, queryFn: () => integrationApi.listInvocations(tenant, connector.connector_id) });
  const ops = useQuery({ queryKey: integrationKeys.part(tenant, connector.connector_id, "operations"),
    queryFn: () => integrationApi.listOperations(tenant, connector.connector_id) });
  const isNexus = connector.provider_name.toLowerCase().includes("nexus");
  const [operation, setOperation] = useState("");
  const [payload, setPayload] = useState("{}");
  const [pathParams, setPathParams] = useState<Record<string, string>>({});
  const [result, setResult] = useState<InvokeResult | null>(null);
  // One Idempotency-Key per logical call: pressing "Call provider" again after
  // a lost answer replays the first call instead of sending a second provider
  // write. A new key only once an answer arrived or the call itself changed.
  const [callKey, setCallKey] = useState(() => platformApi.uuid());
  const changeCall = (apply: () => void) => { apply(); setCallKey(platformApi.uuid()); };

  // Placeholders in the operation's path, e.g. {plan_code} in
  // /plan/plan_code/{plan_code}: each needs a value before the call can go.
  const selectedOp = (ops.data ?? []).find((o) => o.operation_name === operation);
  const placeholders = Array.from(new Set(Array.from((selectedOp?.path_template ?? "").matchAll(/\{([^}]+)\}/g), (m) => m[1])));
  const callPathParams = Object.fromEntries(placeholders.map((p) => [p, (pathParams[p] ?? "").trim()]));
  const missingPathParam = placeholders.some((p) => !callPathParams[p]);

  let parsed: unknown = null;
  let parseError = "";
  try { parsed = payload.trim() ? JSON.parse(payload) : {}; } catch { parseError = "Payload is not valid JSON."; }

  const invoke = useMutation({
    mutationFn: () => integrationApi.invoke(tenant, connector.connector_id, operation, parsed, callKey, callPathParams),
    onSuccess: (r) => { setResult(r); setCallKey(platformApi.uuid()); qc.invalidateQueries({ queryKey: key }); },
    onError: (e) => {
      // No status, a gateway error or a timeout means no answer came back: the
      // call may have reached the provider. The key is kept, so "Call provider"
      // again replays this call instead of sending a second write.
      const status = e instanceof ApiException ? e.status : 0;
      if (status === 0 || status === 502 || status === 503 || status === 504) {
        toast.warning("No answer received — the call may have reached the provider. Check the call history below before anything else; calling again replays this same call.");
        qc.invalidateQueries({ queryKey: key });
        return;
      }
      toast.error(errMessage(e, "The call was refused before reaching the provider"));
    },
  });

  return (
    <div className="panel">
      <h3>{isNexus ? "Use Nexus" : "Calls"}</h3>
      <Lead>{isNexus ? "Check, activate and look up SIMs, and create plans. Every request is listed below." : "Make a call to the provider through this connector, and see every call made."}</Lead>
      {isNexus && <NexusActions tenant={tenant} connector={connector} />}
      <Disclosure label={isNexus ? "Advanced: call any operation directly" : "Call an operation"} open={!isNexus}>
      <form onSubmit={(e) => { e.preventDefault(); if (operation && !parseError && !missingPathParam) invoke.mutate(); }}>
        <Field label="Operation">
          <select style={inputStyle} value={operation} onChange={(e) => { const v = e.target.value; changeCall(() => setOperation(v)); }}>
            <option value="">— select —</option>
            {(ops.data ?? []).filter((o) => o.certification_status !== "REVOKED").map((o) => (
              <option key={o.operation_id} value={o.operation_name}>{o.operation_name} ({o.certification_status})</option>
            ))}
          </select>
        </Field>
        {selectedOp && placeholders.length > 0 && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: 8 }}>
            {placeholders.map((p) => (
              <Field key={p} label={p} hint={`Fills {${p}} in ${selectedOp.http_method} ${selectedOp.path_template}`}>
                <input style={inputStyle} aria-label={`Path value ${p}`} value={pathParams[p] ?? ""} onChange={(e) => { const v = e.target.value; changeCall(() => setPathParams({ ...pathParams, [p]: v })); }} />
              </Field>
            ))}
          </div>
        )}
        <Field label="Payload (JSON)" hint={connector.status === "SANDBOX" ? "Testing: every MSISDN and ICCID must be a registered test SIM." : undefined}>
          <textarea style={{ ...inputStyle, fontFamily: "monospace" }} rows={5} value={payload} onChange={(e) => { const v = e.target.value; changeCall(() => setPayload(v)); }} />
        </Field>
        {parseError && <p role="alert" style={{ color: "var(--danger)", fontSize: 12 }}>{parseError}</p>}
        <button type="submit" className="btn btn-primary btn-sm" disabled={!operation || !!parseError || missingPathParam || invoke.isPending}>{invoke.isPending ? "Calling…" : "Call provider"}</button>
      </form>
      {result && (
        <div style={{ marginTop: 12, padding: 10, border: "1px solid var(--line, #e2e8f0)", borderRadius: 8 }}>
          <KV k="Outcome"><StatusChip status={result.outcome} /> {result.uat && <span className="chip c-amber">UAT</span>}</KV>
          {result.provider_code && <KV k="Provider said"><span className="mono">{result.provider_code}</span> {result.provider_message}</KV>}
          {result.action_to_fix && <KV k="What to do">{result.action_to_fix}</KV>}
          {result.requires_escalation && <KV k="Escalate"><span style={{ color: "var(--danger)" }}>The carrier says to raise a ticket.</span></KV>}
          {(result.warning_codes?.length ?? 0) > 0 && <KV k="Warnings"><span className="mono">{result.warning_codes!.join(", ")}</span></KV>}
          {result.outcome === "OUTCOME_UNKNOWN" && <KV k="Before retrying"><span style={{ color: "var(--danger)" }}>Query the subscriber&apos;s state — a retried write can apply twice.</span></KV>}
          <KV k="Transaction"><span className="mono">{result.provider_transaction_id ?? "—"}</span></KV>
        </div>
      )}
      </Disclosure>

      <div className="sectitle" style={{ marginTop: 20 }}>Call history</div>
      {!calls.isLoading && !calls.error && (calls.data ?? []).length === 0 ? <p className="ix-note">No calls yet.</p> : (
      <div className="tablewrap" style={{ maxHeight: 320, overflow: "auto" }}>
        <table>
          <thead><tr><th>When</th><th>Operation</th><th>Outcome</th><th>Provider</th><th>Transaction</th></tr></thead>
          <tbody>
            <TableState colSpan={5} loading={calls.isLoading} error={calls.error} empty={false} />
            {(calls.data ?? []).map((c) => (
              <tr key={c.invocation_id}>
                <td className="mono" style={{ fontSize: 11 }}>{new Date(c.created_at).toLocaleString()}</td>
                <td className="mono" style={{ fontSize: 11 }}>{c.operation_name}</td>
                <td><StatusChip status={c.outcome} />{c.is_uat && <span className="chip c-amber">UAT</span>}</td>
                <td className="mono" style={{ fontSize: 11 }}>{c.provider_result_code ?? "—"}{c.error_summary && <div style={{ fontSize: 10, opacity: 0.7 }}>{c.error_summary}</div>}</td>
                <td className="mono" style={{ fontSize: 10 }}>{c.provider_transaction_id ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}
