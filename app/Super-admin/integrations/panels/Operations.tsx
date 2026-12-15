"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { errMessage } from "@/lib/admin/envelope";
import { ApiException } from "@/lib/admin/client";
import { integrationApi, integrationKeys, type Connector, type Operation } from "@/lib/admin/integration";
import { Field, inputStyle, Lead, Modal, StatusChip, TableState } from "../console";
import DocAnalyserModal from "../mvno/DocAnalyser";

/** The one forward step each certification state allows (§11.1). */
function nextStep(op: Operation): "SANDBOX_PASSED" | "CERTIFIED" | null {
  switch (op.certification_status) {
    case "UNCERTIFIED":
      return "SANDBOX_PASSED";
    case "SANDBOX_PASSED":
      return "CERTIFIED";
    default:
      return null;
  }
}

/**
 * Step 5 — the operations this connector may call. The list is an allowlist:
 * nothing absent from it can be invoked. Reads are certified first.
 */
export function OperationsPanel({ tenant, connector }: { tenant: string; connector: Connector }) {
  const qc = useQueryClient();
  const key = integrationKeys.part(tenant, connector.connector_id, "operations");
  const ops = useQuery({ queryKey: key, queryFn: () => integrationApi.listOperations(tenant, connector.connector_id) });
  const [revoke, setRevoke] = useState<Operation | null>(null);
  const [docsOpen, setDocsOpen] = useState(false);
  // Set when the server has no successful call on record for this operation.
  const [unproven, setUnproven] = useState<Operation | null>(null);
  const [note, setNote] = useState("");
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: integrationKeys.part(tenant, connector.connector_id, "readiness") });
  };

  const seed = useMutation({
    mutationFn: () => integrationApi.seedOperations(tenant, connector.connector_id),
    onSuccess: (r) => {
      if (r.status === "PARTIAL") toast.warning(`Catalogue partly registered: ${r.error ?? "some operations failed"}`);
      else toast.success("Provider catalogue registered — every operation starts UNCERTIFIED");
      invalidate();
    },
    onError: (e) => toast.error(errMessage(e, "Could not register the catalogue")),
  });
  const certify = useMutation({
    mutationFn: ({ op, status, evidence }: { op: Operation; status: "SANDBOX_PASSED" | "CERTIFIED" | "REVOKED"; evidence?: string }) =>
      integrationApi.certifyOperation(tenant, op.operation_id, status, evidence),
    onSuccess: (_r, v) => { toast.success(`${v.op.operation_name}: ${v.status}`); setRevoke(null); setUnproven(null); invalidate(); },
    onError: (e, v) => {
      if (v.status === "SANDBOX_PASSED" && !v.evidence && e instanceof ApiException && e.code === "TEST_EVIDENCE_REQUIRED") { setNote(""); setUnproven(v.op); return; }
      toast.error(errMessage(e, "Certification refused"));
    },
  });

  const rows = ops.data ?? [];
  const certified = rows.filter((o) => o.certification_status === "CERTIFIED").length;

  return (
    <div className="panel">
      <h3>Operations <span className="chip c-grey">{certified}/{rows.length} certified</span></h3>
      <Lead>
        The provider calls this connector may make. Only registered operations can be called, and in production only certified
        ones. Certify read-only operations first.
      </Lead>
      <div className="ix-row" style={{ marginBottom: 12 }}>
        <button type="button" className={`btn btn-sm ${rows.length === 0 && ops.isSuccess ? "btn-primary" : "btn-sec"}`} disabled={seed.isPending} onClick={() => seed.mutate()}>
          {seed.isPending ? "Registering…" : rows.length > 0 ? "Register missing operations" : "Register provider catalogue"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDocsOpen(true)}>Propose from provider docs…</button>
      </div>
      <div className="tablewrap" style={{ maxHeight: 460, overflow: "auto" }}>
        <table>
          <thead><tr><th>Operation</th><th>Kind</th><th>Certification</th><th /></tr></thead>
          <tbody>
            <TableState colSpan={4} loading={ops.isLoading} error={ops.error} empty={rows.length === 0}
              emptyLabel="No operations registered, so nothing can be called." />
            {rows.map((op) => {
              const next = nextStep(op);
              return (
                <tr key={op.operation_id}>
                  <td>
                    <div className="strong mono" style={{ fontSize: 12 }}>{op.operation_name}</div>
                    <div className="mono" style={{ fontSize: 10.5, opacity: 0.6, marginTop: 2 }}>{op.http_method} {op.path_template}</div>
                  </td>
                  <td>{op.is_retryable ? <span className="chip c-green">read</span> : <span className="chip c-amber">write</span>}</td>
                  <td><StatusChip status={op.certification_status} />{op.certified_by && <div style={{ fontSize: 10, opacity: 0.6 }}>{op.certified_by}</div>}</td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    {next && (
                      <button type="button" className="btn btn-ghost btn-sm" disabled={certify.isPending} onClick={() => certify.mutate({ op, status: next })}>
                        {next === "SANDBOX_PASSED" ? "Mark UAT passed" : "Certify"}
                      </button>
                    )}
                    {op.certification_status !== "REVOKED" && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRevoke(op)}>Revoke</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {revoke && (
        <Modal title={`Revoke ${revoke.operation_name}`} subtitle="It stops being callable in every state, immediately." onClose={() => setRevoke(null)}
          footer={<button type="button" className="btn btn-danger" disabled={certify.isPending} onClick={() => certify.mutate({ op: revoke, status: "REVOKED" })}>Revoke</button>}>
          <p style={{ fontSize: 13 }}>Revocation is the emergency stop for one operation. Re-enabling it means registering and certifying it again.</p>
        </Modal>
      )}
      {unproven && (
        <Modal title={`How was ${unproven.operation_name} tested?`} subtitle="No successful call of it is on record for this connector." onClose={() => setUnproven(null)}
          footer={<button type="button" className="btn btn-primary" disabled={note.trim().length < 10 || certify.isPending}
            onClick={() => certify.mutate({ op: unproven, status: "SANDBOX_PASSED", evidence: note.trim() })}>{certify.isPending ? "Saving..." : "Mark UAT passed"}</button>}>
          <p style={{ fontSize: 13, marginTop: 0 }}>Best: close this, run it once on the Calls step, then mark it. Only write a reason if it cannot be called before go-live.</p>
          <Field label="What was tested, and by whom" hint="At least 10 characters. Recorded with your name.">
            <textarea style={inputStyle} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </Modal>
      )}
      {docsOpen && (
        <DocAnalyserModal
          tenant={tenant}
          connectorId={connector.connector_id}
          connectorName={connector.connector_name}
          providerName={connector.provider_name}
          onClose={() => setDocsOpen(false)}
          onApplied={(msg) => { toast.success(msg); invalidate(); }}
        />
      )}
    </div>
  );
}
