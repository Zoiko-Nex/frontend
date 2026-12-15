"use client";

/**
 * Customer Lifecycle & KYC console — custmr-lfc-kyc service (port 8091).
 *
 * Domain 02: Verification state source of truth. Owns KYC cases, identity
 * documents, and the immutable customer lifecycle audit trail.
 *
 * Key Invariants (CLAUDE.md §7, ZN-ADR-009):
 *  - When a case is APPROVED, it emits kyc.case.approved.v1 which activates the customer.
 *  - Approved cases are regulatory truth and immutable.
 *  - State transitions: DRAFT -> SUBMITTED -> IN_REVIEW -> APPROVED / REJECTED / EXPIRED.
 */

import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/admin/client";
import { ENVELOPE, errMessage, listOf, shortId } from "@/lib/admin/envelope";
import {
  Field,
  Modal,
  ModalActions,
  StatusPill,
  TableState,
  inputClass,
  inputMonoClass,
} from "@/components/admin/primitives";
import { SubTab, SummaryTile } from "./BillingManagement";

interface KYCCase {
  case_id: string;
  customer_id: string;
  brand_id?: string;
  verification_level: string;
  status: string;
  risk_score?: number;
  risk_level?: string;
  provider_name?: string;
  reviewed_by?: string;
  rejection_reason?: string;
  created_at: string;
  updated_at: string;
}

// Matches KYCDocumentResponse. The service never returns storage_ref (it is
// redacted on the wire), so it is not modelled here.
interface KYCDocument {
  document_id: string;
  case_id: string;
  customer_id: string;
  document_type: string;
  mime_type: string;
  file_size_bytes: number;
  status: string;
  rejection_reason?: string;
  created_at: string;
}

// Matches LifecycleEventResponse.
interface LifecycleEvent {
  event_id: string;
  customer_id: string;
  event_type: string;
  from_status?: string;
  to_status?: string;
  actor: string;
  reason?: string;
  occurred_at: string;
}

// The service caps a page at 100 (parsePagination); tiles say so when the cap is hit.
const CASE_PAGE_LIMIT = 100;

export default function CustomerLifecycleKyc() {
  const qc = useQueryClient();
  const [subTab, setSubTab] = useState<"cases" | "documents" | "lifecycle">("cases");
  const [caseModalOpen, setCaseModalOpen] = useState(false);
  const [actionModal, setActionModal] = useState<{ case: KYCCase; action: string } | null>(null);
  // Operator-entered values only. Nothing is pre-filled: a default risk score or
  // provider name would be recorded on a regulated case as if someone assessed it.
  const [riskScore, setRiskScore] = useState("");
  const [riskLevel, setRiskLevel] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [providerName, setProviderName] = useState("");
  const [providerRef, setProviderRef] = useState("");

  // Case ID for the document list lookup
  const [docCaseLookupId, setDocCaseLookupId] = useState("");

  // Customer ID for lifecycle lookup
  const [customerLookupId, setCustomerLookupId] = useState("");

  // Forms
  const [caseForm, setCaseForm] = useState({
    customer_id: "",
    verification_level: "BASIC",
  });

  // Queries. Errors are not swallowed: an unreachable service must read as an
  // error, not as "no cases".
  const casesQ = useQuery({
    queryKey: ["kyc", "cases"],
    queryFn: async () =>
      listOf<KYCCase>(await api.get("kyc", `/v1/kyc/cases?limit=${CASE_PAGE_LIMIT}`), ENVELOPE.kyc),
  });
  const cases = casesQ.data ?? [];
  const casesCapped = cases.length >= CASE_PAGE_LIMIT;
  const approvedCount = cases.filter((c) => c.status === "APPROVED").length;
  const rejectedCount = cases.filter((c) => c.status === "REJECTED").length;
  const decidedCount = approvedCount + rejectedCount;
  const approvedRate =
    decidedCount === 0 ? "—" : `${((approvedCount / decidedCount) * 100).toFixed(1)}%`;
  const scopeHint = casesCapped ? `First ${CASE_PAGE_LIMIT} cases only` : "All cases";

  const lifecycleQ = useQuery({
    queryKey: ["kyc", "lifecycle", customerLookupId],
    enabled: !!customerLookupId.trim(),
    queryFn: async () =>
      listOf<LifecycleEvent>(
        await api.get("kyc", `/v1/kyc/customers/${encodeURIComponent(customerLookupId.trim())}/lifecycle`),
        ENVELOPE.kyc,
      ),
  });

  const docsQ = useQuery({
    queryKey: ["kyc", "documents", docCaseLookupId],
    enabled: !!docCaseLookupId.trim(),
    queryFn: async () =>
      listOf<KYCDocument>(
        await api.get("kyc", `/v1/kyc/cases/${encodeURIComponent(docCaseLookupId.trim())}/documents`),
        ENVELOPE.kyc,
      ),
  });

  // Mutations
  const fail = (fallback: string) => (e: unknown) => toast.error(errMessage(e, fallback));

  const createCaseMutation = useMutation({
    mutationFn: () =>
      api.post("kyc", "/v1/kyc/cases", {
        customer_id: caseForm.customer_id,
        verification_level: caseForm.verification_level,
      }),
    onSuccess: () => {
      toast.success("KYC Case opened in DRAFT state");
      setCaseModalOpen(false);
      qc.invalidateQueries({ queryKey: ["kyc"] });
    },
    onError: fail("Could not create KYC case"),
  });

  // The reviewer of APPROVE / REJECT is taken by the service from the caller's
  // token; a reviewed_by body field is ignored, so none is sent.
  const riskScoreNum = Number(riskScore);
  const riskValid =
    riskScore.trim() !== "" &&
    Number.isInteger(riskScoreNum) &&
    riskScoreNum >= 0 &&
    riskScoreNum <= 100 &&
    riskLevel !== "";
  const actionValid =
    !actionModal ||
    (actionModal.action === "APPROVE" && riskValid) ||
    (actionModal.action === "REJECT" && rejectionReason.trim() !== "") ||
    (actionModal.action !== "APPROVE" && actionModal.action !== "REJECT");

  const closeActionModal = () => {
    setActionModal(null);
    setRiskScore("");
    setRiskLevel("");
    setRejectionReason("");
    setProviderName("");
    setProviderRef("");
  };

  const caseActionMutation = useMutation({
    mutationFn: () => {
      const { case: c, action } = actionModal!;
      const payload: Record<string, string | number> = { action };
      if (action === "SUBMIT") {
        // Only sent when the operator records a real external check.
        if (providerName.trim()) payload.provider_name = providerName.trim();
        if (providerRef.trim()) payload.provider_ref = providerRef.trim();
      } else if (action === "APPROVE") {
        payload.risk_score = riskScoreNum;
        payload.risk_level = riskLevel;
      } else if (action === "REJECT") {
        payload.reason = rejectionReason.trim();
      }
      return api.patch("kyc", `/v1/kyc/cases/${c.case_id}`, payload);
    },
    onSuccess: () => {
      toast.success(`KYC Case ${actionModal?.action} executed`);
      closeActionModal();
      qc.invalidateQueries({ queryKey: ["kyc"] });
    },
    onError: fail("Transition failed"),
  });

  return (
    <div className="self-stretch flex flex-col justify-start items-start gap-5 w-full font-sans transition-all duration-300">
      {/* Header */}
      <div className="self-stretch inline-flex justify-between items-center flex-wrap gap-3">
        <div className="inline-flex flex-col justify-start items-start gap-1">
          <h2 className="text-slate-800 text-2xl font-extrabold font-['Plus_Jakarta_Sans'] leading-9">
            Customer Lifecycle &amp; KYC Compliance
          </h2>
          <p className="text-slate-600 text-sm font-normal font-['Plus_Jakarta_Sans'] leading-5">
            Identity verification cases, case documents, and customer lifecycle audit trails (Port 8091).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setCaseModalOpen(true)}
            className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-bold transition shadow-sm cursor-pointer"
          >
            + Open KYC Case
          </button>
        </div>
      </div>

      {/* Summary KPI Tiles */}
      <div className="w-full grid grid-cols-2 md:grid-cols-4 gap-4">
        <SummaryTile
          label="TOTAL KYC CASES"
          value={casesQ.isLoading ? "…" : casesQ.isError ? "—" : casesCapped ? `${cases.length}+` : String(cases.length)}
          hint={scopeHint}
        />
        <SummaryTile
          label="PENDING REVIEW"
          value={casesQ.isLoading ? "…" : casesQ.isError ? "—" : String(cases.filter((c) => c.status === "SUBMITTED" || c.status === "IN_REVIEW").length)}
          hint={casesCapped ? scopeHint : "Action required"}
        />
        <SummaryTile
          label="APPROVED RATE"
          value={casesQ.isLoading ? "…" : casesQ.isError ? "—" : approvedRate}
          hint={decidedCount === 0 ? "No decided cases yet" : `Approved of ${decidedCount} decided${casesCapped ? ` (${scopeHint.toLowerCase()})` : ""}`}
        />
        <SummaryTile
          label="REJECTED"
          value={casesQ.isLoading ? "…" : casesQ.isError ? "—" : String(rejectedCount)}
          hint={scopeHint}
        />
      </div>

      {/* Sub Tabs */}
      <div className="flex gap-1 bg-slate-200/60 p-1 rounded-xl self-stretch md:w-fit">
        <SubTab active={subTab === "cases"} onClick={() => setSubTab("cases")} label={`KYC Verification Queue (${cases.length})`} />
        <SubTab active={subTab === "documents"} onClick={() => setSubTab("documents")} label="Case Documents" />
        <SubTab active={subTab === "lifecycle"} onClick={() => setSubTab("lifecycle")} label="Customer Lifecycle Stream" />
      </div>

      {/* Tab Content: Cases */}
      {subTab === "cases" && (
        <div className="self-stretch bg-white rounded-2xl border border-slate-200 flex flex-col shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600 whitespace-nowrap">
              <thead className="bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">CASE ID</th>
                  <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">CUSTOMER</th>
                  <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">LEVEL</th>
                  <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">RISK SCORE</th>
                  <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono']">STATUS</th>
                  <th className="px-6 py-3 font-semibold font-['IBM_Plex_Mono'] text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-sans">
                <TableState
                  colSpan={6}
                  loading={casesQ.isLoading}
                  error={casesQ.error}
                  empty={cases.length === 0}
                  loadingLabel="Loading KYC cases…"
                  emptyLabel="No KYC cases found."
                />
                {cases.map((c) => (
                  <tr key={c.case_id} className="hover:bg-slate-50/40 transition">
                    <td className="px-6 py-4 font-mono text-xs font-bold text-slate-800">{shortId(c.case_id)}</td>
                    <td className="px-6 py-4 font-mono text-xs text-slate-600">{shortId(c.customer_id)}</td>
                    <td className="px-6 py-4"><span className="text-xs font-semibold text-slate-700">{c.verification_level}</span></td>
                    <td className="px-6 py-4 font-mono text-xs">
                      {c.risk_score !== undefined ? `${c.risk_score}/100` : "—"}
                    </td>
                    <td className="px-6 py-4"><StatusPill status={c.status || "DRAFT"} /></td>
                    <td className="px-6 py-4 text-right space-x-1.5">
                      {c.status === "DRAFT" && (
                        <button
                          onClick={() => setActionModal({ case: c, action: "SUBMIT" })}
                          className="px-2.5 py-1 bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200 rounded text-[10px] font-bold"
                        >
                          Submit
                        </button>
                      )}
                      {c.status === "SUBMITTED" && (
                        <button
                          onClick={() => setActionModal({ case: c, action: "START_REVIEW" })}
                          className="px-2.5 py-1 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 rounded text-[10px] font-bold"
                        >
                          Start Review
                        </button>
                      )}
                      {(c.status === "SUBMITTED" || c.status === "IN_REVIEW") && (
                        <>
                          <button
                            onClick={() => setActionModal({ case: c, action: "APPROVE" })}
                            className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded text-[10px] font-bold"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => setActionModal({ case: c, action: "REJECT" })}
                            className="px-2.5 py-1 bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 rounded text-[10px] font-bold"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab Content: Case Documents */}
      {subTab === "documents" && (
        <div className="self-stretch bg-white rounded-2xl border border-slate-200 p-6 flex flex-col gap-4 shadow-sm">
          <div className="border-b border-slate-100 pb-4">
            <h3 className="text-slate-800 font-bold text-base font-['Plus_Jakarta_Sans']">Case Documents</h3>
            <p className="text-slate-500 text-xs mt-0.5">
              Documents registered against a KYC case. Storage references are not returned by the service.
            </p>
          </div>

          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
            File upload is not available yet. The KYC service records document metadata only and has no
            file storage endpoint, so no file can be uploaded from this console.
          </div>

          <div className="text-xs text-slate-500">
            Accepted document types: PASSPORT, NATIONAL_ID, DRIVING_LICENCE, PROOF_OF_ADDRESS, UTILITY_BILL,
            BANK_STATEMENT, COMPANY_REGISTRATION, SELFIE.
          </div>

          <div className="max-w-md">
            <Field label="KYC Case ID" hint="Enter a case UUID to list its documents.">
              <input
                className={inputMonoClass}
                value={docCaseLookupId}
                onChange={(e) => setDocCaseLookupId(e.target.value)}
                placeholder="Case UUID"
              />
            </Field>
          </div>

          {docCaseLookupId.trim() && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-600 whitespace-nowrap">
                <thead className="bg-slate-50/50 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2 font-semibold font-['IBM_Plex_Mono']">DOCUMENT</th>
                    <th className="px-4 py-2 font-semibold font-['IBM_Plex_Mono']">TYPE</th>
                    <th className="px-4 py-2 font-semibold font-['IBM_Plex_Mono']">FILE</th>
                    <th className="px-4 py-2 font-semibold font-['IBM_Plex_Mono']">STATUS</th>
                    <th className="px-4 py-2 font-semibold font-['IBM_Plex_Mono']">REGISTERED</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <TableState
                    colSpan={5}
                    loading={docsQ.isLoading}
                    error={docsQ.error}
                    empty={(docsQ.data ?? []).length === 0}
                    loadingLabel="Loading documents…"
                    emptyLabel="No documents registered on this case."
                  />
                  {(docsQ.data ?? []).map((d) => (
                    <tr key={d.document_id}>
                      <td className="px-4 py-2 font-mono text-xs">{shortId(d.document_id)}</td>
                      <td className="px-4 py-2 text-xs">{d.document_type}</td>
                      <td className="px-4 py-2 font-mono text-xs">
                        {d.mime_type || "—"}
                        {d.file_size_bytes > 0 ? ` · ${(d.file_size_bytes / 1024).toFixed(0)} KB` : ""}
                      </td>
                      <td className="px-4 py-2"><StatusPill status={d.status} /></td>
                      <td className="px-4 py-2 text-xs">{new Date(d.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab Content: Lifecycle Stream */}
      {subTab === "lifecycle" && (
        <div className="self-stretch bg-white rounded-2xl border border-slate-200 p-6 flex flex-col gap-4 shadow-sm">
          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 pb-4">
            <div className="flex-1 min-w-[240px]">
              <Field label="Customer ID" hint="Enter Customer UUID to inspect immutable lifecycle state events.">
                <input
                  className={inputMonoClass}
                  value={customerLookupId}
                  onChange={(e) => setCustomerLookupId(e.target.value)}
                  placeholder="Customer UUID"
                />
              </Field>
            </div>
          </div>

          {customerLookupId && (
            <div className="space-y-3 font-mono text-xs">
              {lifecycleQ.isLoading ? (
                <div className="text-slate-400">Loading lifecycle events…</div>
              ) : lifecycleQ.isError ? (
                <div className="text-rose-600">{errMessage(lifecycleQ.error, "Could not load lifecycle events.")}</div>
              ) : (lifecycleQ.data ?? []).length === 0 ? (
                <div className="text-slate-400 italic">No lifecycle events recorded for this customer.</div>
              ) : (
                (lifecycleQ.data ?? []).map((ev) => (
                  <div key={ev.event_id} className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between">
                    <div>
                      <span className="font-bold text-slate-800">{ev.event_type}</span>
                      {(ev.from_status || ev.to_status) && (
                        <span className="text-slate-500 ml-2">
                          {ev.from_status || "—"} → {ev.to_status || "—"}
                        </span>
                      )}
                      {ev.reason && <span className="text-slate-500 ml-2">({ev.reason})</span>}
                      {ev.actor && <span className="text-slate-400 ml-2">by {ev.actor}</span>}
                    </div>
                    <span className="text-slate-400 text-[10px]">{new Date(ev.occurred_at).toLocaleString()}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal: Open KYC Case */}
      {caseModalOpen && (
        <Modal
          title="Open Customer KYC Case"
          subtitle="Initialize customer identity verification pipeline."
          onClose={() => setCaseModalOpen(false)}
          footer={
            <ModalActions
              onCancel={() => setCaseModalOpen(false)}
              onConfirm={() => createCaseMutation.mutate()}
              confirmLabel="Open Case"
              pendingLabel="Opening…"
              pending={createCaseMutation.isPending}
              disabled={!caseForm.customer_id}
            />
          }
        >
          <div className="flex flex-col gap-3">
            <Field label="Customer ID">
              <input
                className={inputMonoClass}
                value={caseForm.customer_id}
                onChange={(e) => setCaseForm({ ...caseForm, customer_id: e.target.value })}
                placeholder="Customer UUID"
              />
            </Field>
            <Field label="Verification Level">
              <select
                className={inputClass}
                value={caseForm.verification_level}
                onChange={(e) => setCaseForm({ ...caseForm, verification_level: e.target.value })}
              >
                <option value="BASIC">BASIC</option>
                <option value="ENHANCED">ENHANCED</option>
                <option value="PEP_SANCTIONS">PEP_SANCTIONS</option>
              </select>
            </Field>
          </div>
        </Modal>
      )}

      {/* Modal: Case Action */}
      {actionModal && (
        <Modal
          title={`Execute KYC Action: ${actionModal.action}`}
          subtitle="Transition the case through the regulatory compliance state machine."
          onClose={closeActionModal}
          footer={
            <ModalActions
              onCancel={closeActionModal}
              onConfirm={() => caseActionMutation.mutate()}
              confirmLabel={`Confirm ${actionModal.action}`}
              pendingLabel="Executing…"
              pending={caseActionMutation.isPending}
              disabled={!actionValid}
            />
          }
        >
          <div className="flex flex-col gap-3">
            <div className="text-xs text-slate-600 font-mono">
              Case ID: {actionModal.case.case_id}
            </div>
            {actionModal.action === "SUBMIT" && (
              <>
                <div className="text-xs text-slate-500">
                  No identity provider is called from this console. Fill these only if an external
                  check was actually run; otherwise leave them blank.
                </div>
                <Field label="Provider name (optional)">
                  <input
                    className={inputClass}
                    value={providerName}
                    onChange={(e) => setProviderName(e.target.value)}
                  />
                </Field>
                <Field label="Provider case reference (optional)">
                  <input
                    className={inputMonoClass}
                    value={providerRef}
                    onChange={(e) => setProviderRef(e.target.value)}
                  />
                </Field>
              </>
            )}
            {actionModal.action === "APPROVE" && (
              <>
                <Field label="Assessed Risk Score (0-100)">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    className={inputMonoClass}
                    value={riskScore}
                    onChange={(e) => setRiskScore(e.target.value)}
                  />
                </Field>
                <Field label="Risk Level">
                  <select className={inputClass} value={riskLevel} onChange={(e) => setRiskLevel(e.target.value)}>
                    <option value="">Select risk level</option>
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="BLOCKED">BLOCKED</option>
                  </select>
                </Field>
                <div className="text-xs text-slate-500">Recorded with your signed-in identity as reviewer.</div>
              </>
            )}
            {actionModal.action === "REJECT" && (
              <>
                <Field label="Rejection Reason">
                  <input
                    className={inputClass}
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                  />
                </Field>
                <div className="text-xs text-slate-500">Recorded with your signed-in identity as reviewer.</div>
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
